import { useMemo } from "react";
import { Box, useTheme } from "@mui/material";

import { useElementSize } from "@/shared/hooks/useElementSize";
import { chartColorAt } from "@/shared/utils/chartColors";
import type { ProjectStatsSamplingDates } from "../../api/projectStats.api";
import StatsSection from "./StatsSection";
import { samplingRuns, timeTicks } from "./samplingTimeline";
import { formatUtcDay, pluralize } from "./statsFormat";

/** Width used until the container is measured. */
const DEFAULT_WIDTH = 720;
const ROW_HEIGHT = 28;
const MARGIN = { top: 4, right: 24, bottom: 24, left: 56 };
/** Room left for each date label along the time axis. */
const TICK_LABEL_PX = 100;
/** A lone sample date drawn this wide, so that it stays visible and can be hovered. */
const MIN_RUN_PX = 2;
/** The width a block can be hovered over, however thin it is drawn. */
const HOVER_PX = 8;
/** A date with a single day of span is centred in one. */
const HALF_DAY_MS = 12 * 3_600_000;

const parseTimes = (dates: string[]) => dates.map(Date.parse).filter(Number.isFinite).sort((a, b) => a - b);

function periodOf(first: number, last: number): string {
    const [from, to] = [formatUtcDay(new Date(first).toISOString()), formatUtcDay(new Date(last).toISOString())];
    return from === to ? from : `${from} to ${to}`;
}

/**
 * When the project has data, from its first to its last sample: one row per sample type, a block
 * wherever samples were taken and a gap wherever none were, at the resolution of the chart width.
 * Hovering a block gives its dates and its number of samples.
 */
export default function ProjectSamplingTimeline({ dates }: { dates: ProjectStatsSamplingDates }) {
    const theme = useTheme();
    const [containerRef, size] = useElementSize<HTMLDivElement>();
    const width = size.width > 0 ? size.width : DEFAULT_WIDTH;

    const rows = useMemo(() => [
        { label: "Depth", times: parseTimes(dates.depth), color: chartColorAt(0) },
        { label: "Time", times: parseTimes(dates.time), color: chartColorAt(1) },
    ].filter((row) => row.times.length > 0), [dates]);

    if (rows.length === 0) return null;

    const first = Math.min(...rows.map((row) => row.times[0]));
    const last = Math.max(...rows.map((row) => row.times[row.times.length - 1]));
    // A single sampling date gets a day around it, so that its block sits in the middle.
    const [domainStart, domainEnd] = last > first ? [first, last] : [first - HALF_DAY_MS, last + HALF_DAY_MS];
    const plotLeft = MARGIN.left;
    const plotRight = width - MARGIN.right;
    const plotWidth = Math.max(1, plotRight - plotLeft);
    const height = MARGIN.top + rows.length * ROW_HEIGHT + MARGIN.bottom;
    const plotBottom = MARGIN.top + rows.length * ROW_HEIGHT;
    const xOf = (time: number) => plotLeft + ((time - domainStart) / (domainEnd - domainStart)) * plotWidth;
    const ticks = timeTicks(domainStart, domainEnd, Math.max(2, Math.floor(plotWidth / TICK_LABEL_PX)));
    const [firstDay, lastDay] = [formatUtcDay(new Date(first).toISOString()), formatUtcDay(new Date(last).toISOString())];

    return (
        <StatsSection
            title="Data over time"
            subtitle={firstDay === lastDay
                ? `Every sample was taken on ${firstDay}: the gaps are hours without data.`
                : `Sampling dates from the first sample (${firstDay}) to the last (${lastDay}): the gaps are periods without data.`}
        >
            <Box ref={containerRef}>
                <Box
                    component="svg"
                    viewBox={`0 0 ${width} ${height}`}
                    role="img"
                    aria-label="Sampling dates by sample type"
                    sx={{ width: "100%", height, display: "block", fontFamily: theme.typography.fontFamily }}
                >
                    {ticks.map((tick) => (
                        <line key={tick.time} x1={xOf(tick.time)} x2={xOf(tick.time)} y1={MARGIN.top} y2={plotBottom + 4} stroke={theme.palette.divider} />
                    ))}
                    {rows.map((row, index) => {
                        const top = MARGIN.top + index * ROW_HEIGHT;
                        const runs = samplingRuns(row.times, domainStart, domainEnd, plotWidth, MIN_RUN_PX);
                        return (
                            <g key={row.label} data-testid={`sampling-row-${row.label.toLowerCase()}`}>
                                <rect x={plotLeft} y={top + 3} width={plotWidth} height={ROW_HEIGHT - 6} fill={theme.palette.action.hover} />
                                <text x={plotLeft - 8} y={top + ROW_HEIGHT / 2 + 4} fontSize={12} textAnchor="end" fill={theme.palette.text.secondary}>
                                    {row.label}
                                </text>
                                {runs.map((run) => (
                                    <g key={run.first}>
                                        <title>{`${row.label}: ${pluralize(run.nb_samples, "sample")}, ${periodOf(run.first, run.last)}`}</title>
                                        <rect x={plotLeft + run.x + (run.width - HOVER_PX) / 2} y={top + 3} width={Math.max(run.width, HOVER_PX)} height={ROW_HEIGHT - 6} fill="transparent" />
                                        <rect x={plotLeft + run.x} y={top + 3} width={run.width} height={ROW_HEIGHT - 6} fill={row.color} />
                                    </g>
                                ))}
                            </g>
                        );
                    })}
                    {ticks.map((tick) => {
                        const x = xOf(tick.time);
                        // A label near the right edge ends on its tick instead of overflowing.
                        const anchor = x > plotRight - TICK_LABEL_PX / 2 ? "end" : x < plotLeft + TICK_LABEL_PX / 2 ? "start" : "middle";
                        return (
                            <text key={tick.time} x={x} y={plotBottom + 18} fontSize={12} textAnchor={anchor} fill={theme.palette.text.secondary}>
                                {tick.label}
                            </text>
                        );
                    })}
                </Box>
            </Box>
        </StatsSection>
    );
}
