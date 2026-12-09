import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AlertColor } from "@mui/material";

import { ApiError } from "@/shared/api/http";
import { confirmDialog } from "@/shared/confirm/confirm.store";
import { ConfirmWarningMessage } from "@/shared/components/ConfirmWarningMessage";
import { useLeaveSignal } from "@/shared/hooks/useLeaveSignal";
import { extractErrorMessage } from "@/shared/utils/errorMessage";
import { ALL_PAGE_SIZE, toRequestLimit } from "@/shared/utils/pageSizeOptions";
import {
    deleteProjectSample,
    getSampleQcGraphs,
    isTaskCancelled,
    isTaskDone,
    searchProjectSamples,
    setSampleVisualQc,
    waitForTask,
    type SampleData,
} from "../api/projects.api";
import { defaultQcPageSize, type QcSampleState } from "../utils/qcReview";
import {
    countQcStatuses,
    filterQcSamples,
    qcSamplesInScope,
    qcSamplesToValidateInBatch,
    visualQcStatusOf,
    type QcListFilters,
    type QcStatusFilter,
    type VisualQcStatus,
} from "../utils/qcStatus";
import { useQcGraphsQueue } from "./useQcGraphsQueue";

/**
 * Samples computed ahead of the operator in the QC tab. Lower than the pre-import review's: the tab
 * is opened to look at a few samples as often as to go through a whole project, and the server
 * computes one sample after the other for as long as it is open (11 to 17 s per UVP5 sample).
 */
export const QC_TAB_LOOK_AHEAD_LIMIT = 20;

// The API sits behind a reverse proxy that answers 502/504 in its place when a request runs too long.
const describeQcGraphsError = (error: unknown): string => {
    if (error instanceof ApiError && (error.status === 502 || error.status === 504)) {
        return "The server took too long to compute the graphs of this sample. Retry in a moment.";
    }
    const message = error instanceof Error ? error.message : "";
    // The catch-all of the route: the files the graphs are computed from could not be read.
    if (/cannot get sample qc graphs/i.test(message)) {
        return "The graphs could not be computed from the files of this sample: its raw particle data is most likely missing or unreadable on the server.";
    }
    if (/unknown instrument model/i.test(message)) {
        return "The instrument model of this project is not supported by the QC graphs (UVP5 and UVP6 only).";
    }
    if (/cannot access this project|user cannot be used/i.test(message)) {
        return "You are not allowed to see the QC graphs of this project.";
    }
    return message || "The graphs could not be loaded.";
};

/** What putting a sample back to pending undoes, said before it is done. */
const backToPendingMessage = (sample: SampleData, status: VisualQcStatus): ReactNode => {
    if (status === "REJECTED") {
        return "The reason of its rejection is erased: only the last decision on a sample is kept.";
    }
    const notValidated = "It will no longer be validated: it can't be sent to EcoTaxa, and exports that include it are refused, until it is validated again.";
    if (!sample.ecotaxa_sample_imported) return notValidated;
    return createElement(ConfirmWarningMessage, null,
        `${notValidated} It is already in EcoTaxa: its objects there are not touched. Deleting the sample to import it again would also delete its EcoTaxa objects and their classification.`);
};

export interface UseProjectQcTabOptions {
    /** The instrument model of the project, for the default page size (UVP5 samples are slower to compute). */
    instrumentModel?: string | null;
    /** The samples selected in the Data tab: the tab opens on them alone, whatever their status. */
    initialSampleIds?: number[] | null;
}

/**
 * The QC tab of a project: the QC graphs and the visual QC status of its imported samples, and the
 * status changes (validate, reject with a reason, back to pending, delete a rejected sample).
 *
 * Every sample of the project is loaded once; the filters (status, name, Data tab selection) pick the
 * ones listed. The list is drawn up when a filter changes, not when a status does: a card the operator
 * has just validated stays where it is, with its new status, instead of leaving the "Pending" list
 * under the pointer. The graphs are computed by {@link useQcGraphsQueue}, the cards on screen first.
 */
export const useProjectQcTab = (projectId: number, { instrumentModel, initialSampleIds }: UseProjectQcTabOptions = {}) => {
    const [samples, setSamples] = useState<SampleData[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [filters, setFilters] = useState<QcListFilters>(() => {
        const fromData = initialSampleIds && initialSampleIds.length > 0 ? new Set(initialSampleIds) : null;
        return { status: fromData ? "ALL" : "PENDING", search: "", onlyIds: fromData };
    });
    // Samples with a status change or a deletion on its way: their buttons wait for it.
    const [busyNames, setBusyNames] = useState<ReadonlySet<string>>(new Set());
    const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
    const [snackbar, setSnackbar] = useState<{ open: boolean; message: ReactNode; severity: AlertColor }>({ open: false, message: "", severity: "info" });
    const leaveSignal = useLeaveSignal(projectId);

    const byName = useMemo(() => new Map(samples.map((sample) => [sample.sample_name, sample])), [samples]);
    const statusByName = useMemo(() => new Map(samples.map((sample) => [sample.sample_name, visualQcStatusOf(sample)])), [samples]);
    // Read by the requests and the batch, which outlive the render that started them.
    const byNameRef = useRef(byName);
    useLayoutEffect(() => { byNameRef.current = byName; });

    const fetchGraphs = useCallback(async (name: string): Promise<QcSampleState> => {
        const sample = byNameRef.current.get(name);
        if (!sample) return { status: "error", message: "This sample is no longer in the project." };
        try {
            return { status: "done", graphs: await getSampleQcGraphs(projectId, sample.sample_id) };
        } catch (error) {
            console.error(`Failed to load the QC graphs of ${name}`, error);
            return { status: "error", message: describeQcGraphsError(error) };
        }
    }, [projectId]);

    const queue = useQcGraphsQueue({ active: !isLoading && loadError === null, fetchGraphs, lookAheadLimit: QC_TAB_LOOK_AHEAD_LIMIT });
    const queueRef = useRef(queue);
    useLayoutEffect(() => { queueRef.current = queue; });

    const showSnackbar = (message: ReactNode, severity: AlertColor = "info") => setSnackbar({ open: true, message, severity });
    const closeSnackbar = () => setSnackbar((prev) => ({ ...prev, open: false }));

    // The first list sets the page size, from the size of the project; the later ones keep the
    // operator's choice, and the graphs already computed.
    const listed = useRef(false);
    const relist = useCallback((all: SampleData[], next: QcListFilters) => {
        const names = filterQcSamples(all, next).map((sample) => sample.sample_name);
        if (listed.current) {
            queueRef.current.showNames(names);
        } else {
            listed.current = true;
            queueRef.current.start(names, defaultQcPageSize(instrumentModel, all.length));
        }
    }, [instrumentModel]);

    const filtersRef = useRef(filters);
    useLayoutEffect(() => { filtersRef.current = filters; });

    const loadSamples = useCallback(async () => {
        const signal = leaveSignal();
        setIsLoading(true);
        setLoadError(null);
        try {
            const response = await searchProjectSamples(projectId, {
                page: 1,
                limit: toRequestLimit(ALL_PAGE_SIZE),
                filters: [],
                sort_by: "asc(sample_name)",
            });
            if (signal.aborted) return;
            const all = response.samples ?? [];
            setSamples(all);
            relist(all, filtersRef.current);
        } catch (error) {
            if (signal.aborted) return;
            console.error("Failed to load the samples of the QC tab", error);
            setLoadError(extractErrorMessage(error, "The samples of the project could not be loaded."));
        } finally {
            if (!signal.aborted) setIsLoading(false);
        }
    }, [projectId, leaveSignal, relist]);

    useEffect(() => {
        void loadSamples();
    }, [loadSamples]);

    const updateFilters = (patch: Partial<QcListFilters>) => {
        const next = { ...filters, ...patch };
        setFilters(next);
        relist(samples, next);
    };
    const setStatusFilter = (status: QcStatusFilter) => updateFilters({ status });
    const setSearch = (search: string) => updateFilters({ search });
    /** Leaves the selection brought from the Data tab: every sample of the project again. */
    const clearDataSelection = () => updateFilters({ onlyIds: null });

    const markBusy = (name: string, busy: boolean) => setBusyNames((prev) => {
        if (prev.has(name) === busy) return prev;
        const next = new Set(prev);
        if (busy) next.add(name);
        else next.delete(name);
        return next;
    });

    const replaceSample = (updated: SampleData) =>
        setSamples((prev) => prev.map((sample) => (sample.sample_id === updated.sample_id ? { ...sample, ...updated } : sample)));

    /** One status change; false when it was refused (the reason is shown) or the user left. */
    const changeStatus = async (name: string, status: VisualQcStatus, comment?: string): Promise<boolean> => {
        const sample = byNameRef.current.get(name);
        if (!sample) return false;
        const signal = leaveSignal();
        markBusy(name, true);
        try {
            const updated = await setSampleVisualQc(projectId, sample.sample_id, status, comment);
            if (signal.aborted) return false;
            replaceSample(updated);
            return true;
        } catch (error) {
            if (signal.aborted) return false;
            console.error(`Failed to set the QC status of ${name}`, error);
            showSnackbar(`${name}: ${extractErrorMessage(error, "the QC status could not be changed.")}`, "error");
            return false;
        } finally {
            if (!signal.aborted) markBusy(name, false);
        }
    };

    const validateSample = (name: string) => { void changeStatus(name, "VALIDATED"); };

    /** REJECTED, with the reason the operator typed (required by the backend). */
    const rejectSample = (name: string, reason: string) => changeStatus(name, "REJECTED", reason);

    const putBackToPending = async (name: string) => {
        const sample = byNameRef.current.get(name);
        if (!sample) return;
        const confirmed = await confirmDialog({
            title: `Put "${name}" back to pending`,
            message: backToPendingMessage(sample, visualQcStatusOf(sample)),
            confirmLabel: "BACK TO PENDING",
            severity: "warning",
        });
        if (confirmed) await changeStatus(name, "PENDING");
    };

    /** A rejected sample, to be redone in Zooprocess or UVPapp and imported again. */
    const deleteSample = async (name: string) => {
        const sample = byNameRef.current.get(name);
        if (!sample) return;
        const ecoTaxa = sample.ecotaxa_sample_imported
            ? ", as well as its EcoTaxa sample and the classification of its objects"
            : "";
        const confirmed = await confirmDialog({
            title: `Delete "${name}"`,
            message: createElement(ConfirmWarningMessage, null,
                `This deletes the sample and its imported particle and image data from this project${ecoTaxa}. This cannot be undone. `
                + "Import it again once it has been redone in Zooprocess or UVPapp."),
            confirmLabel: "Delete",
        });
        if (!confirmed) return;

        const signal = leaveSignal();
        markBusy(name, true);
        try {
            // A DELETE_SAMPLE task: the sample exists until it is DONE, so the card waits for it.
            const task = await deleteProjectSample(projectId, sample.sample_id);
            showSnackbar(`Deleting ${name} (task #${task.task_id})...`, "info");
            const finished = await waitForTask(task.task_id, { signal });
            if (isTaskDone(finished.task_status)) {
                setSamples((prev) => prev.filter((other) => other.sample_id !== sample.sample_id));
                queueRef.current.remove(name);
                showSnackbar(`${name} deleted (task #${task.task_id}).`, "success");
            } else if (isTaskCancelled(finished.task_status)) {
                showSnackbar(`Deletion task #${task.task_id} was cancelled: ${name} is kept.`, "warning");
            } else {
                console.error(`Failed to delete ${name}:`, finished.task_error);
                showSnackbar(`Failed to delete ${name} (task #${task.task_id}): ${finished.task_error ?? "see the task log"}`, "error");
            }
        } catch (error) {
            // The user left the tab: the task goes on server-side, its notification tells the outcome.
            if (signal.aborted) return;
            console.error(`Failed to delete ${name}:`, error);
            showSnackbar(`Failed to delete ${name}: ${extractErrorMessage(error, "unknown error")}`, "error");
        } finally {
            if (!signal.aborted) markBusy(name, false);
        }
    };

    // The pending samples of the list reviewed with their graphs during this visit.
    const reviewedToValidate = qcSamplesToValidateInBatch(queue.names, statusByName, queue.samples, queue.reviewedNames)
        .filter((name) => !busyNames.has(name));

    /** VALIDATE N REVIEWED: one request per sample, one after the other; a refusal does not stop the others. */
    const validateReviewed = async () => {
        const names = reviewedToValidate;
        if (names.length === 0 || batchProgress !== null) return;
        const one = names.length === 1;
        const confirmed = await confirmDialog({
            title: `Validate ${names.length} ${one ? "sample" : "samples"}`,
            message: `The ${one ? "pending sample" : `${names.length} pending samples`} whose graphs you have gone through will be marked validated: ${one ? "it" : "they"} can then be sent to EcoTaxa and exported.`,
            confirmLabel: `VALIDATE ${names.length}`,
            severity: "primary",
        });
        if (!confirmed) return;

        const signal = leaveSignal();
        const failed: string[] = [];
        let validated = 0;
        setBatchProgress({ done: 0, total: names.length });
        for (const name of names) {
            if (signal.aborted) return;
            const sample = byNameRef.current.get(name);
            if (!sample) continue;
            markBusy(name, true);
            try {
                replaceSample(await setSampleVisualQc(projectId, sample.sample_id, "VALIDATED"));
                validated += 1;
            } catch (error) {
                console.error(`Failed to validate the QC of ${name}`, error);
                failed.push(`${name} (${extractErrorMessage(error, "unknown error")})`);
            } finally {
                markBusy(name, false);
            }
            setBatchProgress((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
        }
        if (signal.aborted) return;
        setBatchProgress(null);
        if (failed.length === 0) {
            showSnackbar(`QC validated for ${validated} ${validated === 1 ? "sample" : "samples"}.`, "success");
        } else {
            showSnackbar(`QC validated for ${validated} of ${names.length} samples; refused: ${failed.join(", ")}`, validated > 0 ? "warning" : "error");
        }
    };

    const inScope = qcSamplesInScope(samples, filters);

    return {
        samples, byName, statusByName, isLoading, loadError, reload: loadSamples,
        filters, setStatusFilter, setSearch, clearDataSelection,
        statusCounts: countQcStatuses(inScope),
        queue,
        busyNames,
        validateSample, rejectSample, putBackToPending, deleteSample,
        reviewedToValidate, validateReviewed, batchProgress,
        snackbar, closeSnackbar,
    };
};

export type ProjectQcTab = ReturnType<typeof useProjectQcTab>;
