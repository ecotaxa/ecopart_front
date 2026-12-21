import { http } from "@/shared/api/http";
import type { ProjectPrivacyStatus } from "../utils/projectAccess";
import { PROJECTS_ROOT_QUERY_KEY } from "./projects.api";

// ============================================================================
// PROJECT STATISTICS API
// ============================================================================
// Everything the STATS tab of a project shows, served in one call by
// GET /projects/:project_id/stats (ecopart_back project-stats.ts). Any logged-in
// user may read it; `raw_backup` is null for a user without privilege on the
// project. The EcoTaxa part comes from the statistics the backend keeps per
// sample: while some are still being read from EcoTaxa (`ecotaxa.partial`),
// the hook asks again until they are complete.
// ============================================================================

export interface ProjectStatsCounts {
    /** Distinct station ids of the samples. */
    stations: number;
    samples: number;
    /** Sum of the samples' particle counts (unknown counts as 0). */
    particles: number;
    /** Sum of the samples' vignette counts. */
    vignettes: number;
    /** Export tasks of the project, whatever their status. */
    exports: number;
}

/** The privacy timeline: the dates are null while the project has no sample. */
export interface ProjectStatsPrivacy {
    status: ProjectPrivacyStatus;
    oldest_sample_utc_date_time: string | null;
    visible_utc_date_time: string | null;
    public_utc_date_time: string | null;
    open_utc_date_time: string | null;
}

export interface ProjectStatsRawBackup {
    last_backup_utc_date_time: string | null;
    /** Samples imported after the last backup (every sample when there was none). */
    nb_samples_not_backed_up: number;
}

export interface ProjectStatsMapSample {
    sample_id: number;
    sample_name: string;
    /** Position of the sample metadata. */
    latitude: number | null;
    longitude: number | null;
    /** Position read from the CTD file, when it has one. */
    ctd_latitude: number | null;
    ctd_longitude: number | null;
    /** Which of the two positions the project uses as the sample position. */
    use_ctd_coordinates: boolean;
    /** Both positions are known and more than 5 km apart. */
    coordinates_mismatch: boolean;
    /** Depth reached by the sample, from its maximum pressure; null when unknown. */
    max_depth_m: number | null;
    /** Deepest GEBCO sea floor within 2 km of the position used: 0 on land, null when unknown (lakes). */
    seafloor_depth_m: number | null;
    /** On land, or deeper than the sea floor by more than 10 m and 5 %. */
    below_seafloor: boolean;
    /** The latitude or the longitude of the position used is 0: most likely a value never filled in. */
    zero_coordinate: boolean;
}

export interface ProjectStatsMap {
    samples: ProjectStatsMapSample[];
    /** 0 when the project disables the CTD check. */
    nb_samples_without_ctd: number;
    nb_coordinates_mismatches: number;
    nb_samples_below_seafloor: number;
    nb_samples_with_zero_coordinate: number;
}

export interface PressureHistogramBin {
    /** Upper edge of the 100 dbar bin. */
    max_pressure: number;
    nb_profiles: number;
}

export interface ProjectStatsSamples {
    sample_types: { depth: number; time: number; total: number };
    /** dbar */
    pressure_range: { min: number; max: number } | null;
    /** µm (ESD) */
    size_range: { min: number; max: number } | null;
    time_range: { start: string; end: string } | null;
    max_pressure_histogram: PressureHistogramBin[];
    /** Samples whose instrument parameters differ from the most common ones of the project. */
    nb_instrument_parameter_mismatches: number;
    /** Samples with objects outside the size classes of the instrument model. */
    nb_object_size_mismatches: number;
    /** Samples dated before 2008, in the future, or with an unreadable date. */
    nb_suspicious_dates: number;
    /** The samples span more than a year, while the project keeps the time duration check. */
    time_span_over_a_year: boolean;
    /** Samples with a minimum pressure below -5 dbar or a maximum above 6500 dbar, and depth samples without a positive maximum. */
    nb_suspicious_pressures: number;
    /** A UVP5HD project whose data were not declared filtered before import. */
    unfiltered_uvp5hd: boolean;
    /** One entry per configured acquisition frequency, the earliest sampled first, the unknown one last. */
    acquisition_frequencies: ProjectStatsAcquisitionFrequency[];
    /** When the project has data; missing from an older backend. */
    sampling_dates?: ProjectStatsSamplingDates;
}

/** The sampling date of each sample, by sample type, earliest first (ISO, UTC); unreadable dates are left out. */
export interface ProjectStatsSamplingDates {
    depth: string[];
    time: string[];
}

/** The samples acquired at one configured frequency, and when. */
export interface ProjectStatsAcquisitionFrequency {
    /** Hz, as configured on the instrument; null for the samples whose files give none. */
    frequency_hz: number | null;
    nb_samples: number;
    first_sampling_utc_date_time: string | null;
    last_sampling_utc_date_time: string | null;
}

export interface ClassificationShares {
    /** Share of the samples with EcoTaxa stats in each state, in percent (0–100). */
    fully_validated: number;
    fully_predicted: number;
    partially_validated: number;
    partially_predicted: number;
}

export interface ProjectStatsEcoTaxa {
    /** The project is linked to an EcoTaxa project; every other field is empty otherwise. */
    linked: boolean;
    /** Display names of the taxa used, sorted. */
    categories: string[];
    classification: ClassificationShares;
    /** The objects of the samples with EcoTaxa stats, by classification state. */
    objects: { total: number; validated: number; predicted: number };
    nb_samples_with_stats: number;
    /** Some samples have no stats yet: the backend reads them from EcoTaxa in the background. */
    partial: boolean;
    nb_samples_pending: number;
    /** Samples of the project not imported in EcoTaxa. */
    nb_samples_not_imported: number;
    /** Every sample imported in EcoTaxa has its stats and every object of theirs is validated. */
    classification_completed: boolean;
}

export interface ProjectStats {
    project_id: number;
    generated_at: string;
    counts: ProjectStatsCounts;
    privacy: ProjectStatsPrivacy;
    /** Null for a user without privilege on the project. */
    raw_backup: ProjectStatsRawBackup | null;
    map: ProjectStatsMap;
    samples: ProjectStatsSamples;
    ecotaxa: ProjectStatsEcoTaxa;
}

/** React Query key of one project's statistics (invalidated with the project). */
export const projectStatsQueryKey = (projectId: number) => [...PROJECTS_ROOT_QUERY_KEY, "stats", projectId] as const;

/**
 * The statistics of a project.
 * Endpoint: GET /projects/:project_id/stats
 */
export function fetchProjectStats(projectId: number): Promise<ProjectStats> {
    return http<ProjectStats>(`/projects/${projectId}/stats`);
}
