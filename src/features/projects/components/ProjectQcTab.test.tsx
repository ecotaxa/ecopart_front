import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../api/projects.api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../api/projects.api")>()),
    searchProjectSamples: vi.fn(),
    getSampleQcGraphs: vi.fn(),
    setSampleVisualQc: vi.fn(),
    deleteProjectSample: vi.fn(),
    waitForTask: vi.fn(),
}));

import { getSampleQcGraphs, searchProjectSamples, setSampleVisualQc, type SampleData } from "../api/projects.api";
import { ProjectQcTab } from "./ProjectQcTab";
import { renderWithRouter } from "@/test/utils";
import { mockQcGraphs } from "@/test/helpers/qcGraphs.fixtures";

const mockedSearch = vi.mocked(searchProjectSamples);
const mockedGraphs = vi.mocked(getSampleQcGraphs);
const mockedSetQc = vi.mocked(setSampleVisualQc);

let rows: SampleData[];
const row = (sample_id: number, sample_name: string, visual_qc_status_label: string, extra: Partial<SampleData> = {}): SampleData =>
    ({ sample_id, sample_name, visual_qc_status_label, ...extra });

beforeEach(() => {
    vi.clearAllMocks();
    rows = [
        row(1, "a", "PENDING"),
        row(2, "b", "VALIDATED", { visual_qc_validation_utc_date_time: "2026-12-03T10:00:00Z", visual_qc_validator_user: "Ada Lovelace (ada@example.org)" }),
        row(3, "c", "REJECTED", { visual_qc_validation_utc_date_time: "2026-12-04T09:30:00Z", visual_qc_validator_user: "Ada Lovelace (ada@example.org)", visual_qc_comment: "descent filter cuts the profile" }),
        row(4, "d", "PENDING"),
    ];
    mockedSearch.mockImplementation(async () => ({ search_info: { total: rows.length } as never, samples: rows }));
    mockedGraphs.mockImplementation(async (_projectId, sampleId) => mockQcGraphs(rows.find((r) => r.sample_id === sampleId)!.sample_name));
    mockedSetQc.mockImplementation(async (_projectId, sampleId, status, comment) => ({
        ...rows.find((r) => r.sample_id === sampleId)!,
        visual_qc_status_label: status,
        visual_qc_comment: comment ?? null,
        visual_qc_validation_utc_date_time: status === "PENDING" ? null : "2026-12-09T12:00:00Z",
        visual_qc_validator_user: "Grace Hopper (grace@example.org)",
    }));
});

const renderTab = (props: Partial<React.ComponentProps<typeof ProjectQcTab>> = {}) =>
    renderWithRouter(<ProjectQcTab projectId={7} canChangeStatus canDelete={false} {...props} />);

const card = (name: string) => document.querySelector(`[data-sample-name="${name}"]`) as HTMLElement;
const shownCards = () => Array.from(document.querySelectorAll("[data-sample-name]"), (el) => el.getAttribute("data-sample-name"));
/** Waits for the graphs of `name`: its card then shows the pressure graph's legend. */
const graphsShown = (name: string) => waitFor(() => expect(within(card(name)).getByText(/images kept/i)).toBeInTheDocument());

describe("ProjectQcTab", () => {
    it("TC-QT1: opens on the pending samples; a member validates one, which stays in place with its new status", async () => {
        const user = userEvent.setup();
        renderTab();

        await waitFor(() => expect(shownCards()).toEqual(["a", "d"]));
        expect(screen.getByRole("button", { name: "Pending (2)" })).toHaveAttribute("aria-pressed", "true");
        await graphsShown("a");

        await user.click(within(card("a")).getByRole("button", { name: "VALIDATE" }));
        await waitFor(() => expect(within(card("a")).getByText("Validated")).toBeInTheDocument());
        expect(mockedSetQc).toHaveBeenCalledWith(7, 1, "VALIDATED", undefined);
        expect(within(card("a")).getByText(/Validated by Grace Hopper, UTC\s+2026-12-09 12:00:00/)).toBeInTheDocument();
        expect(within(card("a")).getByRole("button", { name: "BACK TO PENDING" })).toBeInTheDocument();
        expect(shownCards()).toEqual(["a", "d"]);
        expect(screen.getByRole("button", { name: "Pending (1)" })).toBeInTheDocument();
    });

    it("TC-QT2: without the right to change a status, the graphs and the statuses are shown without any button", async () => {
        renderTab({ canChangeStatus: false });
        await waitFor(() => expect(shownCards()).toEqual(["a", "d"]));
        await graphsShown("a");

        expect(within(card("a")).queryByRole("button", { name: "VALIDATE" })).not.toBeInTheDocument();
        expect(within(card("a")).queryByRole("button", { name: "REJECT" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /REVIEWED$/ })).not.toBeInTheDocument();
    });

    it("TC-QT3: REJECT asks for a reason, which the card then shows", async () => {
        const user = userEvent.setup();
        renderTab();
        await graphsShown("a");

        await user.click(within(card("a")).getByRole("button", { name: "REJECT" }));
        const dialog = await screen.findByRole("dialog", { name: 'Reject "a"' });
        const reject = within(dialog).getByRole("button", { name: "REJECT" });
        expect(reject).toBeDisabled();
        await user.type(within(dialog).getByRole("textbox", { name: /reason/i }), "   ");
        expect(reject).toBeDisabled();
        await user.type(within(dialog).getByRole("textbox", { name: /reason/i }), "image selection too short");
        await user.click(reject);

        await waitFor(() => expect(mockedSetQc).toHaveBeenCalledWith(7, 1, "REJECTED", "image selection too short"));
        await waitFor(() => expect(within(card("a")).getByText("image selection too short")).toBeInTheDocument());
        expect(within(card("a")).getByText("Rejected", { selector: ".MuiChip-label" })).toBeInTheDocument();
    });

    it("TC-QT4: a rejected sample offers BACK TO PENDING, and DELETE to a manager only; a validated one BACK TO PENDING only", async () => {
        const user = userEvent.setup();
        const { unmount } = renderTab();
        await user.click(await screen.findByRole("button", { name: "All (4)" }));
        await graphsShown("c");

        expect(within(card("c")).getByText("descent filter cuts the profile")).toBeInTheDocument();
        expect(within(card("c")).getByRole("button", { name: "BACK TO PENDING" })).toBeInTheDocument();
        expect(within(card("c")).queryByRole("button", { name: "DELETE" })).not.toBeInTheDocument();
        expect(within(card("b")).getByRole("button", { name: "BACK TO PENDING" })).toBeInTheDocument();
        expect(within(card("b")).queryByRole("button", { name: "REJECT" })).not.toBeInTheDocument();
        unmount();

        renderTab({ canDelete: true });
        await user.click(await screen.findByRole("button", { name: "All (4)" }));
        await graphsShown("c");
        expect(within(card("c")).getByRole("button", { name: "DELETE" })).toBeInTheDocument();
        expect(within(card("b")).queryByRole("button", { name: "DELETE" })).not.toBeInTheDocument();
    });

    it("TC-QT5: VALIDATE N REVIEWED validates the pending samples seen with their graphs, after a confirmation", async () => {
        const user = userEvent.setup();
        renderTab();
        await graphsShown("d");

        // Without layout (JSDOM) every settled card of the page counts as seen.
        const batch = await screen.findByRole("button", { name: "VALIDATE 2 REVIEWED" });
        await user.click(batch);
        const confirmation = await screen.findByRole("dialog", { name: "Validate 2 samples" });
        await user.click(within(confirmation).getByRole("button", { name: "VALIDATE 2" }));

        await waitFor(() => expect(mockedSetQc).toHaveBeenCalledTimes(2));
        expect(mockedSetQc.mock.calls.map(([, id]) => id)).toEqual([1, 4]);
        await waitFor(() => expect(screen.getByRole("button", { name: "VALIDATE REVIEWED" })).toBeDisabled());
    });

    it("TC-QT6: a sample whose graphs fail can't be validated; RETRY asks for them again", async () => {
        const user = userEvent.setup();
        mockedGraphs.mockRejectedValueOnce(new Error("Cannot get sample QC graphs"));
        renderTab();

        await waitFor(() => expect(within(card("a")).getByText("QC graphs unavailable")).toBeInTheDocument());
        expect(within(card("a")).getByRole("button", { name: "VALIDATE" })).toBeDisabled();
        expect(within(card("a")).getByRole("button", { name: "REJECT" })).toBeEnabled();

        await user.click(within(card("a")).getByRole("button", { name: "RETRY" }));
        await graphsShown("a");
        expect(within(card("a")).getByRole("button", { name: "VALIDATE" })).toBeEnabled();
    });

    it("TC-QT7: the status filter and the search pick the samples listed", async () => {
        const user = userEvent.setup();
        renderTab();
        await waitFor(() => expect(shownCards()).toEqual(["a", "d"]));

        await user.click(screen.getByRole("button", { name: "Rejected (1)" }));
        await waitFor(() => expect(shownCards()).toEqual(["c"]));

        await user.click(screen.getByRole("button", { name: "All (4)" }));
        await user.type(screen.getByRole("textbox", { name: /search a sample/i }), "B");
        await waitFor(() => expect(shownCards()).toEqual(["b"]));
        expect(screen.getByRole("button", { name: "All (1)" })).toBeInTheDocument();

        await user.clear(screen.getByRole("textbox", { name: /search a sample/i }));
        await user.type(screen.getByRole("textbox", { name: /search a sample/i }), "zzz");
        expect(await screen.findByText("No sample matches these filters.")).toBeInTheDocument();
    });

    it("TC-QT8: opened from the Data tab, the selection is shown until SHOW ALL SAMPLES", async () => {
        const user = userEvent.setup();
        renderTab({ initialSampleIds: [2, 3] });

        expect(await screen.findByText("Showing the 2 samples selected in the Data tab.")).toBeInTheDocument();
        await waitFor(() => expect(shownCards()).toEqual(["b", "c"]));

        await user.click(screen.getByRole("button", { name: "SHOW ALL SAMPLES" }));
        await waitFor(() => expect(shownCards()).toEqual(["a", "b", "c", "d"]));
        expect(screen.queryByText(/selected in the Data tab/)).not.toBeInTheDocument();
    });
});
