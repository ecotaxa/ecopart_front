import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";

vi.mock("../api/projects.api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../api/projects.api")>()),
    searchProjectSamples: vi.fn(),
    getSampleQcGraphs: vi.fn(),
    setSampleVisualQc: vi.fn(),
    deleteProjectSample: vi.fn(),
    waitForTask: vi.fn(),
}));

import {
    deleteProjectSample,
    getSampleQcGraphs,
    searchProjectSamples,
    setSampleVisualQc,
    waitForTask,
    type SampleData,
    type Task,
} from "../api/projects.api";
import { QC_TAB_LOOK_AHEAD_LIMIT, useProjectQcTab } from "./useProjectQcTab";
import { renderHookWithProviders } from "@/test/utils";
import { mockQcGraphs } from "@/test/helpers/qcGraphs.fixtures";
import { answerConfirmDialogs } from "@/test/helpers/confirm.helpers";

const mockedSearch = vi.mocked(searchProjectSamples);
const mockedGraphs = vi.mocked(getSampleQcGraphs);
const mockedSetQc = vi.mocked(setSampleVisualQc);
const mockedDelete = vi.mocked(deleteProjectSample);
const mockedWaitForTask = vi.mocked(waitForTask);

const PROJECT_ID = 7;

let rows: SampleData[];
const row = (sample_id: number, sample_name: string, visual_qc_status_label: string, extra: Partial<SampleData> = {}): SampleData =>
    ({ sample_id, sample_name, visual_qc_status_label, ...extra });
const nameOf = (id: number) => rows.find((r) => r.sample_id === id)?.sample_name ?? "?";

const listed = (result: { current: ReturnType<typeof useProjectQcTab> }) => result.current.queue.names;
const statusOf = (result: { current: ReturnType<typeof useProjectQcTab> }, name: string) => result.current.statusByName.get(name);

beforeEach(() => {
    vi.clearAllMocks();
    rows = [
        row(1, "a", "PENDING"),
        row(2, "b", "VALIDATED", { ecotaxa_sample_imported: true }),
        row(3, "c", "REJECTED", { visual_qc_comment: "descent filter" }),
        row(4, "d", "PENDING"),
    ];
    mockedSearch.mockImplementation(async () => ({ search_info: { total: rows.length } as never, samples: rows }));
    mockedGraphs.mockImplementation(async (_projectId, sampleId) => mockQcGraphs(nameOf(sampleId)));
    // The backend answers with the updated sample.
    mockedSetQc.mockImplementation(async (_projectId, sampleId, status, comment) => {
        const updated = { ...rows.find((r) => r.sample_id === sampleId)!, visual_qc_status_label: status, visual_qc_comment: comment ?? null };
        return updated;
    });
});

const renderQcTab = async (options: Parameters<typeof useProjectQcTab>[1] = {}) => {
    const rendered = renderHookWithProviders(() => useProjectQcTab(PROJECT_ID, options));
    await waitFor(() => expect(rendered.result.current.isLoading).toBe(false));
    return rendered;
};

describe("useProjectQcTab", () => {
    it("TC-QTH1: every sample is loaded once; the pending ones are listed and their graphs asked for by id, one at a time", async () => {
        const { result } = await renderQcTab();

        expect(mockedSearch).toHaveBeenCalledTimes(1);
        expect(mockedSearch).toHaveBeenCalledWith(PROJECT_ID, expect.objectContaining({ page: 1, filters: [], sort_by: "asc(sample_name)" }));
        expect(listed(result)).toEqual(["a", "d"]);
        expect(result.current.statusCounts).toEqual({ ALL: 4, PENDING: 2, VALIDATED: 1, REJECTED: 1 });

        await waitFor(() => expect(result.current.queue.samples.d?.status).toBe("done"));
        expect(mockedGraphs.mock.calls).toEqual([[PROJECT_ID, 1], [PROJECT_ID, 4]]);
    });

    it("TC-QTH2: opened from the Data tab, the tab lists the selected samples whatever their status", async () => {
        const { result } = await renderQcTab({ initialSampleIds: [2, 3] });

        expect(result.current.filters.status).toBe("ALL");
        expect(listed(result)).toEqual(["b", "c"]);
        expect(result.current.statusCounts.ALL).toBe(2);

        act(() => result.current.clearDataSelection());
        expect(listed(result)).toEqual(["a", "b", "c", "d"]);
    });

    it("TC-QTH3: a validated sample stays in the Pending list with its new status; a new filter keeps the graphs computed", async () => {
        const { result } = await renderQcTab();
        await waitFor(() => expect(result.current.queue.samples.d?.status).toBe("done"));

        act(() => result.current.validateSample("a"));
        await waitFor(() => expect(statusOf(result, "a")).toBe("VALIDATED"));
        expect(mockedSetQc).toHaveBeenCalledWith(PROJECT_ID, 1, "VALIDATED", undefined);
        expect(listed(result)).toEqual(["a", "d"]);

        act(() => result.current.setStatusFilter("ALL"));
        expect(listed(result)).toEqual(["a", "b", "c", "d"]);
        await waitFor(() => expect(result.current.queue.samples.c?.status).toBe("done"));
        // a and d were not asked for again.
        expect(mockedGraphs.mock.calls.map(([, id]) => id)).toEqual([1, 4, 2, 3]);

        act(() => result.current.setStatusFilter("PENDING"));
        expect(listed(result)).toEqual(["d"]);
    });

    it("TC-QTH4: a rejection sends its reason; a refused change keeps the status and says why", async () => {
        const { result } = await renderQcTab();

        await act(async () => { await result.current.rejectSample("a", "the descent filter cuts the profile"); });
        expect(mockedSetQc).toHaveBeenCalledWith(PROJECT_ID, 1, "REJECTED", "the descent filter cuts the profile");
        expect(statusOf(result, "a")).toBe("REJECTED");

        mockedSetQc.mockRejectedValueOnce(new Error("Logged user cannot validate samples in this project"));
        await act(async () => { await result.current.rejectSample("d", "blurred"); });
        expect(statusOf(result, "d")).toBe("PENDING");
        expect(result.current.snackbar).toMatchObject({ open: true, severity: "error" });
        expect(String(result.current.snackbar.message)).toContain("Logged user cannot validate samples in this project");
        expect(result.current.busyNames.size).toBe(0);
    });

    it("TC-QTH5: back to pending asks first, and warns about EcoTaxa for a validated sample already there", async () => {
        const { result } = await renderQcTab({ initialSampleIds: [2, 3] });

        const refuse = answerConfirmDialogs(false);
        await act(async () => { await result.current.putBackToPending("b"); });
        expect(mockedSetQc).not.toHaveBeenCalled();
        const [options] = refuse.mock.calls[0];
        expect(options.title).toBe('Put "b" back to pending');
        refuse.mockRestore();

        const accept = answerConfirmDialogs(true);
        await act(async () => { await result.current.putBackToPending("c"); });
        expect(mockedSetQc).toHaveBeenCalledWith(PROJECT_ID, 3, "PENDING", undefined);
        expect(statusOf(result, "c")).toBe("PENDING");
        expect(String(accept.mock.calls[0][0].message)).toContain("reason of its rejection is erased");
        accept.mockRestore();
    });

    it("TC-QTH6: VALIDATE N REVIEWED validates the pending samples reviewed with their graphs; a refusal does not stop the others", async () => {
        rows = [row(1, "a", "PENDING"), row(2, "b", "PENDING"), row(3, "c", "PENDING"), row(4, "d", "PENDING")];
        mockedGraphs.mockImplementation(async (_projectId, sampleId) => {
            if (sampleId === 3) throw new Error("Cannot get sample QC graphs");
            return mockQcGraphs(nameOf(sampleId));
        });
        const { result } = await renderQcTab();
        await waitFor(() => expect(result.current.queue.samples.d?.status).toBe("done"));
        expect(result.current.queue.samples.c).toMatchObject({ status: "error", message: expect.stringContaining("raw particle data") });

        // d is not reviewed; c only showed an error.
        act(() => result.current.queue.markReviewed(["a", "b", "c"]));
        expect(result.current.reviewedToValidate).toEqual(["a", "b"]);

        mockedSetQc.mockRejectedValueOnce(new Error("Cannot update sample visual QC"));
        const confirm = answerConfirmDialogs(true);
        await act(async () => { await result.current.validateReviewed(); });
        expect(confirm.mock.calls[0][0].title).toBe("Validate 2 samples");
        expect(mockedSetQc.mock.calls.map(([, id, status]) => [id, status])).toEqual([[1, "VALIDATED"], [2, "VALIDATED"]]);
        expect(statusOf(result, "a")).toBe("PENDING");
        expect(statusOf(result, "b")).toBe("VALIDATED");
        expect(result.current.snackbar.severity).toBe("warning");
        expect(String(result.current.snackbar.message)).toContain("a (Cannot update sample visual QC)");
        expect(result.current.batchProgress).toBeNull();
        expect(result.current.reviewedToValidate).toEqual(["a"]);
    });

    it("TC-QTH7: a rejected sample is deleted through a task, then leaves the list", async () => {
        mockedDelete.mockResolvedValue({ task_id: 55 } as Task);
        mockedWaitForTask.mockResolvedValue({ task_id: 55, task_status: "DONE" } as Task);
        const { result } = await renderQcTab({ initialSampleIds: [2, 3] });

        const confirm = answerConfirmDialogs(true);
        await act(async () => { await result.current.deleteSample("c"); });

        expect(confirm.mock.calls[0][0].title).toBe('Delete "c"');
        expect(mockedDelete).toHaveBeenCalledWith(PROJECT_ID, 3);
        expect(mockedWaitForTask).toHaveBeenCalledWith(55, expect.anything());
        expect(listed(result)).toEqual(["b"]);
        expect(result.current.samples.map((s) => s.sample_name)).toEqual(["a", "b", "d"]);
        expect(result.current.snackbar.severity).toBe("success");
    });

    it("TC-QTH8: the look-ahead pauses once QC_TAB_LOOK_AHEAD_LIMIT samples wait to be reviewed", async () => {
        rows = Array.from({ length: 40 }, (_, i) => row(i + 1, `s${String(i + 1).padStart(2, "0")}`, "PENDING"));
        const { result } = await renderQcTab();
        // 40 samples of a UVP5 project: pages of 10.
        expect(result.current.queue.pageSize).toBe(10);

        await waitFor(() => expect(mockedGraphs).toHaveBeenCalledTimes(QC_TAB_LOOK_AHEAD_LIMIT));
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(mockedGraphs).toHaveBeenCalledTimes(QC_TAB_LOOK_AHEAD_LIMIT);

        act(() => result.current.queue.markReviewed(["s01", "s02"]));
        await waitFor(() => expect(mockedGraphs).toHaveBeenCalledTimes(QC_TAB_LOOK_AHEAD_LIMIT + 2));
    });
});
