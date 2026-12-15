import { Box, FormControl, InputLabel, MenuItem, RadioGroup, Select, Stack, Typography } from "@mui/material";

import type { BinnedBinMode, ExportTableFormat } from "../api/export.api";
import type { ExploreExportSubset, ExploreSizeClasses } from "../types/explore.types";
import { PRESSURE_BIN, TIME_BIN } from "../utils/exploreFilters";
import { NEXT_VERSION, SIZE_CLASS_COUNT, binAxes, describeSampleTypes, type BinnedOptions } from "../utils/exportSelection";
import BoundedNumberField from "./BoundedNumberField";
import { CheckChoice, OptionGroup, RadioChoice } from "./ExportOptionBlocks";

interface BinnedExportOptionsProps {
    options: BinnedOptions;
    onChange: (patch: Partial<BinnedOptions>) => void;
    /** The samples the binned export will take. */
    subset: ExploreExportSubset;
}

/** Upper bound of the last size class of each histogram. */
const LARGEST_CLASS: Record<ExploreSizeClasses, string> = { reduced: "16.4 mm", detailed: "26 mm" };

/** The options of the binned export: bin axis, size classes, bin sizes, content, format of the particle table. */
export default function BinnedExportOptions({ options, onChange, subset }: BinnedExportOptionsProps) {
    const axes = binAxes(subset, options.bin_mode);

    return (
        <Stack spacing={3.5}>
            <Typography variant="body2" color="text.secondary">
                The bins chosen for the Explore graphs are proposed; change them here if needed.
            </Typography>

            <OptionGroup title="Bin axis" hint="Which axis slices each sample.">
                <RadioGroup
                    aria-label="Bin axis"
                    value={options.bin_mode}
                    onChange={(_event, value) => onChange({ bin_mode: value as BinnedBinMode })}
                >
                    <RadioChoice
                        value="auto"
                        label="Follow each sample type"
                        description={`Depth profiles are binned by depth, time series by time. Your selection holds ${describeSampleTypes(subset)}.`}
                    />
                    <RadioChoice value="depth" label="Depth for every sample" />
                    <RadioChoice value="time" label="Time for every sample" />
                </RadioGroup>
            </OptionGroup>

            <OptionGroup title="Particles size classes" hint="Histogram of the size spectra, as in the Explore graphs.">
                <RadioGroup
                    aria-label="Particles size classes"
                    value={options.size_classes}
                    onChange={(_event, value) => onChange({ size_classes: value as ExploreSizeClasses })}
                >
                    <RadioChoice
                        value="reduced"
                        label={`Reduced (${SIZE_CLASS_COUNT.reduced} classes)`}
                        description={`From 1 µm to over ${LARGEST_CLASS.reduced}. Each class sums three consecutive detailed classes.`}
                    />
                    <RadioChoice
                        value="detailed"
                        label={`Detailed (${SIZE_CLASS_COUNT.detailed} classes)`}
                        description={`From 1 µm to over ${LARGEST_CLASS.detailed}, the classes EcoPart computes. Nothing is merged.`}
                    />
                </RadioGroup>
            </OptionGroup>

            <OptionGroup title="Bin size" hint="Uniform steps from 0 m, or from midnight UTC.">
                <Stack direction="row" spacing={2} sx={{ mt: 1.5, flexWrap: "wrap", rowGap: 2 }}>
                    <BoundedNumberField
                        label="Depth bin"
                        value={options.depth_bin}
                        min={PRESSURE_BIN.min}
                        max={PRESSURE_BIN.max}
                        onChange={(depth_bin) => onChange({ depth_bin })}
                        unit="m"
                        disabled={!axes.depth}
                        sx={{ width: 150 }}
                    />
                    <FormControl size="small" sx={{ width: 150 }} disabled={!axes.time}>
                        <InputLabel id="export-time-bin-label">Time bin</InputLabel>
                        <Select
                            labelId="export-time-bin-label"
                            label="Time bin"
                            value={options.time_bin}
                            onChange={(event) => onChange({ time_bin: Number(event.target.value) })}
                        >
                            {TIME_BIN.allowed.map((hours) => <MenuItem key={hours} value={hours}>{hours} h</MenuItem>)}
                        </Select>
                    </FormControl>
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    Depth bins of {PRESSURE_BIN.min} to {PRESSURE_BIN.max} m, time bins of {TIME_BIN.allowed[0]} to {TIME_BIN.allowed[TIME_BIN.allowed.length - 1]} h.
                    {!axes.depth && " No sample is binned by depth."}
                    {!axes.time && " No sample is binned by time."}
                    {" "}Every bin between the first and the last image used is written, an empty one with a zero volume.
                </Typography>
                <Box sx={{ mt: 0.5 }}>
                    <CheckChoice
                        checked={false}
                        disabled
                        label="Custom bin bounds"
                        tag={NEXT_VERSION}
                        description="For example 0 to 10, 10 to 200, 200 m to the deepest image."
                    />
                </Box>
            </OptionGroup>

            <OptionGroup title="Content" hint="Per bin and per size class.">
                <CheckChoice
                    checked
                    disabled
                    label="Sample and project metadata"
                    description="metadata/samples.tsv and metadata/projects.tsv, always included and always in TSV."
                />
                <CheckChoice
                    checked
                    disabled
                    label="Particle size spectra"
                    description={`${SIZE_CLASS_COUNT[options.size_classes]} size classes from 1 µm to over ${LARGEST_CLASS[options.size_classes]}. Concentration, biovolume, mean grey and QC flag per class.`}
                />
                <CheckChoice
                    checked={false}
                    disabled
                    label="EcoTaxa classification per bin"
                    tag={NEXT_VERSION}
                    description="Concentration and biovolume per taxonomic category."
                />
                <CheckChoice checked={false} disabled label="CTD per bin" tag={NEXT_VERSION} />
            </OptionGroup>

            <OptionGroup title="Particle table format" hint="Applies to the particle table. The metadata tables are always TSV.">
                <RadioGroup
                    aria-label="Particle table format"
                    value={options.format}
                    onChange={(_event, value) => onChange({ format: value as ExportTableFormat })}
                >
                    <RadioChoice
                        value="tsv"
                        label="TSV"
                        description="Tab-separated UTF-8, one header row, NA for a value that does not exist. Opens anywhere."
                    />
                    <RadioChoice
                        value="parquet"
                        label="Parquet"
                        description="Typed columns, Snappy compression, null where the TSV has NA. For R, Python, DuckDB and large selections."
                    />
                    <RadioChoice value="odv" disabled label="ODV" tag="Not available yet" description="Ocean Data View layout." />
                </RadioGroup>
            </OptionGroup>
        </Stack>
    );
}
