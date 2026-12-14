import type { ReactNode } from "react";
import { Box, Button, Divider, Stack, Typography } from "@mui/material";
import FileDownloadIcon from "@mui/icons-material/FileDownload";

import SectionCard from "@/shared/components/SectionCard";
import type { ArchiveComponent } from "../api/export.api";
import type { ExploreExportSubset } from "../types/explore.types";
import {
    FORMAT_LABELS,
    QUANTITIES_PER_CLASS,
    SIZE_CLASS_COUNT,
    archiveComponents,
    describeBins,
    estimateDepthRows,
    formatCount,
    samplesWord,
    type ArchiveOptions,
    type BinnedOptions,
    type ExportProduct,
} from "../utils/exportSelection";

interface ExportSummaryCardProps {
    product: ExportProduct;
    /** The samples the chosen product takes. */
    subset: ExploreExportSubset;
    binnedOptions: BinnedOptions;
    archiveOptions: ArchiveOptions;
    starting: boolean;
    onStart: () => void;
}

const ARCHIVE_FOLDERS: Record<ArchiveComponent, { folder: string; label: string }> = {
    metadata: { folder: "metadata/", label: "Metadata" },
    lpm: { folder: "lpm/", label: "Particle data" },
    images: { folder: "images/", label: "Vignettes" },
    instrument_config: { folder: "instrument_config/", label: "Instrument configuration" },
    ctd: { folder: "ctd/<p>/", label: "CTD" },
    ecotaxa: { folder: "ecotaxa/<p>/", label: "EcoTaxa" },
};

/** One entry of the archive tree: its name, indented under its folder, and what it holds. */
function TreeLine({ name, note, depth = 1 }: { name: string; note?: string; depth?: 0 | 1 | 2 }) {
    return (
        <Box component="li" sx={{ pl: depth * 2, fontWeight: depth === 0 ? 600 : 400, overflowWrap: "anywhere" }}>
            {name}
            {note && (
                <Box component="span" sx={{ color: "text.secondary", fontFamily: (theme) => theme.typography.fontFamily, ml: 1 }}>
                    {note}
                </Box>
            )}
        </Box>
    );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
    return (
        <Box>
            <Typography variant="caption" component="dt" color="text.secondary" sx={{ display: "block" }}>{label}</Typography>
            <Typography variant="body2" component="dd" sx={{ m: 0 }}>{children}</Typography>
        </Box>
    );
}

/** What the export will give, from the options as they stand, and the button that starts it. */
export default function ExportSummaryCard({ product, subset, binnedOptions, archiveOptions, starting, onStart }: ExportSummaryCardProps) {
    const nbSamples = subset.sample_ids.length;
    const samples = `${samplesWord(nbSamples)} in ${formatCount(subset.nb_projects)} ${subset.nb_projects === 1 ? "project" : "projects"}`;
    const extension = product === "binned" ? binnedOptions.format : archiveOptions.format;
    const components = archiveComponents(subset, archiveOptions);
    const rows = estimateDepthRows(subset, binnedOptions);
    const nbClasses = SIZE_CLASS_COUNT[binnedOptions.size_classes];

    return (
        <SectionCard sx={{ p: { xs: 2.5, md: 3 } }}>
            <Stack spacing={2.5}>
                <Typography variant="h6" component="h2">What you will get</Typography>

                <Box>
                    <Box
                        component="ul"
                        aria-label="Content of the archive"
                        sx={{
                            m: 0, p: 1.5, listStyle: "none", borderRadius: 1, bgcolor: "action.hover",
                            fontFamily: "monospace", fontSize: 13, lineHeight: 1.7,
                        }}
                    >
                        {product === "binned" ? (
                            <>
                                <TreeLine depth={0} name="ecopart_export_binned_<task>.zip" />
                                <TreeLine name="README.md" />
                                <TreeLine name="metadata/" />
                                <TreeLine depth={2} name={`projects.${extension}`} />
                                <TreeLine depth={2} name={`samples.${extension}`} />
                                <TreeLine name={`particles.${extension}`} note="one row per bin" />
                            </>
                        ) : (
                            <>
                                <TreeLine depth={0} name="ecopart_export_raw_<task>.zip" />
                                <TreeLine name="README.md" />
                                {components.map((component) => <TreeLine key={component} name={ARCHIVE_FOLDERS[component].folder} />)}
                            </>
                        )}
                    </Box>
                    {product === "archive" && (components.includes("ctd") || components.includes("ecotaxa")) && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
                            &lt;p&gt; is the project id.
                        </Typography>
                    )}
                </Box>

                <Stack component="dl" spacing={1.5} sx={{ m: 0 }}>
                    <Figure label="Samples">{samples}</Figure>
                    {product === "binned" ? (
                        <>
                            <Figure label="Bins">
                                {describeBins(subset, binnedOptions).join(" · ")}
                                {rows !== null && ` · about ${formatCount(rows)} rows for the depth profiles`}
                            </Figure>
                            <Figure label="Columns">
                                {nbClasses} size classes × {QUANTITIES_PER_CLASS} quantities = {nbClasses * QUANTITIES_PER_CLASS} columns,
                                after those describing the bin
                            </Figure>
                            <Figure label="Format">{FORMAT_LABELS[extension]}</Figure>
                        </>
                    ) : (
                        <>
                            <Figure label="Components">{components.map((component) => ARCHIVE_FOLDERS[component].label).join(" · ")}</Figure>
                            <Figure label="Size">Known once the task has gathered the files.</Figure>
                            <Figure label="Format">{FORMAT_LABELS[extension]} for the metadata tables</Figure>
                        </>
                    )}
                </Stack>

                <Divider />

                <Button
                    variant="contained"
                    size="large"
                    fullWidth
                    startIcon={<FileDownloadIcon />}
                    disabled={starting || nbSamples === 0}
                    onClick={onStart}
                >
                    {starting ? "Starting the export…" : "Start export"}
                </Button>
                <Typography variant="caption" color="text.secondary" sx={{ textAlign: "center" }}>
                    You can leave the page while the task runs.
                </Typography>
            </Stack>
        </SectionCard>
    );
}
