import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Box, Stack, Typography, useTheme } from "@mui/material";
import LocationOnIcon from "@mui/icons-material/LocationOn";

import { PolarMap, type MapPoint } from "@/shared/components/map";
import type { ProjectStatsMap } from "../../api/projectStats.api";
import StatWarning, { StatWarnings } from "./StatWarning";
import StatsSection from "./StatsSection";
import { pluralize } from "./statsFormat";

const positionOf = (latitude: number | null, longitude: number | null): { latitude: number; longitude: number } | null =>
    latitude !== null && longitude !== null ? { latitude, longitude } : null;

/**
 * Map of the project's samples: a pin on the position of each sample's metadata,
 * a cross on the position read from its CTD file; both orange when they are too
 * far apart, and the position used orange when it is on land. When the user may open
 * the samples (`canOpenSamples`), a click on an orange point goes straight to the
 * sample page, and the popup of the others links to it. Warns about samples without
 * CTD file, mismatching positions and positions on land.
 */
export default function ProjectSamplesMap({ map, projectId, canOpenSamples }: {
    map: ProjectStatsMap;
    projectId: number;
    canOpenSamples: boolean;
}) {
    const theme = useTheme();
    const navigate = useNavigate();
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
            const onLand = sample.on_land ? ["Position on land"] : [];
            const samplePath = `/projects/${projectId}/samples/${sample.sample_id}`;
            const links = canOpenSamples ? [{ label: "Open sample", to: samplePath }] : undefined;
            // A flagged (orange) point opens its sample page straight away, to fix it: without
            // popup, its warnings show on hover and in its accessible name instead.
            const openSample = (warnings: string[]) =>
                canOpenSamples && warnings.length > 0
                    ? { onClick: () => navigate(samplePath), hint: `${warnings.join(", ")}. Click to open the sample` }
                    : {};
            const sampleWarnings = [...(mismatch ? ["CTD position more than 5 km away"] : []), ...(ctdUsed ? [] : onLand)];
            const ctdWarnings = [...(mismatch ? ["Sample position more than 5 km away"] : []), ...(ctdUsed ? onLand : [])];
            const sampleFlagged = sampleWarnings.length > 0;
            const ctdFlagged = ctdWarnings.length > 0;
            if (position) {
                result.push({
                    ...openSample(sampleWarnings),
                    id: `sample-${sample.sample_id}`,
                    ...position,
                    label: sample.sample_name,
                    details: ["Sample position" + (sample.use_ctd_coordinates ? "" : " (used)"), ...sampleWarnings],
                    links,
                    color: sampleFlagged ? mismatchColor : sampleColor,
                    shape: "pin",
                });
            }
            if (ctd) {
                result.push({
                    ...openSample(ctdWarnings),
                    id: `ctd-${sample.sample_id}`,
                    ...ctd,
                    label: `${sample.sample_name} (CTD)`,
                    details: ["CTD position" + (sample.use_ctd_coordinates ? " (used)" : ""), ...ctdWarnings],
                    links,
                    color: ctdFlagged ? mismatchColor : ctdColor,
                    shape: "cross",
                });
            }
        }
        return result;
    }, [map.samples, sampleColor, ctdColor, mismatchColor, canOpenSamples, projectId, navigate]);

    return (
        <StatsSection
            title="Samples distribution"
            warnings={(map.nb_samples_without_ctd > 0 || map.nb_coordinates_mismatches > 0 || map.nb_samples_on_land > 0) && (
                <StatWarnings>
                    {map.nb_samples_without_ctd > 0 && (
                        <StatWarning
                            label={`Missing ${pluralize(map.nb_samples_without_ctd, "CTD file")}`}
                            to={`/projects/${projectId}/import`}
                            hint="Samples without an imported CTD file: import them from the IMPORT tab."
                        />
                    )}
                    {map.nb_coordinates_mismatches > 0 && (
                        <StatWarning
                            label={`Mismatch ${pluralize(map.nb_coordinates_mismatches, "sample")} GPS coordinates`}
                            to={`/projects/${projectId}/data`}
                            hint="The position of the sample metadata and the one read from its CTD file are more than 5 km apart."
                        />
                    )}
                    {map.nb_samples_on_land > 0 && (
                        <StatWarning
                            label={`${pluralize(map.nb_samples_on_land, "sample")} on land`}
                            to={`/projects/${projectId}/data`}
                            hint="The position used is on land, more than 2 km from the sea or a lake (Natural Earth 1:10m): check the coordinates of these samples."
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
                legend={<MapLegend sampleColor={sampleColor} ctdColor={ctdColor} mismatchColor={mismatchColor} clickable={canOpenSamples} />}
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

function MapLegend({ sampleColor, ctdColor, mismatchColor, clickable }: {
    sampleColor: string; ctdColor: string; mismatchColor: string; clickable: boolean;
}) {
    return (
        <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: 2.5, rowGap: 0.5, mt: 1 }} aria-label="Map legend">
            <LegendItem label="Sample GPS points">
                <LocationOnIcon sx={{ fontSize: 16, color: sampleColor }} aria-hidden="true" />
            </LegendItem>
            <LegendItem label="CTD GPS points">
                <Typography component="span" sx={{ color: ctdColor, fontWeight: 700, lineHeight: 1, fontSize: 14 }} aria-hidden="true">✕</Typography>
            </LegendItem>
            <LegendItem label={`Mismatching positions or on land${clickable ? " (click to open the sample)" : ""}`}>
                <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: mismatchColor }} />
            </LegendItem>
        </Stack>
    );
}
