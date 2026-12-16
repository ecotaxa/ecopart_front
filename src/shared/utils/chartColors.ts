import { dataColors } from "@/theme";

/** Ordered palette for chart series / categorical slices, defined in the theme (`dataColors.series`). */
export const chartColors = dataColors.series;

/** Colour for the series at `index`, wrapping around the palette. */
export function chartColorAt(index: number): string {
    return chartColors[index % chartColors.length];
}
