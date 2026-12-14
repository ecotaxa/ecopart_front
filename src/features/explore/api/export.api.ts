import { http } from "@/shared/api/http";
import type { Task } from "@/features/projects/api/projects.api";

import type { ExploreSizeClasses } from "../types/explore.types";

// ============================================================================
// EXPORT API
// ============================================================================
// Both routes take the ids of the samples to export and answer with the task
// that builds the archive: it is followed, and its file downloaded, through the
// /tasks routes (`projects.api.ts`). The ids come from
// POST /explore/export-selection, which only lists what each route accepts.
// ============================================================================

/** Format of the tables an export generates. */
export type ExportTableFormat = "tsv" | "parquet";

/** Axis slicing each sample: its own (`auto`: depth profiles by depth, time series by time), or one for all. */
export type BinnedBinMode = "auto" | "depth" | "time";

export interface BinnedExportRequest {
    sample_ids: number[];
    bin_mode: BinnedBinMode;
    /** Depth step in m, 1 to 100. */
    bin_size_m: number;
    /** Time step in hours, one of `TIME_BIN.allowed`. */
    bin_size_h: number;
    size_classes: ExploreSizeClasses;
    format: ExportTableFormat;
}

/** What an archive recovery may hold; `metadata` is always sent. */
export type ArchiveComponent = "metadata" | "lpm" | "images" | "instrument_config" | "ctd" | "ecotaxa";

export interface ArchiveExportRequest {
    sample_ids: number[];
    export_types: ArchiveComponent[];
    /** Read by the backend when `export_types` holds `ecotaxa`, required then. */
    ecotaxa_exclude_not_living: boolean;
    format: ExportTableFormat;
}

const post = <T>(path: string, body: unknown) => http<T>(path, { method: "POST", body: JSON.stringify(body) });

/** POST /exports/binned: starts the task computing the size spectra per bin. */
export function startBinnedExport(request: BinnedExportRequest): Promise<Task> {
    return post<Task>("/exports/binned", request);
}

/** POST /exports/archive: starts the task gathering the files of the samples as they were imported. */
export function startArchiveExport(request: ArchiveExportRequest): Promise<Task> {
    return post<Task>("/exports/archive", request);
}
