import type {
    ArchiveComponent,
    ArchiveExportRequest,
    BinnedBinMode,
    BinnedExportRequest,
    ExportTableFormat,
} from "../api/export.api";
import {
    PRIVACY_STATUSES,
    SAMPLE_TYPES,
    type ClassificationStateFilter,
    type ExploreAggregation,
    type ExploreExportSubset,
    type ExploreFilters,
    type ExploreProjectOption,
    type ExploreSampleType,
    type ExploreSizeClasses,
} from "../types/explore.types";
import { DEFAULT_AGGREGATION, MY_PROJECTS_LABEL, PRESSURE_BIN, PRIVACY_LABELS, TIME_BIN, createEmptyDraft, toFilters } from "./exploreFilters";

// ============================================================================
// The selection handed over by Explore
// ============================================================================

/** What the Explore page hands over to the Export selection page, and takes back on return. */
export interface SavedExploreSelection {
    filters: ExploreFilters;
    /** Bins of the Explore graphs: proposed as the bins of the binned export. */
    aggregation: ExploreAggregation;
    /** Size classes of the Explore graphs, only to give them back to Explore. */
    size_classes: Record<ExploreSampleType, ExploreSizeClasses>;
    /** ISO date-time of the hand-over. */
    selected_at: string;
}

// The session storage keeps the selection through a reload of the export page and through
// the browser Back button, and forgets it with the browser tab.
const STORAGE_KEY = "ecopart.explore.exportSelection";

const isSizeClasses = (value: unknown): value is ExploreSizeClasses => value === "reduced" || value === "detailed";

/** The export started from the page, kept so that coming back from its task page finds it again. */
export interface StartedExport {
    task_id: number;
    /** What was asked: "Binned export · 231 samples · 5 m · TSV". */
    description: string;
}

const STARTED_EXPORT_KEY = "ecopart.explore.startedExport";

/** A new hand-over from Explore: the export started for the previous selection is forgotten. */
export function saveExploreSelection(selection: SavedExploreSelection): void {
    try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
        window.sessionStorage.removeItem(STARTED_EXPORT_KEY);
    } catch {
        // Storage refused (private mode, quota): the export page asks to select again.
    }
}

/** Where the back button of the export page goes when the page was not opened from Explore (router state `backTo`). */
export interface ExportPageOrigin {
    path: string;
    label: string;
}

/** The `backTo` of the router state, null when absent or not an in-app path. */
export function readExportPageOrigin(state: unknown): ExportPageOrigin | null {
    const backTo = (state as { backTo?: Partial<ExportPageOrigin> } | null)?.backTo;
    if (typeof backTo?.path !== "string" || !backTo.path.startsWith("/") || typeof backTo.label !== "string") return null;
    return { path: backTo.path, label: backTo.label };
}

/**
 * The selection the EXPORT buttons of the project pages and of the projects list hand
 * over: every sample of the projects, with the defaults Explore would have, so that
 * "Modify selection" opens Explore on those projects.
 */
export function projectsExportSelection(projectIds: readonly number[]): SavedExploreSelection {
    return {
        filters: { ...toFilters(createEmptyDraft()), project_ids: [...projectIds] },
        aggregation: DEFAULT_AGGREGATION,
        size_classes: { depth: "reduced", time: "reduced" },
        selected_at: new Date().toISOString(),
    };
}

/** The selection handed over by Explore, null when there is none or when it cannot be read. */
export function readExploreSelection(): SavedExploreSelection | null {
    try {
        const raw = window.sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const saved = JSON.parse(raw) as Partial<SavedExploreSelection>;
        const filters = saved.filters;
        if (!filters || !Array.isArray(filters.sample_types) || filters.sample_types.length === 0) return null;

        const pressure_bin = Number(saved.aggregation?.pressure_bin);
        const time_bin = Number(saved.aggregation?.time_bin);
        return {
            // A criterion added since the hand-over (a tab left open across a release) gets its empty value.
            filters: { ...toFilters(createEmptyDraft()), ...filters },
            aggregation: {
                pressure_bin: Number.isInteger(pressure_bin) && pressure_bin >= PRESSURE_BIN.min && pressure_bin <= PRESSURE_BIN.max
                    ? pressure_bin
                    : DEFAULT_AGGREGATION.pressure_bin,
                time_bin: (TIME_BIN.allowed as readonly number[]).includes(time_bin) ? time_bin : DEFAULT_AGGREGATION.time_bin,
            },
            size_classes: {
                depth: isSizeClasses(saved.size_classes?.depth) ? saved.size_classes.depth : "reduced",
                time: isSizeClasses(saved.size_classes?.time) ? saved.size_classes.time : "reduced",
            },
            selected_at: typeof saved.selected_at === "string" ? saved.selected_at : new Date().toISOString(),
        };
    } catch {
        return null;
    }
}

/** The selection applied in Explore changed: what was handed over no longer stands. */
export function clearExploreSelection(): void {
    try {
        window.sessionStorage.removeItem(STORAGE_KEY);
        window.sessionStorage.removeItem(STARTED_EXPORT_KEY);
    } catch {
        // Nothing was stored either.
    }
}

export function saveStartedExport(started: StartedExport): void {
    try {
        window.sessionStorage.setItem(STARTED_EXPORT_KEY, JSON.stringify(started));
    } catch {
        // The task is still listed on the Tasks page.
    }
}

export function readStartedExport(): StartedExport | null {
    try {
        const raw = window.sessionStorage.getItem(STARTED_EXPORT_KEY);
        if (!raw) return null;
        const saved = JSON.parse(raw) as Partial<StartedExport>;
        if (typeof saved.task_id !== "number" || !Number.isInteger(saved.task_id)) return null;
        return { task_id: saved.task_id, description: typeof saved.description === "string" ? saved.description : "" };
    } catch {
        return null;
    }
}

// ============================================================================
// The criteria, in words
// ============================================================================

/** One line of the selection recap: a criterion and its values. */
export interface CriteriaGroup {
    label: string;
    values: string[];
}

const SAMPLE_TYPE_WORDS: Record<ExploreSampleType, string> = { depth: "Depth profiles", time: "Time series" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CLASSIFICATION_WORDS: Record<ClassificationStateFilter, string> = {
    all: "All classification states",
    fully_predicted: "Fully predicted samples",
    fully_validated: "Fully validated samples",
};

const formatHour = (hour: number) => `${String(Math.floor(hour)).padStart(2, "0")}:${hour % 1 ? "30" : "00"}`;

/** The criteria of a selection as the recap shows them: only those that are set. */
export function describeCriteria(filters: ExploreFilters, projects: readonly ExploreProjectOption[]): CriteriaGroup[] {
    const groups: CriteriaGroup[] = [];
    const add = (label: string, values: (string | false | null)[]) => {
        const kept = values.filter((value): value is string => Boolean(value));
        if (kept.length > 0) groups.push({ label, values: kept });
    };
    const titles = new Map(projects.map((project) => [project.project_id, project.project_title]));

    add("Sample type", SAMPLE_TYPES.filter((type) => filters.sample_types.includes(type)).map((type) => SAMPLE_TYPE_WORDS[type]));
    add("Project", filters.project_ids.map((id) => (titles.has(id) ? `${titles.get(id)} [${id}]` : `Project ${id}`)));
    add("Instrument", filters.instrument_models);
    if (filters.bounds) {
        const { north, south, east, west } = filters.bounds;
        add("Location", [`N ${north}`, `S ${south}`, `E ${east}`, `W ${west}`]);
    }
    add("Date", [
        filters.date_from && filters.date_to && `${filters.date_from} to ${filters.date_to}`,
        filters.date_from && !filters.date_to && `From ${filters.date_from}`,
        !filters.date_from && filters.date_to && `Until ${filters.date_to}`,
        filters.months.length > 0 && [...filters.months].sort((a, b) => a - b).map((month) => MONTHS[month - 1]).join(", "),
    ]);
    add("Sample", filters.sample_names.map((name) => `Name ${name}`));
    add("Time", [filters.hour_range && `${formatHour(filters.hour_range[0])} to ${formatHour(filters.hour_range[1])} UTC`]);
    add("Pressure", [filters.pressure_range && `${filters.pressure_range[0]} to ${filters.pressure_range[1]} dbar`]);
    add("Status", [
        ...PRIVACY_STATUSES.filter((status) => filters.privacy_statuses.includes(status)).map((status) => PRIVACY_LABELS[status]),
        filters.my_projects && MY_PROJECTS_LABEL,
    ]);
    add("CTD · EcoTaxa", [
        filters.ctd_only && "Linked to CTD data",
        filters.ecotaxa_imported_only && "Imported in EcoTaxa",
        filters.ecotaxa_exclude_not_living && "Not living categories excluded",
        CLASSIFICATION_WORDS[filters.classification_state],
    ]);
    return groups;
}

/** "3 depth profiles and 2 time series", or only the type the samples have. */
export function describeSampleTypes(subset: Pick<ExploreExportSubset, "nb_depth" | "nb_time">): string {
    const depth = `${formatCount(subset.nb_depth)} depth ${subset.nb_depth === 1 ? "profile" : "profiles"}`;
    const time = `${formatCount(subset.nb_time)} time series`;
    if (subset.nb_time === 0) return depth;
    if (subset.nb_depth === 0) return time;
    return `${depth} and ${time}`;
}

const countFormat = new Intl.NumberFormat("en");

export const formatCount = (count: number) => countFormat.format(count);

/** "1 sample", "12 samples". */
export const samplesWord = (count: number) => `${formatCount(count)} ${count === 1 ? "sample" : "samples"}`;

const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

/** "3 Nov 2026 at 10:52", in the time of the browser; null when the date cannot be read. */
export function formatDateTime(iso: string | null | undefined): string | null {
    if (!iso) return null;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : dateTimeFormat.format(date).replace(",", " at");
}

// ============================================================================
// The options of each export product
// ============================================================================

export type ExportProduct = "binned" | "archive";

/** Tag of what the page announces without offering it yet. */
export const NEXT_VERSION = "Next version";

export interface BinnedOptions {
    bin_mode: BinnedBinMode;
    size_classes: ExploreSizeClasses;
    /** m */
    depth_bin: number;
    /** hours */
    time_bin: number;
    /** Of the particle table; the metadata tables are always TSV. */
    format: ExportTableFormat;
}

/** The components of an archive recovery the user may leave out (the metadata tables are always in). */
export type OptionalArchiveComponent = Exclude<ArchiveComponent, "metadata">;

export const OPTIONAL_ARCHIVE_COMPONENTS: readonly OptionalArchiveComponent[] = ["lpm", "images", "instrument_config", "ctd", "ecotaxa"];

export interface ArchiveOptions {
    components: Record<OptionalArchiveComponent, boolean>;
    ecotaxa_exclude_not_living: boolean;
}

/** Size classes of each histogram. */
export const SIZE_CLASS_COUNT: Record<ExploreSizeClasses, number> = { reduced: 15, detailed: 45 };

/** Columns written per size class: concentration, biovolume, mean grey, QC flag. */
export const QUANTITIES_PER_CLASS = 4;

/** The bins of the Explore graphs are proposed; the detailed classes are what EcoPart computes. */
export function defaultBinnedOptions(aggregation: ExploreAggregation): BinnedOptions {
    return {
        bin_mode: "auto",
        size_classes: "detailed",
        depth_bin: aggregation.pressure_bin,
        time_bin: aggregation.time_bin,
        format: "tsv",
    };
}

/** Everything the samples have, with the "not living" choice already made in Explore. */
export function defaultArchiveOptions(filters: ExploreFilters): ArchiveOptions {
    return {
        components: { lpm: true, images: true, instrument_config: true, ctd: true, ecotaxa: true },
        ecotaxa_exclude_not_living: filters.ecotaxa_exclude_not_living,
    };
}

/** The axes the binned export slices the samples on. */
export function binAxes(
    subset: Pick<ExploreExportSubset, "nb_depth" | "nb_time">,
    bin_mode: BinnedBinMode,
): { depth: boolean; time: boolean } {
    if (bin_mode === "depth") return { depth: true, time: false };
    if (bin_mode === "time") return { depth: false, time: true };
    return { depth: subset.nb_depth > 0, time: subset.nb_time > 0 };
}

/**
 * Rows the depth profiles give once binned by depth: the pressure they cover over the
 * step, one more bin per profile for its last, partial one. Null when no profile is
 * binned by depth. The duration of the time series is not known here: no figure for them.
 */
export function estimateDepthRows(
    subset: Pick<ExploreExportSubset, "nb_depth" | "depth_extent_dbar">,
    options: Pick<BinnedOptions, "bin_mode" | "depth_bin">,
): number | null {
    if (options.bin_mode === "time" || subset.nb_depth === 0) return null;
    return Math.ceil(subset.depth_extent_dbar / options.depth_bin) + subset.nb_depth;
}

/** Samples each optional component of an archive recovery has something for. */
export function archiveComponentCounts(subset: ExploreExportSubset): Record<OptionalArchiveComponent, number> {
    const uvp5 = subset.instruments
        .filter((instrument) => instrument.label.toUpperCase().startsWith("UVP5"))
        .reduce((total, instrument) => total + instrument.count, 0);
    return {
        lpm: subset.sample_ids.length,
        images: subset.nb_with_vignettes,
        // The UVP6 keeps its configuration in metadata.ini, shipped with the particle data.
        instrument_config: uvp5,
        ctd: subset.nb_ctd,
        ecotaxa: subset.nb_ecotaxa,
    };
}

/** The components an archive recovery will hold: the metadata, then what is checked and exists for a sample at least. */
export function archiveComponents(subset: ExploreExportSubset, options: ArchiveOptions): ArchiveComponent[] {
    const counts = archiveComponentCounts(subset);
    return ["metadata", ...OPTIONAL_ARCHIVE_COMPONENTS.filter((component) => options.components[component] && counts[component] > 0)];
}

export const PRODUCT_LABELS: Record<ExportProduct, string> = { binned: "Binned export", archive: "Archive recovery" };

export const FORMAT_LABELS: Record<ExportTableFormat, string> = { tsv: "TSV", parquet: "Parquet" };

/** The formats a binned export comes in: the one chosen is for the particle table, the metadata tables are always TSV. */
export function describeBinnedFormats(format: ExportTableFormat): string {
    return format === "tsv" ? FORMAT_LABELS.tsv : `${FORMAT_LABELS[format]} for the particle table, TSV for the metadata tables`;
}

/** The bin sizes a binned export uses: "5 m depth bins", "1 h time bins", only the axes that slice a sample. */
export function describeBins(subset: Pick<ExploreExportSubset, "nb_depth" | "nb_time">, options: BinnedOptions): string[] {
    const axes = binAxes(subset, options.bin_mode);
    return [axes.depth && `${options.depth_bin} m depth bins`, axes.time && `${options.time_bin} h time bins`]
        .filter((text): text is string => Boolean(text));
}

/** What a binned export was asked, on one line: "Binned export · 231 samples · 5 m · Detailed classes · TSV". */
export function describeBinnedExport(subset: ExploreExportSubset, options: BinnedOptions): string {
    const axes = binAxes(subset, options.bin_mode);
    return [
        PRODUCT_LABELS.binned,
        samplesWord(subset.sample_ids.length),
        axes.depth && `${options.depth_bin} m`,
        axes.time && `${options.time_bin} h`,
        `${options.size_classes === "reduced" ? "Reduced" : "Detailed"} classes`,
        FORMAT_LABELS[options.format],
    ].filter(Boolean).join(" · ");
}

/** What an archive recovery was asked, on one line: "Archive recovery · 12 samples · 4 components". */
export function describeArchiveExport(subset: ExploreExportSubset, options: ArchiveOptions): string {
    const components = archiveComponents(subset, options).length;
    return [
        PRODUCT_LABELS.archive,
        samplesWord(subset.sample_ids.length),
        `${components} ${components === 1 ? "component" : "components"}`,
    ].join(" · ");
}

export function toBinnedRequest(subset: ExploreExportSubset, options: BinnedOptions): BinnedExportRequest {
    return {
        sample_ids: subset.sample_ids,
        bin_mode: options.bin_mode,
        bin_size_m: options.depth_bin,
        bin_size_h: options.time_bin,
        size_classes: options.size_classes,
        format: options.format,
    };
}

export function toArchiveRequest(subset: ExploreExportSubset, options: ArchiveOptions): ArchiveExportRequest {
    const export_types = archiveComponents(subset, options);
    return {
        sample_ids: subset.sample_ids,
        export_types,
        ecotaxa_exclude_not_living: export_types.includes("ecotaxa") && options.ecotaxa_exclude_not_living,
    };
}
