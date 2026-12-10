import React from "react";
import { Box, Typography, Button, Chip, TextField } from "@mui/material";
import Grid from "@mui/material/Grid";

import { ecotaxaColors } from "@/theme";
import SectionCard from "@/shared/components/SectionCard";
import type { QcBinnedDepthProfile, SampleQcGraphs } from "../api/projects.api";
import { formatUtcDateTime } from "../utils/sampleFormat";
import { type QcChartSeries, QcProfileChart } from "./QcProfileChart";
import { useQcChartMetrics } from "./qcChartLayout";

// Shades of blue for the pixel-class series (graphs "for 1, 2 and 3 pixels"):
// light → medium → dark, so the three curves stay distinguishable.
const PIXEL_COLORS = [ecotaxaColors.mainblue[400], ecotaxaColors.mainblue[600], ecotaxaColors.mainblue[800]];

// Every graph of the card — the pressure profile and the binned ones below it — shares one height
// and one column width, so they all line up instead of drifting.
const CHART_HEIGHT = 420;
/** Gutter (theme units) around the graphs on md+ — the breathing room asked for after each graph. */
const GRID_SPACING_MD = 8;
/**
 * Extra space to the RIGHT of the pressure graph, taken from the metadata column rather than added
 * as padding on the graph's own cell — padding there would eat into the plot and shrink it.
 */
const AFTER_CHART_MARGIN_SX = { pl: { md: 4 } };

/** Map a backend binned profile into chart series (x = value, y = depth or time, per the profile's axis). */
const toSeries = (profile: QcBinnedDepthProfile): QcChartSeries[] =>
    profile.series.map((s, i) => ({
        label: s.label,
        color: PIXEL_COLORS[i % PIXEL_COLORS.length],
        points: s.points.flatMap((p) => {
            const y = profile.axis === "time" ? p.time_h : p.depth_m;
            return y === undefined ? [] : [{ x: p.value, y }];
        }),
    }));

/** Vertical-axis title of a binned graph, with the bin size the backend summed over ("depth (m), 1 m bins"). */
const binnedYLabel = (profile: QcBinnedDepthProfile, yLabel: string): string => {
    const isTime = profile.axis === "time";
    const size = isTime ? profile.bin_size_h : profile.bin_size_m;
    return size === undefined ? yLabel : `${yLabel}, ${size} ${isTime ? "h" : "m"} bins`;
};

/**
 * The four QC graphs of a sample with its image-selection metadata, without any frame: shared by the
 * pre-import review card and the Quality checks tab of an imported sample.
 */
export const QcSampleGraphs: React.FC<{
    sample: SampleQcGraphs;
    /** Shows the titles of the imaged volume, black and particle graphs in bold (sample Quality checks tab). */
    emphasizeProfileTitles?: boolean;
}> = ({ sample, emphasizeProfileTitles = false }) => {
    const { image_filtering: filtering, image_depth_profile: depthProfile } = sample;
    const chartMetrics = useQcChartMetrics();

    // Time series are profiled against time (hours) instead of depth, on all four graphs.
    const isTime = sample.vertical_axis === "time";
    const yLabel = isTime ? "time (h)" : "depth (m)";
    // The axis title stays short; the hour the time counts from is given once, above the graphs.
    const timeOrigin = isTime ? formatUtcDateTime(sample.time_origin_utc_date_time, { withPrefix: false }) : "";

    // Graph 1 shows every image, but splits them by `is_selected`: images kept by the
    // first/last + descent filters are blue, the discarded ones red (as in the mockup).
    // Both are plotted so the operator can see what the filtering removed.
    const pressurePoints = depthProfile.points.flatMap((p) => {
        const y = isTime ? p.time_h : p.depth_m;
        return y === null || y === undefined ? [] : [{ x: p.image_index, y, kept: p.is_selected }];
    });
    const pressureSeries: QcChartSeries[] = [
        {
            label: "images kept",
            color: ecotaxaColors.mainblue[500],
            points: pressurePoints.filter((p) => p.kept),
        },
        {
            label: "images removed by filters",
            color: ecotaxaColors.danger[500],
            points: pressurePoints.filter((p) => !p.kept),
        },
    ];

    const removedPct = Math.round(filtering.removed_images.percent);

    // Bottom-row profile charts. The "black" profile only exists for instruments with dark frames —
    // when absent, its chart is omitted entirely (no placeholder) and the two that remain simply
    // share the row, which is what `chartCols` below is derived from.
    const profileCharts = [
        {
            key: "imaged-volume",
            title: isTime ? "Imaged volume versus time" : "Vertical profile of imaged volume",
            series: toSeries(sample.imaged_volume_profile),
            xLabel: "imaged volume (L)",
            yLabel: binnedYLabel(sample.imaged_volume_profile, yLabel),
            xScale: sample.imaged_volume_profile.suggested_scale,
            showLegend: false,
        },
        ...(sample.black_profile ? [{
            key: "black",
            title: isTime
                ? "Black for 1, 2 and 3 pixels versus time"
                : "Vertical profile of black for 1, 2 and 3 pixels versus pressure",
            series: toSeries(sample.black_profile),
            xLabel: "count",
            yLabel: binnedYLabel(sample.black_profile, yLabel),
            xScale: sample.black_profile.suggested_scale,
            showLegend: true,
        }] : []),
        {
            key: "particle-lpm",
            title: isTime
                ? "Particle (LPM) for 1, 2 and 3 pixels versus time"
                : "Vertical profile of particle (LPM) for 1, 2 and 3 pixels versus pressure",
            series: toSeries(sample.particle_lpm_profile),
            xLabel: "count",
            yLabel: binnedYLabel(sample.particle_lpm_profile, yLabel),
            xScale: sample.particle_lpm_profile.suggested_scale,
            showLegend: true,
        },
    ];

    /*
     * ONE column width for EVERY graph of the card, chosen so the bottom row fills it: three binned
     * profiles → 4 columns each, two (no black profile) → 6 columns each. The pressure graph takes
     * the same width and the metadata block gets what is left, so whatever the instrument provides,
     * all the graphs come out identical and land on the same column edges.
     */
    const chartCols = profileCharts.length <= 2 ? 6 : 4;

    return (
        <>
            {timeOrigin && (
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
                    Time axis: hours since {timeOrigin} UTC
                </Typography>
            )}
            {/*
              * ONE grid for the whole card. Every graph is a cell of the same 12-column track, so
              * they are all exactly `chartCols` wide and cannot drift apart — which is what a second
              * container carrying its own spacing would eventually allow. The first row is
              * graph + metadata (a full 12 columns) and the binned graphs wrap onto the next row,
              * landing on the same column edges as the graph above them.
              */}
            <Grid container columnSpacing={{ xs: 4, md: GRID_SPACING_MD }} rowSpacing={{ xs: 4, md: GRID_SPACING_MD }}>
                <Grid size={{ xs: 12, md: chartCols }}>
                    <QcProfileChart
                        title={isTime ? "Time of each image" : "Vertical profile of the pressure of each image"}
                        series={pressureSeries}
                        xLabel="image index"
                        yLabel={yLabel}
                        height={CHART_HEIGHT}
                        // Says what the blue and red points are: images kept vs removed by the filters.
                        showLegend
                    />
                </Grid>
                {/*
                  * Pushed down by the height of the graph's title and legend slots so the metadata
                  * blocks start level with the plot area next to them rather than with its caption,
                  * and indented to widen the margin on the graph's right.
                  */}
                <Grid size={{ xs: 12, md: 12 - chartCols }} sx={{ pt: { md: `${chartMetrics.titleSlot + chartMetrics.legendSlot}px` }, ...AFTER_CHART_MARGIN_SX }}>
                    <Typography variant="subtitle2" fontWeight="bold" sx={{ mb: 2 }}>
                        UVP image selection (original full frame)
                    </Typography>
                    <Grid container spacing={2}>
                        <Grid size={{ xs: 6 }}>
                            <TextField fullWidth label="First image" value={filtering.first_image ?? "—"} size="small" slotProps={{ input: { readOnly: true } }} />
                        </Grid>
                        <Grid size={{ xs: 6 }}>
                            <TextField fullWidth label="Last image" value={filtering.last_image ?? "—"} size="small" slotProps={{ input: { readOnly: true } }} />
                        </Grid>
                    </Grid>
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                        <strong>firstimage</strong> / <strong>endimg</strong> from the sample header : values selected in
                        zooprocess or uvpapp by the operator to define the sample from the sequence.
                    </Typography>

                    <Typography variant="subtitle2" fontWeight="bold" sx={{ mt: 3, mb: 2 }}>
                        Descending filter results
                    </Typography>
                    <Grid container spacing={2}>
                        <Grid size={{ xs: 6 }}>
                            <TextField fullWidth label="Last used" value={filtering.last_image_used ?? "—"} size="small" slotProps={{ input: { readOnly: true } }} helperText="Last image used after descendent filter (depth profiles only)" />
                        </Grid>
                        <Grid size={{ xs: 6 }}>
                            <TextField fullWidth label="Removed images" value={`${filtering.removed_images.count} / ${removedPct}%`} size="small" slotProps={{ input: { readOnly: true } }} helperText="Between first and last image in number/percent" />
                        </Grid>
                    </Grid>
                </Grid>

                {profileCharts.map((c) => (
                    <Grid key={c.key} size={{ xs: 12, md: chartCols }}>
                        <QcProfileChart
                            title={c.title}
                            series={c.series}
                            xLabel={c.xLabel}
                            yLabel={c.yLabel}
                            xScale={c.xScale}
                            height={CHART_HEIGHT}
                            showLegend={c.showLegend}
                            emphasizeTitle={emphasizeProfileTitles}
                            // Binned profiles carry one value per depth bin, so they read as a
                            // continuous curve (requested by the backend team for these three).
                            variant="line"
                        />
                    </Grid>
                ))}
            </Grid>
        </>
    );
};

interface QcSampleCardProps {
    sample: SampleQcGraphs;
    onRemove: (sampleName: string) => void;
    removeDisabled?: boolean;
    /** The operator chose to import this sample as pending, graphs seen or not. */
    keptPending?: boolean;
    /** KEEP PENDING and its UNDO; without it the card has no such button. */
    onKeepPending?: (sampleName: string, keep: boolean) => void;
}

export const QcSampleCard: React.FC<QcSampleCardProps> = ({ sample, onRemove, removeDisabled, keptPending = false, onKeepPending }) => (
    <SectionCard sx={{ mb: 3 }}>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", columnGap: 2, mb: 2 }}>
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1.5 }}>
                <Typography variant="subtitle2" fontWeight="bold">Sample : {sample.sample_name}</Typography>
                {keptPending && <Chip label="Kept pending" color="warning" variant="outlined" size="small" />}
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", columnGap: 1 }}>
                {onKeepPending && (
                    <Button
                        onClick={() => onKeepPending(sample.sample_name, !keptPending)}
                        disabled={removeDisabled}
                        color="warning"
                        sx={{ fontWeight: "bold" }}
                        size="small"
                    >
                        {keptPending ? "UNDO KEEP PENDING" : "KEEP PENDING"}
                    </Button>
                )}
                <Button
                    onClick={() => onRemove(sample.sample_name)}
                    disabled={removeDisabled}
                    color="error"
                    sx={{ fontWeight: "bold" }}
                    size="small"
                >
                    REMOVE FROM IMPORT
                </Button>
            </Box>
        </Box>
        <QcSampleGraphs sample={sample} />
    </SectionCard>
);
