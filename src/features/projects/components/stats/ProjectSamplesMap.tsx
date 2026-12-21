import { useMemo } from "react";
import { Box, Stack, Typography, useTheme } from "@mui/material";
import LocationOnIcon from "@mui/icons-material/LocationOn";

import { PolarMap, type MapPoint } from "@/shared/components/map";
import type { ProjectStatsMap, ProjectStatsMapSample } from "../../api/projectStats.api";
import StatWarning, { StatWarnings } from "./StatWarning";
import { qcWarningSamplesPath } from "../../utils/qcWarnings";
import StatsSection from "./StatsSection";
import { pluralize } from "./statsFormat";

const positionOf = (latitude: number | null, longitude: number | null): { latitude: number; longitude: number } | null =>
    latitude !== null && longitude !== null ? { latitude, longitude } : null;

/** Why the position used is suspicious, given the depth of the sea floor there. */
function seafloorDetails({ below_seafloor, max_depth_m, seafloor_depth_m }: ProjectStatsMapSample): string[] {
    if (!below_seafloor) return [];
    return seafloor_depth_m === 0 ? ["Position on land"] : [`Sample down to ${max_depth_m} m, sea floor at ${seafloor_depth_m} m`];
}

/**
 * Map of the project's samples: a pin on the position of each sample's metadata,
 * a cross on the position read from its CTD file; both orange when they are too
 * far apart, and the position used orange when the sample goes deeper than the sea
 * floor there (GEBCO), is on land, or has a latitude or longitude of 0. The popup of
 * both links to the sample page when the user may open it (`canOpenSamples`). Warns
 * about samples without CTD file, mismatching positions, samples deeper than the sea
 * floor and positions with a latitude or longitude of 0. The markers have no white
 * outline: on a dense track the outlines covered the colours.
 */
export default function ProjectSamplesMap({ map, projectId, canOpenSamples }: {
    map: ProjectStatsMap;
    projectId: number;
    canOpenSamples: boolean;
}) {
    const theme = useTheme();
    const sampleColor = theme.palette.primary.main;
    const ctdColor = theme.palette.text.primary;
    const mismatchColor = theme.palette.warning.main;

    const points = useMemo<MapPoint[]>(() => {
        const result: MapPoint[] = [];
        for (const sample of map.samples) {
            const mismatch = sample.coordinates_mismatch;
            const position = positionOf(sample.latitude, sample.longitude);
            const ctd = positionOf(sample.ctd_latitude, sample.ctd_longitude);
            // The backend falls back on the sample position when the CTD one is unknown.
            const ctdUsed = sample.use_ctd_coordinates && ctd !== null;
            const usedPositionDetails = [
                ...seafloorDetails(sample),
                ...(sample.zero_coordinate ? ["Latitude or longitude 0, probably wrong"] : []),
            ];
            const usedPositionSuspicious = usedPositionDetails.length > 0;
            const links = canOpenSamples
                ? [{ label: "Open sample", to: `/projects/${projectId}/samples/${sample.sample_id}` }]
                : undefined;
            if (position) {
                result.push({
                    id: `sample-${sample.sample_id}`,
                    ...position,
                    label: sample.sample_name,
                    details: [
                        "Sample position" + (sample.use_ctd_coordinates ? "" : " (used)"),
                        ...(mismatch ? ["CTD position more than 5 km away"] : []),
                        ...(ctdUsed ? [] : usedPositionDetails),
                    ],
                    links,
                    color: mismatch || (usedPositionSuspicious && !ctdUsed) ? mismatchColor : sampleColor,
                    shape: "pin",
                });
            }
            if (ctd) {
                result.push({
                    id: `ctd-${sample.sample_id}`,
                    ...ctd,
                    label: `${sample.sample_name} (CTD)`,
                    details: [
                        "CTD position" + (sample.use_ctd_coordinates ? " (used)" : ""),
                        ...(mismatch ? ["Sample position more than 5 km away"] : []),
                        ...(ctdUsed ? usedPositionDetails : []),
                    ],
                    links,
                    color: mismatch || (usedPositionSuspicious && ctdUsed) ? mismatchColor : ctdColor,
                    shape: "cross",
                });
            }
        }
        return result;
    }, [map.samples, sampleColor, ctdColor, mismatchColor, canOpenSamples, projectId]);

    return (
        <StatsSection
            title="Samples distribution"
            warnings={(map.nb_samples_without_ctd > 0 || map.nb_coordinates_mismatches > 0 || map.nb_samples_below_seafloor > 0 || map.nb_samples_with_zero_coordinate > 0) && (
                <StatWarnings>
                    {map.nb_samples_without_ctd > 0 && (
                        <StatWarning
                            label={`Missing ${pluralize(map.nb_samples_without_ctd, "CTD file")}`}
                            to={qcWarningSamplesPath(projectId, "samples_without_ctd")}
                            hint="Samples without an imported CTD file: import them from the IMPORT tab, or disable the CTD check in the METADATA tab for a project without CTD."
                        />
                    )}
                    {map.nb_coordinates_mismatches > 0 && (
                        <StatWarning
                            label={`Mismatch ${pluralize(map.nb_coordinates_mismatches, "sample")} GPS coordinates`}
                            to={qcWarningSamplesPath(projectId, "coordinates_mismatches")}
                            hint="The position of the sample metadata and the one read from its CTD file are more than 5 km apart."
                        />
                    )}
                    {map.nb_samples_below_seafloor > 0 && (
                        <StatWarning
                            label={`${pluralize(map.nb_samples_below_seafloor, "sample")} deeper than the sea floor`}
                            to={qcWarningSamplesPath(projectId, "samples_below_seafloor")}
                            hint="These samples go deeper than the sea floor within 2 km of the position used (GEBCO), by more than 10 m and 5 %, or are on land: check their coordinates."
                        />
                    )}
                    {map.nb_samples_with_zero_coordinate > 0 && (
                        <StatWarning
                            label={`${pluralize(map.nb_samples_with_zero_coordinate, "sample")} with latitude or longitude 0 (position probably wrong)`}
                            to={qcWarningSamplesPath(projectId, "samples_with_zero_coordinate")}
                            hint="The latitude or the longitude of the position used is 0, which is where a value never filled in ends up: check the coordinates of these samples."
                        />
                    )}
                </StatWarnings>
            )}
        >
            <PolarMap
                points={points}
                height={360}
                maxHeight={560}
                emptyMessage="No sample position to show"
                markerOutline={null}
                legend={<MapLegend sampleColor={sampleColor} ctdColor={ctdColor} mismatchColor={mismatchColor} />}
            />
        </StatsSection>
    );
}

function LegendItem({ children, label }: { children: React.ReactNode; label: string }) {
    return (
        <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            {children}
            <Typography variant="caption">{label}</Typography>
        </Stack>
    );
}

function MapLegend({ sampleColor, ctdColor, mismatchColor }: { sampleColor: string; ctdColor: string; mismatchColor: string }) {
    return (
        <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: 2.5, rowGap: 0.5, mt: 1 }} aria-label="Map legend">
            <LegendItem label="Sample GPS points">
                <LocationOnIcon sx={{ fontSize: 16, color: sampleColor }} aria-hidden="true" />
            </LegendItem>
            <LegendItem label="CTD GPS points">
                <Typography component="span" sx={{ color: ctdColor, fontWeight: 700, lineHeight: 1, fontSize: 14 }} aria-hidden="true">✕</Typography>
            </LegendItem>
            <LegendItem label="Mismatching positions, deeper than the sea floor or with a 0 coordinate">
                <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: mismatchColor }} />
            </LegendItem>
        </Stack>
    );
}
