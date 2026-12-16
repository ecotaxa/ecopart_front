import { useTheme } from "@mui/material/styles";
import PolarMap from "./PolarMap";
import type { LocationMapProps } from "./types";

/** Map of a few named locations (e.g. the positions of a sample). */
export default function LocationMap({ locations, height = 320 }: LocationMapProps) {
    const theme = useTheme();
    return (
        <PolarMap
            points={locations.map((location) => ({
                ...location,
                color: location.color ?? theme.palette.primary.main,
                shape: location.shape ?? "pin",
            }))}
            height={height}
            emptyMessage="No location available"
        />
    );
}
