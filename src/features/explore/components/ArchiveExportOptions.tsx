import { Alert, RadioGroup, Stack, Typography } from "@mui/material";

import type { ExportTableFormat } from "../api/export.api";
import type { ExploreExportSubset } from "../types/explore.types";
import {
    archiveComponentCounts,
    samplesWord,
    type ArchiveOptions,
    type OptionalArchiveComponent,
} from "../utils/exportSelection";
import { CheckChoice, OptionGroup, RadioChoice } from "./ExportOptionBlocks";

interface ArchiveExportOptionsProps {
    options: ArchiveOptions;
    onChange: (patch: Partial<ArchiveOptions>) => void;
    /** The samples the archive recovery will take. */
    subset: ExploreExportSubset;
}

const COMPONENT_TEXTS: Record<OptionalArchiveComponent, { label: string; description: string; none: string }> = {
    lpm: {
        label: "Particle data (LPM)",
        description: "UVP5: the work archive (dat, HDR, bru). UVP6: particules.csv and metadata.ini.",
        none: "No sample in your selection.",
    },
    images: {
        label: "Vignettes",
        description: "The samples imported with their images.",
        none: "No sample of your selection was imported with images.",
    },
    instrument_config: {
        label: "Instrument configuration and acquisition headers",
        description: "UVP5 only. The UVP6 keeps its configuration in metadata.ini, shipped with the particle data.",
        none: "UVP5 only: no UVP5 sample in your selection.",
    },
    ctd: {
        label: "CTD files",
        description: "The samples without a CTD file are skipped.",
        none: "No sample of your selection has a CTD file.",
    },
    ecotaxa: {
        label: "EcoTaxa classification",
        description: "One EcoTaxa export per linked project, objects without images.",
        none: "No sample of your selection was imported in EcoTaxa.",
    },
};

const COMPONENT_ORDER: readonly OptionalArchiveComponent[] = ["lpm", "images", "instrument_config", "ctd", "ecotaxa"];

/** The options of the archive recovery: the components to copy, and the format of the metadata tables. */
export default function ArchiveExportOptions({ options, onChange, subset }: ArchiveExportOptionsProps) {
    const counts = archiveComponentCounts(subset);
    const total = subset.sample_ids.length;
    const setComponent = (component: OptionalArchiveComponent, checked: boolean) =>
        onChange({ components: { ...options.components, [component]: checked } });
    const ecotaxaIncluded = options.components.ecotaxa && counts.ecotaxa > 0;

    return (
        <Stack spacing={3.5}>
            <Typography variant="body2" color="text.secondary">
                Pick the components. Each one is copied as imported, per project and per sample.
            </Typography>

            <OptionGroup title="Components">
                <CheckChoice
                    checked
                    disabled
                    label="Sample and project metadata"
                    description="metadata/samples and metadata/projects, always included."
                />
                {COMPONENT_ORDER.map((component) => {
                    const text = COMPONENT_TEXTS[component];
                    const available = counts[component] > 0;
                    return (
                        <CheckChoice
                            key={component}
                            checked={available && options.components[component]}
                            onChange={(checked) => setComponent(component, checked)}
                            disabled={!available}
                            label={text.label}
                            // Said only when it tells something: the particle data are there for every sample.
                            tag={available && counts[component] < total ? `${samplesWord(counts[component])} of ${total}` : undefined}
                            description={available ? text.description : text.none}
                        />
                    );
                })}
                <CheckChoice
                    nested
                    checked={ecotaxaIncluded && options.ecotaxa_exclude_not_living}
                    onChange={(ecotaxa_exclude_not_living) => onChange({ ecotaxa_exclude_not_living })}
                    disabled={!ecotaxaIncluded}
                    label="Exclude not living categories"
                    description="Keeps the living categories only."
                />
            </OptionGroup>

            <OptionGroup title="Table format" hint="For the metadata tables only; the copied files keep their format.">
                <RadioGroup
                    aria-label="Table format"
                    value={options.format}
                    onChange={(_event, value) => onChange({ format: value as ExportTableFormat })}
                >
                    <RadioChoice value="tsv" label="TSV" />
                    <RadioChoice value="parquet" label="Parquet" />
                </RadioGroup>
            </OptionGroup>

            <Alert severity="info" variant="outlined">
                The files are returned as imported: pressures are not offset-corrected and the descent filter is
                not applied, so numbers recomputed from them differ from EcoPart&apos;s until you reapply both.
                The README of the archive explains which values differ from the metadata tables.
            </Alert>
        </Stack>
    );
}
