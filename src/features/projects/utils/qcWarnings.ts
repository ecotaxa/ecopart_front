import type { ProjectQcWarning, ProjectQcWarningCode } from "../api/projects.api";
import { pluralize } from "../components/stats/statsFormat";

/** A QC warning of the project lists, worded as on the STATS tab, with the samples it concerns. */
export function qcWarningLabel({ code, nb_samples }: ProjectQcWarning): string {
    const samples = pluralize(nb_samples ?? 0, "sample");
    switch (code) {
        case "samples_not_backed_up":
            return `${samples} imported without raw backup`;
        case "samples_without_ctd":
            return `Missing ${pluralize(nb_samples ?? 0, "CTD file")}`;
        case "coordinates_mismatches":
            return `Mismatch ${samples} GPS coordinates`;
        case "samples_below_seafloor":
            return `${samples} deeper than the sea floor`;
        case "samples_with_zero_coordinate":
            return `${samples} with latitude or longitude 0 (position probably wrong)`;
        case "instrument_parameter_mismatches":
            return `Mismatch in instrument parameters (${samples})`;
        case "object_size_mismatches":
            return `Mismatch instrument specification (${samples})`;
        case "suspicious_dates":
            return `Suspicious time range (${samples})`;
        case "time_span_over_a_year":
            return "Suspicious time range (project longer than a year)";
        case "suspicious_pressures":
            return `Suspicious pressure range (${samples})`;
        case "unfiltered_uvp5hd":
            return "Unfiltered UVP5HD project";
        case "ecotaxa_not_linked":
            return "Project not linked to an EcoTaxa project";
        case "samples_not_imported_in_ecotaxa":
            return `${samples} not imported in EcoTaxa`;
        case "classification_uncompleted":
            return "Classification uncompleted";
        default:
            return code;
    }
}

/**
 * The warnings of the STATS tab that concern some samples rather than the whole project: the
 * DATA tab lists the samples of one of them (the backend filters on `qc_warning`).
 */
export const SAMPLE_QC_WARNING_CODES = [
    "samples_not_backed_up",
    "samples_without_ctd",
    "coordinates_mismatches",
    "samples_below_seafloor",
    "samples_with_zero_coordinate",
    "instrument_parameter_mismatches",
    "object_size_mismatches",
    "suspicious_dates",
    "suspicious_pressures",
    "samples_not_imported_in_ecotaxa",
] as const satisfies readonly ProjectQcWarningCode[];
export type SampleQcWarningCode = (typeof SAMPLE_QC_WARNING_CODES)[number];

export const isSampleQcWarningCode = (code: unknown): code is SampleQcWarningCode =>
    typeof code === "string" && (SAMPLE_QC_WARNING_CODES as readonly string[]).includes(code);

/** The query parameter of the DATA tab that lists the samples of one warning. */
export const QC_WARNING_PARAM = "qc";

/** The DATA tab of the project, listing only the samples of the warning. */
export const qcWarningSamplesPath = (projectId: number, code: SampleQcWarningCode): string =>
    `/projects/${projectId}/data?${QC_WARNING_PARAM}=${code}`;

/** What the samples of a warning have in common, as the DATA tab says it when it lists them. */
export function qcWarningSamplesDescription(code: SampleQcWarningCode): string {
    switch (code) {
        case "samples_not_backed_up":
            return "imported since the last raw backup";
        case "samples_without_ctd":
            return "without an imported CTD file";
        case "coordinates_mismatches":
            return "whose metadata and CTD positions are more than 5 km apart";
        case "samples_below_seafloor":
            return "deeper than the sea floor at their position, or on land";
        case "samples_with_zero_coordinate":
            return "whose latitude or longitude is 0";
        case "instrument_parameter_mismatches":
            return "with other instrument parameters than the rest of the project";
        case "object_size_mismatches":
            return "with objects outside the size classes of the instrument";
        case "suspicious_dates":
            return "dated before 2008, in the future, or with an unreadable date";
        case "suspicious_pressures":
            return "with a suspicious pressure range";
        case "samples_not_imported_in_ecotaxa":
            return "not imported in EcoTaxa";
    }
}
