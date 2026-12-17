import type { GeoProjection } from "d3-geo";

import { http } from "@/shared/api/http";
import type { MapProjection } from "./types";

// ============================================================================
// LAND TILES: THE OPENSTREETMAP COAST, ONCE ZOOMED IN
// ============================================================================
// The bundled Natural Earth 1:50m coast is kilometres off: zoomed in, samples
// taken a few hundred metres from the shore were drawn on land. Past a zoom, the
// maps draw the OpenStreetMap coast instead, served by the backend as square
// cells (GET /map/land, GET /map/land/:level, ecopart_back map-router.ts), a
// coarser level for a wider view. A server without the tiles answers 404: the
// maps then keep the 1:50m coast at every zoom.
// ============================================================================

export interface LandTileLevel {
    level: number;
    /** Side of a cell, in degrees. */
    cell_deg: number;
    /** How far the drawn coast may stray from the OpenStreetMap one, in metres. */
    tolerance_m: number;
    /** A ring edge along a line every `seam_step` units is where the tiles are cut: filled, never stroked. */
    seam_step: number;
}

export interface LandTilesManifest {
    /** Changes at each rebuild of the tiles, part of the cell URLs. */
    version: string;
    /** Ring coordinates go from 0 to `quantization` across a cell. */
    quantization: number;
    levels: LandTileLevel[];
    attribution: string;
}

/** Land covering the whole cell, or its rings as absolute quantized points (x0, y0, x1, y1, ...). */
export type LandCell = "full" | Uint16Array[];

/** Cells of one level, bounds included: x from -180° eastwards, y from -90° northwards. */
export interface CellRange {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
}

/** Zoom (px per km) from which the OpenStreetMap coast replaces the 1:50m one. */
export const LAND_DETAIL_MIN_PX_PER_KM = 0.5;
/** A level serves while its tolerance stays within this many pixels; past it, the next finer one. */
const MAX_TOLERANCE_PX = 2;
/** Cells one view may ask for: the backend serves up to 2048 per request. */
export const MAX_VIEW_CELLS = 2048;
/** Cells kept in memory (most are sea or whole land, a few bytes each). */
const MAX_CACHED_CELLS = 20000;

let manifestRequest: Promise<LandTilesManifest | null> | null = null;
const cells = new Map<string, LandCell | null>();
const cellRequests = new Map<string, Promise<void>>();
const pathCache = new WeakMap<GeoProjection, Map<string, CellPaths>>();

/** Forgets what was loaded (tests). */
export function resetLandTiles() {
    manifestRequest = null;
    cells.clear();
    cellRequests.clear();
}

/** The levels of the tiles, once per page; null when the server has none (or cannot say). */
export function loadLandTilesManifest(): Promise<LandTilesManifest | null> {
    manifestRequest ??= http<LandTilesManifest>("/map/land").catch(() => null);
    return manifestRequest;
}

/** The level to draw at a zoom, null below the zoom where the 1:50m coast is precise enough. */
export function levelFor(manifest: LandTilesManifest, pxPerKm: number): LandTileLevel | null {
    if (!(pxPerKm >= LAND_DETAIL_MIN_PX_PER_KM) || manifest.levels.length === 0) return null;
    const coarseFirst = [...manifest.levels].sort((a, b) => b.cell_deg - a.cell_deg);
    return coarseFirst.find((level) => (level.tolerance_m / 1000) * pxPerKm <= MAX_TOLERANCE_PX) ?? coarseFirst[coarseFirst.length - 1];
}

/** The levels a view falls back on, from `level` to the coarsest. */
export function coarserLevels(manifest: LandTilesManifest, level: LandTileLevel): LandTileLevel[] {
    return manifest.levels.filter((candidate) => candidate.cell_deg >= level.cell_deg).sort((a, b) => a.cell_deg - b.cell_deg);
}

const gridOf = (level: LandTileLevel) => ({ nx: Math.round(360 / level.cell_deg), ny: Math.round(180 / level.cell_deg) });

const cellKey = (manifest: LandTilesManifest, level: LandTileLevel, x: number, y: number) => `${manifest.version}/${level.level}/${x}/${y}`;

export const rangeSize = (range: CellRange) => (range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1);

function* cellsOf(range: CellRange) {
    for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) yield [x, y] as const;
}

/** The cell, once loaded: null for sea, undefined while unknown. */
export const landCell = (manifest: LandTilesManifest, level: LandTileLevel, x: number, y: number) =>
    cells.get(cellKey(manifest, level, x, y));

/** Every cell of the ranges is known (land or sea). */
export const rangesLoaded = (manifest: LandTilesManifest, level: LandTileLevel, ranges: CellRange[]) =>
    ranges.every((range) => [...cellsOf(range)].every(([x, y]) => cells.has(cellKey(manifest, level, x, y))));

/** Decodes [x0, y0, dx1, dy1, ...] into absolute points. */
export function decodeRing(encoded: number[]): Uint16Array {
    const ring = new Uint16Array(encoded.length);
    let [x, y] = [0, 0];
    for (let i = 0; i < encoded.length; i += 2) {
        x = i === 0 ? encoded[0] : x + encoded[i];
        y = i === 0 ? encoded[1] : y + encoded[i + 1];
        ring[i] = x;
        ring[i + 1] = y;
    }
    return ring;
}

/** Loads the cells of the ranges not known yet: one request per range, shared by the maps asking at the same time. */
export async function loadCells(manifest: LandTilesManifest, level: LandTileLevel, ranges: CellRange[]): Promise<void> {
    await Promise.all(ranges.map((range) => {
        const missing = [...cellsOf(range)].filter(([x, y]) => !cells.has(cellKey(manifest, level, x, y)));
        if (missing.length === 0) return Promise.resolve();
        // The rectangle around the missing cells: a pan along a row asks only for the new column.
        const asked: CellRange = {
            x0: Math.min(...missing.map(([x]) => x)), x1: Math.max(...missing.map(([x]) => x)),
            y0: Math.min(...missing.map(([, y]) => y)), y1: Math.max(...missing.map(([, y]) => y)),
        };
        const key = `${manifest.version}/${level.level}/${asked.x0}/${asked.x1}/${asked.y0}/${asked.y1}`;
        const known = cellRequests.get(key);
        if (known) return known;
        const query = new URLSearchParams({
            x_min: String(asked.x0), x_max: String(asked.x1), y_min: String(asked.y0), y_max: String(asked.y1), v: manifest.version,
        });
        const request = http<{ level: number; cells: [number, number, 1 | number[][]][] }>(`/map/land/${level.level}?${query}`)
            .then((body) => {
                if (cells.size > MAX_CACHED_CELLS) {
                    // The oldest cells go first (a Map keeps its insertion order).
                    let drop = cells.size - MAX_CACHED_CELLS / 2;
                    for (const old of cells.keys()) {
                        if (drop-- <= 0) break;
                        cells.delete(old);
                    }
                }
                for (const [x, y] of cellsOf(asked)) cells.set(cellKey(manifest, level, x, y), null);
                for (const [x, y, payload] of body.cells) {
                    cells.set(cellKey(manifest, level, x, y), payload === 1 ? "full" : payload.map(decodeRing));
                }
            })
            .finally(() => cellRequests.delete(key));
        cellRequests.set(key, request);
        return request;
    }));
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

export interface CellPaths {
    /** The land of the cell, nonzero fill. */
    fill: string;
    /** Its coast, without the edges where the tiles are cut. */
    coast: string;
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/**
 * SVG paths of a cell in the projection's coordinates. A parallel is a circle in the polar view:
 * the long edges along one are cut into steps, so that neighbouring cells meet without a gap.
 */
export function cellPaths(
    projection: GeoProjection, kind: MapProjection, manifest: LandTilesManifest, level: LandTileLevel, x: number, y: number, cell: LandCell,
): CellPaths {
    const key = cellKey(manifest, level, x, y);
    let cache = pathCache.get(projection);
    if (!cache) {
        cache = new Map();
        pathCache.set(projection, cache);
    }
    const known = cache.get(key);
    if (known) return known;

    const q = manifest.quantization;
    const [west, south] = [-180 + x * level.cell_deg, -90 + y * level.cell_deg];
    const unit = level.cell_deg / q;
    const step = kind === "polar" ? q / 16 : Infinity;
    const seam = level.seam_step;
    const at = (qx: number, qy: number) => projection([west + qx * unit, south + qy * unit]);

    const rings = cell === "full" ? [Uint16Array.from([0, 0, 0, q, q, q, q, 0])] : cell;
    let fill = "";
    let coast = "";
    for (const ring of rings) {
        const n = ring.length / 2;
        let ringPath = "";
        let penDown = false;
        for (let i = 0; i <= n; i++) {
            const [qx, qy] = [ring[2 * (i % n)], ring[2 * (i % n) + 1]];
            if (i > 0) {
                const [px, py] = [ring[2 * (i - 1)], ring[2 * (i - 1) + 1]];
                const isSeam = cell === "full" || (px === qx && px % seam === 0) || (py === qy && py % seam === 0);
                const pieces = py === qy ? Math.max(1, Math.ceil(Math.abs(qx - px) / step)) : 1;
                for (let piece = 1; piece <= pieces; piece++) {
                    const xy = at(px + ((qx - px) * piece) / pieces, qy);
                    if (!xy) continue;
                    const point = `${round(xy[0])},${round(xy[1])}`;
                    ringPath += `L${point}`;
                    if (isSeam) {
                        penDown = false;
                        continue;
                    }
                    if (!penDown) {
                        const start = at(px + ((qx - px) * (piece - 1)) / pieces, py);
                        if (start) coast += `M${round(start[0])},${round(start[1])}`;
                        penDown = true;
                    }
                    coast += `L${point}`;
                }
            } else {
                const xy = at(qx, qy);
                if (xy) ringPath += `M${round(xy[0])},${round(xy[1])}`;
            }
        }
        fill += `${ringPath}Z`;
    }
    const paths = { fill, coast };
    cache.set(key, paths);
    return paths;
}

/** The paths of every land cell of the ranges, joined. */
export function rangesPaths(
    projection: GeoProjection, kind: MapProjection, manifest: LandTilesManifest, level: LandTileLevel, ranges: CellRange[],
): CellPaths {
    let fill = "";
    let coast = "";
    for (const range of ranges) {
        for (const [x, y] of cellsOf(range)) {
            const cell = landCell(manifest, level, x, y);
            if (!cell) continue;
            const paths = cellPaths(projection, kind, manifest, level, x, y, cell);
            fill += paths.fill;
            coast += paths.coast;
        }
    }
    return { fill, coast };
}

/**
 * The outline of the ranges in the projection's coordinates, edges along parallels in steps of
 * 1° at most: where the tiles are drawn, the 1:50m land is cut away.
 */
export function rangesOutline(projection: GeoProjection, level: LandTileLevel, ranges: CellRange[]): string {
    let outline = "";
    for (const range of ranges) {
        const [west, east] = [-180 + range.x0 * level.cell_deg, -180 + (range.x1 + 1) * level.cell_deg];
        const [south, north] = [-90 + range.y0 * level.cell_deg, -90 + (range.y1 + 1) * level.cell_deg];
        const steps = Math.max(1, Math.ceil(east - west));
        const points: [number, number][] = [];
        for (let i = 0; i <= steps; i++) points.push([west + ((east - west) * i) / steps, south]);
        for (let i = steps; i >= 0; i--) points.push([west + ((east - west) * i) / steps, north]);
        const projected = points.map((point) => projection(point)).filter((xy): xy is [number, number] => xy !== null);
        if (projected.length < 3) continue;
        outline += `M${projected.map(([px, py]) => `${round(px)},${round(py)}`).join("L")}Z`;
    }
    return outline;
}

/**
 * The cells around the view: the map with half its size more on each side, from a grid of
 * screen points taken back to longitudes and latitudes. Two ranges when it crosses the
 * antimeridian. `toGeo` takes a screen position (px) to [longitude, latitude], or null off the Earth;
 * `poleOnScreen` tells whether a pole lies within the margin.
 */
export function viewRanges(
    level: LandTileLevel,
    width: number,
    height: number,
    toGeo: (x: number, y: number) => [number, number] | null,
    poleOnScreen: (pole: 1 | -1, margin: number) => boolean,
): CellRange[] {
    const margin = 0.5;
    const samples = 12;
    const longitudes: number[] = [];
    let [south, north] = [Infinity, -Infinity];
    for (let i = 0; i <= samples; i++) {
        for (let j = 0; j <= samples; j++) {
            const geo = toGeo(width * (-margin + ((1 + 2 * margin) * i) / samples), height * (-margin + ((1 + 2 * margin) * j) / samples));
            if (!geo || !Number.isFinite(geo[0]) || !Number.isFinite(geo[1])) continue;
            longitudes.push(geo[0]);
            [south, north] = [Math.min(south, geo[1]), Math.max(north, geo[1])];
        }
    }
    if (longitudes.length === 0) return [];
    // Longitudes unwrapped around the first one, so that a view across the antimeridian stays one span.
    const reference = longitudes[0];
    const unwrapped = longitudes.map((longitude) => longitude + 360 * Math.round((reference - longitude) / 360));
    let [west, east] = [Math.min(...unwrapped), Math.max(...unwrapped)];
    const northPole = poleOnScreen(1, margin);
    const southPole = poleOnScreen(-1, margin);
    if (northPole) north = 90;
    if (southPole) south = -90;
    if (northPole || southPole || east - west >= 360) [west, east] = [-180, 180 - 1e-9];

    const { nx, ny } = gridOf(level);
    const column = (longitude: number) => Math.floor((longitude + 180) / level.cell_deg);
    const [y0, y1] = [
        Math.max(0, Math.floor((Math.max(-90, south) + 90) / level.cell_deg)),
        Math.min(ny - 1, Math.floor((Math.min(90, north) + 90) / level.cell_deg)),
    ];
    let [x0, x1] = [column(west), column(east)];
    // Back into the grid by whole turns, then cut where the span leaves it.
    const shift = Math.floor(x0 / nx) * nx;
    [x0, x1] = [x0 - shift, x1 - shift];
    if (x1 - x0 + 1 >= nx) return [{ x0: 0, x1: nx - 1, y0, y1 }];
    if (x1 < nx) return [{ x0, x1, y0, y1 }];
    return [{ x0, x1: nx - 1, y0, y1 }, { x0: 0, x1: x1 - nx, y0, y1 }];
}
