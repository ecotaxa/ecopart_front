import type { SampleData } from "../api/projects.api";
import type { QcSampleState } from "./qcReview";

/**
 * Visual QC status of an imported sample.
 * - PENDING: nobody has decided yet (imported as pending, or put back to pending)
 * - VALIDATED: its graphs were checked; it may be sent to EcoTaxa and exported
 * - REJECTED: its graphs were checked and it is to be redone in Zooprocess or UVPapp (reason required)
 */
export type VisualQcStatus = "PENDING" | "VALIDATED" | "REJECTED";

export const VISUAL_QC_STATUSES: readonly VisualQcStatus[] = ["PENDING", "VALIDATED", "REJECTED"];

export const QC_STATUS_DISPLAY: Record<VisualQcStatus, { label: string; color: "info" | "success" | "error"; textColor: string }> = {
    PENDING: { label: "Pending", color: "info", textColor: "info.main" },
    VALIDATED: { label: "Validated", color: "success", textColor: "success.main" },
    REJECTED: { label: "Rejected", color: "error", textColor: "error.main" },
};

/** A sample without a status is pending, as the backend creates it. */
export const visualQcStatusOf = (sample: Pick<SampleData, "visual_qc_status_label">): VisualQcStatus => {
    const label = sample.visual_qc_status_label;
    return label === "VALIDATED" || label === "REJECTED" ? label : "PENDING";
};

/** The backend sends the validator as "first last (email)"; the email has its own field. */
export const stripEmail = (validator?: string | null): string | null =>
    validator?.replace(/\s*\([^)]*\)\s*$/, "").trim() || null;

/** What the QC tab lists: one status or every one of them. */
export type QcStatusFilter = VisualQcStatus | "ALL";

export interface QcListFilters {
    status: QcStatusFilter;
    /** Part of the sample name, any case; blank = every name. */
    search: string;
    /** Only these samples (the selection brought from the Data tab); null = every sample. */
    onlyIds: ReadonlySet<number> | null;
}

/** The samples within the search and the Data tab selection, whatever their status. */
export const qcSamplesInScope = (samples: SampleData[], { search, onlyIds }: Omit<QcListFilters, "status">): SampleData[] => {
    const needle = search.trim().toLowerCase();
    return samples.filter((sample) =>
        (onlyIds === null || onlyIds.has(sample.sample_id))
        && (needle === "" || sample.sample_name.toLowerCase().includes(needle)));
};

/** The samples the QC tab lists for these filters, in the order of `samples`. */
export const filterQcSamples = (samples: SampleData[], filters: QcListFilters): SampleData[] =>
    qcSamplesInScope(samples, filters).filter((sample) => filters.status === "ALL" || visualQcStatusOf(sample) === filters.status);

/** How many samples of each status, for the counts of the status filter. */
export const countQcStatuses = (samples: SampleData[]): Record<QcStatusFilter, number> => {
    const counts: Record<QcStatusFilter, number> = { ALL: samples.length, PENDING: 0, VALIDATED: 0, REJECTED: 0 };
    samples.forEach((sample) => { counts[visualQcStatusOf(sample)] += 1; });
    return counts;
};

/**
 * The samples VALIDATE N REVIEWED marks validated: listed, still pending, and reviewed with their
 * graphs on screen. A card that only showed an error certifies nothing.
 */
export const qcSamplesToValidateInBatch = (
    listedNames: string[],
    statusByName: ReadonlyMap<string, VisualQcStatus>,
    graphs: Record<string, QcSampleState>,
    reviewedNames: ReadonlySet<string>,
): string[] =>
    listedNames.filter((name) =>
        statusByName.get(name) === "PENDING" && reviewedNames.has(name) && graphs[name]?.status === "done");
