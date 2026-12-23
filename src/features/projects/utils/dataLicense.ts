/**
 * The license under which a project's data may be reused once other users may export them
 * (Public: binned export, Open: EcoTaxa export). Mirrors DATA_LICENSES in ecopart_back
 * `domain/entities/project.ts`: SPDX identifiers, written as is in the export metadata
 * (`project_data_license` of `metadata/projects.tsv`). The Creative Commons choices of EcoTaxa;
 * CC BY 4.0, the license of Argo data, is the default.
 */
export type DataLicense = "CC-BY-4.0" | "CC0-1.0" | "CC-BY-NC-4.0";

export const DEFAULT_DATA_LICENSE: DataLicense = "CC-BY-4.0";

export interface DataLicenseOption {
    id: DataLicense;
    label: string;
    description: string;
    url: string;
}

export const DATA_LICENSE_OPTIONS: readonly DataLicenseOption[] = [
    {
        id: "CC-BY-4.0",
        label: "CC BY 4.0",
        description: "Reuse allowed, commercial use included, citing the project (Argo data license).",
        url: "https://creativecommons.org/licenses/by/4.0/",
    },
    {
        id: "CC0-1.0",
        label: "CC0 1.0",
        description: "Public domain: reuse allowed without any condition.",
        url: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
    {
        id: "CC-BY-NC-4.0",
        label: "CC BY-NC 4.0",
        description: "Reuse allowed citing the project, but no commercial use.",
        url: "https://creativecommons.org/licenses/by-nc/4.0/",
    },
];

/** The option of a license; CC BY 4.0 when it is missing or unknown. */
export const dataLicenseOption = (license: string | null | undefined): DataLicenseOption =>
    DATA_LICENSE_OPTIONS.find((option) => option.id === license)
    ?? DATA_LICENSE_OPTIONS.find((option) => option.id === DEFAULT_DATA_LICENSE)!;
