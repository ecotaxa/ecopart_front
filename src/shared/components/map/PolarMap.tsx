import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { geoAzimuthalEquidistant, geoGraticule, geoMercator, geoPath, type GeoProjection } from "d3-geo";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import type { FeatureCollection } from "geojson";
import {
    Box, Fade, IconButton, Link, Paper, ToggleButton, ToggleButtonGroup, Tooltip, Typography, useTheme,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import RemoveIcon from "@mui/icons-material/Remove";
import CenterFocusStrongIcon from "@mui/icons-material/CenterFocusStrong";
import CloseIcon from "@mui/icons-material/Close";

import { ecotaxaColors } from "@/theme";
import { useElementSize } from "@/shared/hooks/useElementSize";
import PopupLinks from "../PopupLinks";
import type { GeoBox, Hemisphere, MapPoint, MapProjection, MarkerShape, MarkerStyle, PolarMapProps } from "./types";
import {
    LAND_DETAIL_MIN_PX_PER_KM, MAX_VIEW_CELLS, coarserLevels, levelFor, loadCells, loadLandTilesManifest, rangeSize,
    rangesOutline, rangesPaths, viewRanges, type CellRange, type LandTileLevel, type LandTilesManifest,
} from "./landTiles";

const MIN_ZOOM = 0.6;
/**
 * The closest zoom: 200 px per km on the projection's true scale (the equator in Mercator), so the
 * scale bar reaches 500 m and samples taken a few hundred metres apart can be told apart.
 */
const MAX_PX_PER_KM = 200;
const EARTH_RADIUS_KM = 6371;
const ZOOM_STEP = 1.6;
/** Arc (degrees) shown around a single point, or a tight group of points, when framing them. */
const MIN_FIT_SPAN_DEG = 20;
const FIT_PADDING = 40;
const MARKER_SIZE = 12;
/**
 * Above this many points the markers are painted on a canvas instead of being SVG
 * elements: the Explore map shows every sample of the application (tens of thousands),
 * and as many SVG markers froze the page for over a minute.
 */
const CANVAS_MARKER_THRESHOLD = 500;
/** How far (px) past a painted marker's edge a click still opens it, and the least reach of a small one. */
const PAINTED_MARKER_MARGIN = 3;
const PAINTED_MARKER_MIN_REACH = 6;
/** `fine` markers: size (px) on the Mercator world view (zoom 0.5) and close up, growing with the log of the zoom between. */
const FINE_MARKER_MIN = 3.6;
const FINE_MARKER_MAX = 9;
const FINE_MARKER_GROWTH = 1.7;
/** `fine` markers stay circles below this zoom: at 4 px, a triangle, a diamond and a circle look the same. */
const FINE_SHAPES_FROM_ZOOM = 3;
/** Width (px) of the halo around a `fine` marker, and of the ring of a ringed one (its halo then goes around the ring). */
const FINE_HALO = 0.8;
const FINE_RING = 0.9;
/** A ringed `fine` marker is drawn a little larger, so that its ring does not hide its colour. */
const FINE_RINGED_EXTRA = 0.8;
/**
 * `fine` markers are painted in this many slices of their mixed order. Batching every marker of
 * one colour together would put the last colour painted on top of all the others.
 */
const FINE_SLICES = 6;
/** The disc goes 20° past the equator: beyond, the far hemisphere gets too distorted to read. */
const CLIP_ANGLE = 110;
const FAR_LATITUDE_LIMIT = CLIP_ANGLE - 90;
/** Mercator stops where the world becomes a square (the poles are at infinity). */
const MERCATOR_LATITUDE_LIMIT = 85.05;
/** Height / width of a map given a `maxHeight`: a wide map gets taller, so it shows more latitudes. */
const GROWING_HEIGHT_RATIO = 0.5;
/** The OpenStreetMap coast is asked for once the view has stayed still this long (ms). */
const LAND_DETAIL_DELAY_MS = 150;

/** The OpenStreetMap coast drawn over part of the world (see landTiles.ts). */
interface LandDetail {
    level: LandTileLevel;
    rangesKey: string;
    projection: GeoProjection;
    fill: string;
    coast: string;
    /** Where the tiles are drawn: the 1:50m land is cut away there. */
    outline: string;
}

interface View {
    k: number;
    x: number;
    y: number;
}

const HOME_VIEW: View = { k: 1, x: 0, y: 0 };

const maxZoom = (projection: GeoProjection) => MAX_PX_PER_KM * EARTH_RADIUS_KM / projection.scale();

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const isValidPoint = ({ latitude, longitude }: MapPoint) =>
    Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;

/** The point can be drawn on the map (on the disc of the given pole, in the polar view). */
const isOnMap = (point: MapPoint, kind: MapProjection, hemisphere: Hemisphere) => {
    if (kind === "mercator") return Math.abs(point.latitude) <= MERCATOR_LATITUDE_LIMIT;
    return hemisphere === "north" ? point.latitude >= -FAR_LATITUDE_LIMIT : point.latitude <= FAR_LATITUDE_LIMIT;
};

/** The pole most of the points are closest to. */
const preferredHemisphere = (points: MapPoint[]): Hemisphere =>
    points.filter((point) => point.latitude < 0).length > points.length / 2 ? "south" : "north";

/**
 * Azimuthal equidistant projection centred on a pole: true polar view, distances to
 * the pole are preserved and the parallels are evenly spaced circles. At zoom 1 the
 * edge of the disc sits on a circle of `radius` px around the origin.
 */
const polarProjection = (hemisphere: Hemisphere, radius: number): GeoProjection =>
    geoAzimuthalEquidistant()
        .rotate([0, hemisphere === "north" ? -90 : 90])
        .clipAngle(CLIP_ANGLE)
        .scale(radius / (CLIP_ANGLE * Math.PI / 180))
        .translate([0, 0])
        .precision(0.3);

/** Mercator (flat world map): at zoom 1 the world spans the map width, centred on the equator. */
const mercatorProjection = (width: number): GeoProjection =>
    geoMercator()
        .scale(Math.max(width, 1) / (2 * Math.PI))
        .translate([0, 0])
        .precision(0.3);

const buildProjection = (kind: MapProjection, hemisphere: Hemisphere, width: number, height: number) =>
    kind === "mercator"
        ? mercatorProjection(width)
        : polarProjection(hemisphere, Math.max(Math.min(width, height) / 2 - 8, 1));

/**
 * The smallest zoom: polar, a bit below the whole disc; Mercator, the zoom at which the
 * whole world (pole to pole) fits the map height, so a wide map can show every latitude.
 */
const minZoom = (kind: MapProjection, width: number, height: number) =>
    kind === "mercator" ? Math.min(1, height / Math.max(width, 1)) : MIN_ZOOM;

/**
 * The view kept on the map. Mercator: the top and bottom edges of the world never come
 * inside the map (centred when it is shorter); it wraps horizontally. Polar: the pole
 * never goes further from the map centre than the edge of the disc.
 */
function clampView(view: View, kind: MapProjection, projection: GeoProjection, height: number): View {
    if (kind === "mercator") {
        // y of the poles (±85.05°) at zoom 1: the Mercator world is a square.
        const halfWorld = view.k * Math.PI * projection.scale();
        const reach = Math.max(halfWorld - height / 2, 0);
        return { ...view, y: clamp(view.y, -reach, reach) };
    }
    const reach = view.k * projection.scale() * CLIP_ANGLE * Math.PI / 180;
    return { ...view, x: clamp(view.x, -reach, reach), y: clamp(view.y, -reach, reach) };
}

/**
 * West and east (unwrapped, east may pass 180) of the narrowest longitude range holding
 * every longitude: the points around the antimeridian are framed together, not across the world.
 */
function longitudeRange(longitudes: number[]): [number, number] {
    const sorted = Float64Array.from(longitudes).sort();
    let [gap, west] = [sorted[0] + 360 - sorted[sorted.length - 1], sorted[0]];
    for (let index = 1; index < sorted.length; index++) {
        if (sorted[index] - sorted[index - 1] > gap) [gap, west] = [sorted[index] - sorted[index - 1], sorted[index]];
    }
    return [west, west + 360 - gap];
}

/** The zoom and offset framing the points of the map (the whole map without any). */
function fitView(
    projection: GeoProjection, kind: MapProjection, hemisphere: Hemisphere, points: MapPoint[], width: number, height: number,
): View {
    const shown = points.filter((point) => isOnMap(point, kind, hemisphere));
    // A loop, not Math.min(...xs): spreading ~100k points overflows the call stack.
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const point of shown) {
        const xy = projection([point.longitude, point.latitude]);
        if (!xy) continue;
        [minX, maxX, minY, maxY] = [Math.min(minX, xy[0]), Math.max(maxX, xy[0]), Math.min(minY, xy[1]), Math.max(maxY, xy[1])];
    }
    if (minX === Infinity) return clampView(HOME_VIEW, kind, projection, height);

    if (kind === "mercator") {
        // x is proportional to the longitude: the range is taken across the antimeridian when narrower.
        const [west, east] = longitudeRange(shown.map((point) => point.longitude));
        const radian = projection.scale() * Math.PI / 180;
        [minX, maxX] = [west * radian, east * radian];
    }

    const minSpan = (MIN_FIT_SPAN_DEG * Math.PI / 180) * projection.scale();
    const kx = (width - 2 * FIT_PADDING) / Math.max(maxX - minX, minSpan);
    const ky = (height - 2 * FIT_PADDING) / Math.max(maxY - minY, minSpan);
    // Mercator wraps around: only the latitudes may need to zoom out below the full width.
    const k = kind === "mercator"
        ? clamp(Math.min(Math.max(kx, 1), ky), minZoom(kind, width, height), maxZoom(projection))
        : clamp(Math.min(kx, ky), 1, maxZoom(projection));
    return clampView({ k, x: -k * (minX + maxX) / 2, y: -k * (minY + maxY) / 2 }, kind, projection, height);
}

/** The MUI `LocationOn` icon (24×24 box, tip at 12,22), so the map pin matches the icon used next to it. */
const PIN_PATH = "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7m0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5";
const PIN_SIZE = 30;
const PIN_SCALE = PIN_SIZE / 24;
const PIN_TRANSFORM = `translate(${-12 * PIN_SCALE},${-22 * PIN_SCALE}) scale(${PIN_SCALE})`;

const SCALE_BAR_MAX_PX = 100;

/** The longest round distance (1, 2 or 5 × 10ⁿ km) drawn in at most `SCALE_BAR_MAX_PX`. */
function scaleBar(pxPerKm: number) {
    if (!(pxPerKm > 0) || !Number.isFinite(pxPerKm)) return null;
    const maxKm = SCALE_BAR_MAX_PX / pxPerKm;
    const magnitude = 10 ** Math.floor(Math.log10(maxKm));
    const km = [5, 2, 1].map((step) => step * magnitude).find((value) => value <= maxKm) ?? magnitude;
    const label = km < 1
        ? `${Math.round(km * 1000).toLocaleString("en-US")} m`
        : `${km.toLocaleString("en-US", { maximumFractionDigits: 3 })} km`;
    return { km, px: km * pxPerKm, label };
}

const markerPath = (shape: MarkerShape, size: number) => {
    const h = size / 2;
    if (shape === "pin") return PIN_PATH;
    if (shape === "triangle") return `M0,${-h}L${h},${h * 0.8}L${-h},${h * 0.8}Z`;
    if (shape === "square") return `M${-h * 0.85},${-h * 0.85}h${h * 1.7}v${h * 1.7}h${-h * 1.7}Z`;
    if (shape === "diamond") {
        const r = h * 1.2;
        return `M0,${-r}L${r},0L0,${r}L${-r},0Z`;
    }
    // An X centred on the position, drawn as a thin outline.
    if (shape === "cross") {
        const t = h * 0.28;
        return `M${-h},${-h + t}L${-h + t},${-h}L0,${-t}L${h - t},${-h}L${h},${-h + t}L${t},0L${h},${h - t}L${h - t},${h}L0,${t}L${-h + t},${h}L${-h},${h - t}L${-t},0Z`;
    }
    return `M${h},0A${h},${h} 0 1,1 ${-h},0A${h},${h} 0 1,1 ${h},0Z`;
};

/** Size (px) of the markers at a zoom (pins keep `PIN_SIZE`). */
const markerSize = (style: MarkerStyle, k: number) => (style === "fine"
    ? clamp(FINE_MARKER_MIN + FINE_MARKER_GROWTH * Math.log2(k / 0.5), FINE_MARKER_MIN, FINE_MARKER_MAX)
    : MARKER_SIZE);

/** The shape drawn for a point at a zoom: `fine` markers stay circles until shapes can be told apart. */
const shapeAt = (point: MapPoint, style: MarkerStyle, k: number): MarkerShape => {
    const shape = point.shape ?? "circle";
    return style === "fine" && shape !== "pin" && k < FINE_SHAPES_FROM_ZOOM ? "circle" : shape;
};

/** FNV-1a hash of a point id: a rank that looks random but never changes. */
function hashId(id: string) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < id.length; index++) {
        hash ^= id.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

/** The points shuffled, the same way at every render: a marker never jumps above or below another on a new frame. */
const mixedOrder = (points: MapPoint[]) => points
    .map((point) => ({ point, rank: hashId(point.id) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ point }) => point);

/** A marker placed on the screen, on one copy of the world. */
interface ScreenMarker {
    key: string;
    point: MapPoint;
    xy: [number, number];
    /** As drawn at the current zoom. */
    shape: MarkerShape;
    size: number;
}

/** Adds to `path` the outline of a marker placed at `x, y` (its tip, for a pin). */
function traceMarker(path: Path2D, shape: MarkerShape, x: number, y: number, size: number) {
    const h = size / 2;
    if (shape === "circle") {
        path.moveTo(x + h, y);
        path.arc(x, y, h, 0, 2 * Math.PI);
    } else if (shape === "triangle") {
        path.moveTo(x, y - h);
        path.lineTo(x + h, y + h * 0.8);
        path.lineTo(x - h, y + h * 0.8);
        path.closePath();
    } else if (shape === "square") {
        path.rect(x - h * 0.85, y - h * 0.85, h * 1.7, h * 1.7);
    } else if (shape === "diamond") {
        const r = h * 1.2;
        path.moveTo(x, y - r);
        path.lineTo(x + r, y);
        path.lineTo(x, y + r);
        path.lineTo(x - r, y);
        path.closePath();
    } else {
        const matrix = shape === "pin"
            ? new DOMMatrix().translateSelf(x - 12 * PIN_SCALE, y - 22 * PIN_SCALE).scaleSelf(PIN_SCALE)
            : new DOMMatrix().translateSelf(x, y);
        path.addPath(new Path2D(markerPath(shape, size)), matrix);
    }
}

/** Markers that look alike (shape, fill, ring), traced in one path so that one call paints them all. */
interface MarkerBatch {
    point: MapPoint;
    path: Path2D;
}

function addToBatch(batches: Map<string, MarkerBatch>, { point, xy, shape, size }: ScreenMarker) {
    const look = `${shape}|${point.color}|${point.ring ?? ""}`;
    let batch = batches.get(look);
    if (!batch) {
        batch = { point, path: new Path2D() };
        batches.set(look, batch);
    }
    traceMarker(batch.path, shape, xy[0], xy[1], size);
}

/**
 * Paints the markers in one batch per look (shape, fill, outline), so a few fill and
 * stroke calls draw any number of them. The ringed ones (the user's data) go on top.
 */
function paintMarkers(context: CanvasRenderingContext2D, markers: ScreenMarker[], outline: string | null) {
    const batches = new Map<string, MarkerBatch>();
    for (const marker of markers) addToBatch(batches, marker);
    const ordered = [...batches.values()].sort((a, b) => Number(a.point.ring !== undefined) - Number(b.point.ring !== undefined));
    for (const { point, path } of ordered) {
        context.fillStyle = point.color;
        context.fill(path);
        const stroke = point.ring ?? outline;
        if (!stroke) continue;
        context.strokeStyle = stroke;
        context.lineWidth = point.ring ? 2.5 : 1.2;
        context.stroke(path);
    }
}

/**
 * Paints `fine` markers in their mixed order, slice by slice: the halos of a slice, then its fills,
 * so that a halo keeps apart the markers it touches and the colours interleave. The ringed ones
 * (the user's data) go on top: halo, ring, then fill.
 */
function paintFineMarkers(context: CanvasRenderingContext2D, markers: ScreenMarker[], halo: string | null) {
    const ringed = new Map<string, MarkerBatch>();
    const slice = Math.max(1, Math.ceil(markers.length / FINE_SLICES));
    context.lineJoin = "round";
    for (let start = 0; start < markers.length; start += slice) {
        const batches = new Map<string, MarkerBatch>();
        for (let index = start; index < Math.min(start + slice, markers.length); index++) {
            addToBatch(markers[index].point.ring ? ringed : batches, markers[index]);
        }
        for (const { point, path } of batches.values()) {
            if (halo) {
                context.strokeStyle = halo;
                context.lineWidth = 2 * FINE_HALO;
                context.stroke(path);
            }
            context.fillStyle = point.color;
            context.fill(path);
        }
    }
    for (const { point, path } of ringed.values()) {
        if (halo) {
            context.strokeStyle = halo;
            context.lineWidth = 2 * (FINE_RING + FINE_HALO);
            context.stroke(path);
        }
        if (point.ring) {
            context.strokeStyle = point.ring;
            context.lineWidth = 2 * FINE_RING;
            context.stroke(path);
        }
        context.fillStyle = point.color;
        context.fill(path);
    }
}

/** The painted marker under a position of the map (the closest within reach), if any. */
function paintedMarkerAt(markers: ScreenMarker[], x: number, y: number): ScreenMarker | null {
    let closest: ScreenMarker | null = null;
    let closestDistance = Infinity;
    for (const marker of markers) {
        const isPin = marker.shape === "pin";
        // A pin stands above its point: its head is what gets clicked.
        const distance = Math.hypot(x - marker.xy[0], y - (isPin ? marker.xy[1] - PIN_SIZE * 0.6 : marker.xy[1]));
        const reach = isPin ? PIN_SIZE / 2 : Math.max(marker.size / 2 + PAINTED_MARKER_MARGIN, PAINTED_MARKER_MIN_REACH);
        if (distance <= reach && distance < closestDistance) {
            closest = marker;
            closestDistance = distance;
        }
    }
    return closest;
}

/** A rectangle far around the world in the projection's coordinates, for a clip path cut by holes. */
const farRect = (projection: GeoProjection) => {
    const far = 10 * Math.PI * projection.scale();
    return `M${-far},${-far}H${far}V${far}H${-far}Z`;
};

const formatLatitude = (latitude: number) => `${Math.abs(latitude)}°${latitude > 0 ? "N" : latitude < 0 ? "S" : ""}`;

/** Natural Earth land (1:50m), bundled: no tile server is involved. */
function useLand() {
    const [land, setLand] = useState<FeatureCollection | null>(null);
    useEffect(() => {
        let cancelled = false;
        import("world-atlas/land-50m.json").then((module) => {
            const topology = (module.default ?? module) as unknown as Topology;
            const collection = feature(topology, topology.objects.land) as FeatureCollection;
            if (!cancelled) setLand(collection);
        }).catch((error) => console.warn("[PolarMap] Land outlines failed to load", error));
        return () => { cancelled = true; };
    }, []);
    return land;
}

type Gesture =
    | { kind: "pan"; startX: number; startY: number; view: View; moved: boolean }
    /** `lastLongitude` is unwrapped (may leave [-180, 180]) so the box follows the pointer across the antimeridian. */
    | { kind: "draw"; start: [number, number]; lastLongitude: number };

/** `longitude` shifted by whole turns to lie within 180° of `reference`. */
const unwrapLongitude = (longitude: number, reference: number) =>
    longitude + 360 * Math.round((reference - longitude) / 360);

const normalizeLongitude = (longitude: number) => ((((longitude + 180) % 360) + 360) % 360) - 180;

/** The box between two corners, `end` given with an unwrapped longitude. */
function boxBetween([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]): GeoBox {
    const north = Math.max(lat1, lat2);
    const south = Math.min(lat1, lat2);
    const [west, east] = [Math.min(lon1, lon2), Math.max(lon1, lon2)];
    if (east - west >= 360) return { north, south, west: -180, east: 180 };
    // Kept as drawn when inside [-180, 180]; otherwise it crosses the antimeridian (west > east).
    if (west >= -180 && east <= 180) return { north, south, west, east };
    return { north, south, west: normalizeLongitude(west), east: normalizeLongitude(east) };
}

/**
 * World map with two views: a flat Mercator map, or the Earth seen from above the
 * North or the South pole (azimuthal equidistant projection). Drawn as vectors
 * (Natural Earth coastlines, graticule).
 * Drag to pan, Ctrl/⌘ + wheel or the buttons to zoom, click a marker for its details.
 * In drawing mode, a drag draws a latitude/longitude box instead of panning.
 */
export default function PolarMap({
    points, height: minHeight = 320, maxHeight, bounds = null, drawing = false, onBoundsDrawn,
    emptyMessage = "Nothing to show", legend, defaultProjection = "mercator", markerOutline, markerStyle = "solid", basemap = "classic", fitKey,
}: PolarMapProps) {
    const theme = useTheme();
    const land = useLand();
    const [containerRef, { width }] = useElementSize<HTMLDivElement>();
    const height = maxHeight ? clamp(Math.round(width * GROWING_HEIGHT_RATIO), minHeight, maxHeight) : minHeight;
    const svgRef = useRef<SVGSVGElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const worldId = `map-world-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

    const validPoints = useMemo(() => points.filter(isValidPoint), [points]);
    const pointsKey = useMemo(
        () => validPoints.map((point) => `${point.id}:${point.latitude}:${point.longitude}`).join("|"),
        [validPoints],
    );
    const painted = validPoints.length > CANVAS_MARKER_THRESHOLD;

    const [kind, setKind] = useState<MapProjection>(defaultProjection);
    const [hemisphere, setHemisphere] = useState<Hemisphere>(() => preferredHemisphere(validPoints));
    const [view, setView] = useState<View>(HOME_VIEW);
    /** `<point id>#<copy>`: a point drawn on several copies of the world opens on the clicked one. */
    const [openPointId, setOpenPointId] = useState<string | null>(null);
    const [draftBox, setDraftBox] = useState<GeoBox | null>(null);
    const [showZoomHint, setShowZoomHint] = useState(false);
    const gesture = useRef<Gesture | null>(null);
    const [landManifest, setLandManifest] = useState<LandTilesManifest | null>(null);
    const [landDetail, setLandDetail] = useState<LandDetail | null>(null);
    const landDetailRef = useRef<LandDetail | null>(null);
    const landRequest = useRef(0);

    const projection = useMemo(() => buildProjection(kind, hemisphere, width, height), [kind, hemisphere, width, height]);

    // New points re-frame the map, turned to the pole they are around; with a `fitKey`, new
    // points keep the view until the key changes (or while the map had no point). A new size
    // keeps the place and the zoom on view: a scrollbar showing up while a selection loads
    // used to frame the points still on screen (the whole world) and use up the key, so the
    // selection then arrived on the world view.
    // Adjusted during render, not in an effect, so a stale frame is never painted.
    const sizeKey = `${width}x${height}`;
    const [framed, setFramed] = useState<
        { points: string; size: string; width: number; height: number; fit: PolarMapProps["fitKey"] } | null
    >(null);
    if (width > 0 && (framed?.points !== pointsKey || framed.size !== sizeKey)) {
        const newPoints = framed?.points !== pointsKey;
        const refit = !framed || (newPoints && (fitKey === undefined || framed.fit !== fitKey || framed.points === ""));
        setFramed({ points: pointsKey, size: sizeKey, width, height, fit: framed && !newPoints ? framed.fit : fitKey });
        if (refit) {
            const nextHemisphere = framed?.points === pointsKey ? hemisphere : preferredHemisphere(validPoints);
            setHemisphere(nextHemisphere);
            setView(fitView(buildProjection(kind, nextHemisphere, width, height), kind, nextHemisphere, validPoints, width, height));
        } else if (framed.size !== sizeKey) {
            // The projection scale follows the size: the offsets follow it so the same place stays in the centre.
            const ratio = projection.scale() / buildProjection(kind, hemisphere, framed.width, framed.height).scale();
            setView(clampView(
                { k: clamp(view.k, minZoom(kind, width, height), maxZoom(projection)), x: view.x * ratio, y: view.y * ratio },
                kind, projection, height,
            ));
        }
    }

    // 5 decimals, not d3's 3: the paths are scaled up to ~10 000× when zoomed in all the way.
    const path = useMemo(() => geoPath(projection).digits(5), [projection]);
    const spherePath = useMemo(() => path({ type: "Sphere" }) ?? "", [path]);
    const graticulePath = useMemo(() => path(geoGraticule().step([30, 15])()) ?? "", [path]);
    const landPath = useMemo(() => (land ? path(land) ?? "" : ""), [path, land]);

    const shownBox = draftBox ?? bounds;
    const boxPath = useMemo(() => {
        if (!shownBox) return "";
        const outline = geoGraticule()
            // Across the antimeridian, the east edge is taken one turn further.
            .extentMajor([
                [shownBox.west, shownBox.south],
                [shownBox.east + (shownBox.west > shownBox.east ? 360 : 0), shownBox.north],
            ])
            .outline();
        return path(outline) ?? "";
    }, [path, shownBox]);

    const centerX = width / 2;
    const centerY = height / 2;
    const toScreen = (xy: [number, number] | null): [number, number] | null =>
        xy ? [centerX + view.x + view.k * xy[0], centerY + view.y + view.k * xy[1]] : null;

    // Mercator repeats the world side by side, so a horizontal drag never runs out
    // of map: `copies` are the offsets (in world widths) of the copies in view.
    const worldWidth = 2 * Math.PI * projection.scale();
    const wrapX = (x: number) => ((((x + worldWidth / 2) % worldWidth) + worldWidth) % worldWidth) - worldWidth / 2;
    const copies = useMemo(() => {
        if (kind !== "mercator") return [0];
        const first = Math.floor(((-centerX - view.x) / view.k + worldWidth / 2) / worldWidth);
        const last = Math.floor(((width - centerX - view.x) / view.k + worldWidth / 2) / worldWidth);
        return Array.from({ length: Math.min(last - first + 1, 8) }, (_, index) => first + index);
    }, [kind, centerX, width, view, worldWidth]);

    // The last marker drawn lies on top: `fine` markers are drawn in a mixed order.
    const drawnPoints = useMemo(
        () => (markerStyle === "fine" ? mixedOrder(validPoints) : validPoints),
        [validPoints, markerStyle],
    );
    const shownPoints = useMemo(
        () => drawnPoints.filter((point) => isOnMap(point, kind, hemisphere)),
        [drawnPoints, kind, hemisphere],
    );
    const hiddenCount = validPoints.length - shownPoints.length;
    const otherHemisphere: Hemisphere = hemisphere === "north" ? "south" : "north";

    // Projected once per projection: panning and zooming only move them.
    const projectedPoints = useMemo(() => shownPoints.flatMap((point) => {
        const xy = projection([point.longitude, point.latitude]);
        return xy ? [{ point, xy }] : [];
    }), [shownPoints, projection]);

    const markers = useMemo(() => {
        const placed: ScreenMarker[] = [];
        const size = markerSize(markerStyle, view.k);
        for (const { point, xy } of projectedPoints) {
            const y = centerY + view.y + view.k * xy[1];
            const shape = shapeAt(point, markerStyle, view.k);
            const pointSize = markerStyle === "fine" && point.ring ? size + FINE_RINGED_EXTRA : size;
            for (const copy of copies) {
                const x = centerX + view.x + view.k * (xy[0] + copy * worldWidth);
                if (kind === "mercator" && (x <= -PIN_SIZE || x >= width + PIN_SIZE)) continue;
                placed.push({ key: `${point.id}#${copy}`, point, xy: [x, y], shape, size: pointSize });
            }
        }
        return placed;
    }, [projectedPoints, copies, view, centerX, centerY, worldWidth, kind, width, markerStyle]);
    const openMarker = markers.find((marker) => marker.key === openPointId);

    const toGeo = (clientX: number, clientY: number): [number, number] | null => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return null;
        const x = (clientX - rect.left - centerX - view.x) / view.k;
        const y = (clientY - rect.top - centerY - view.y) / view.k;
        return projection.invert?.([kind === "mercator" ? wrapX(x) : x, y]) ?? null;
    };

    // Polar: distances from the pole are true. Mercator: the scale grows as 1 / cos(latitude).
    const centerLatitude = projection.invert?.([-view.x / view.k, -view.y / view.k])?.[1] ?? 0;
    const pxPerKm = (view.k * projection.scale() / EARTH_RADIUS_KM)
        / (kind === "mercator" ? Math.cos(centerLatitude * Math.PI / 180) : 1);
    const scale = scaleBar(pxPerKm);

    // Zoomed in, the OpenStreetMap coast replaces the 1:50m one around the view. Its levels are
    // asked for once the map is first zoomed that far (a server without the tiles answers 404).
    const wantsLandDetail = pxPerKm >= LAND_DETAIL_MIN_PX_PER_KM;
    useEffect(() => {
        if (!wantsLandDetail || landManifest) return;
        let cancelled = false;
        void loadLandTilesManifest().then((manifest) => { if (!cancelled) setLandManifest(manifest); });
        return () => { cancelled = true; };
    }, [wantsLandDetail, landManifest]);

    const landLevel = landManifest ? levelFor(landManifest, pxPerKm) : null;
    useEffect(() => { landDetailRef.current = landDetail; }, [landDetail]);
    useEffect(() => {
        const request = ++landRequest.current;
        if (!landManifest || !landLevel || width === 0) return;
        const timer = setTimeout(() => {
            const screenToGeo = (x: number, y: number): [number, number] | null => {
                const px = (x - centerX - view.x) / view.k;
                const py = (y - centerY - view.y) / view.k;
                const wrapped = kind === "mercator" ? ((((px + worldWidth / 2) % worldWidth) + worldWidth) % worldWidth) - worldWidth / 2 : px;
                return projection.invert?.([wrapped, py]) ?? null;
            };
            const poleOnScreen = (pole: 1 | -1, margin: number) => {
                if (kind !== "polar") return false;
                const xy = projection([0, 90 * pole]);
                if (!xy) return false;
                const [sx, sy] = [centerX + view.x + view.k * xy[0], centerY + view.y + view.k * xy[1]];
                return sx >= -margin * width && sx <= (1 + margin) * width && sy >= -margin * height && sy <= (1 + margin) * height;
            };
            // Around a pole a view spans every longitude: a coarser level then keeps the cells few.
            let chosen: { level: LandTileLevel; ranges: CellRange[] } | null = null;
            for (const level of coarserLevels(landManifest, landLevel)) {
                const ranges = viewRanges(level, width, height, screenToGeo, poleOnScreen);
                if (ranges.reduce((sum, range) => sum + rangeSize(range), 0) <= MAX_VIEW_CELLS) {
                    chosen = { level, ranges };
                    break;
                }
            }
            if (!chosen || chosen.ranges.length === 0) return;
            const { level, ranges } = chosen;
            const rangesKey = `${level.level}:${JSON.stringify(ranges)}`;
            const drawn = landDetailRef.current;
            if (drawn && drawn.rangesKey === rangesKey && drawn.projection === projection) return;
            loadCells(landManifest, level, ranges)
                .then(() => {
                    if (request !== landRequest.current) return;
                    const { fill, coast } = rangesPaths(projection, kind, landManifest, level, ranges);
                    setLandDetail({ level, rangesKey, projection, fill, coast, outline: rangesOutline(projection, level, ranges) });
                })
                // What is drawn stays; the next move of the map asks again.
                .catch(() => undefined);
        }, LAND_DETAIL_DELAY_MS);
        return () => clearTimeout(timer);
    }, [landManifest, landLevel, view, projection, kind, width, height, centerX, centerY, worldWidth]);
    // Drawn only zoomed in, with the projection it was made for: after a resize or a switch of view, the next one comes.
    const shownLandDetail = landLevel && landDetail?.projection === projection ? landDetail : null;

    const zoomBy = (factor: number, anchorX = centerX, anchorY = centerY) => setView((prev) => {
        const k = clamp(prev.k * factor, minZoom(kind, width, height), maxZoom(projection));
        const ratio = k / prev.k;
        return clampView({
            k,
            x: anchorX - centerX - (anchorX - centerX - prev.x) * ratio,
            y: anchorY - centerY - (anchorY - centerY - prev.y) * ratio,
        }, kind, projection, height);
    });

    // Wheel zoom needs Ctrl (⌘) so the map does not hijack the page scroll. A
    // non-passive native listener: React's onWheel cannot cancel the page scroll.
    const zoomRef = useRef(zoomBy);
    useEffect(() => { zoomRef.current = zoomBy; });
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        let hintTimer: ReturnType<typeof setTimeout> | undefined;
        const onWheel = (event: WheelEvent) => {
            if (!event.ctrlKey && !event.metaKey) {
                setShowZoomHint(true);
                clearTimeout(hintTimer);
                hintTimer = setTimeout(() => setShowZoomHint(false), 1200);
                return;
            }
            event.preventDefault();
            const rect = svg.getBoundingClientRect();
            zoomRef.current(Math.exp(-event.deltaY * 0.002), event.clientX - rect.left, event.clientY - rect.top);
        };
        svg.addEventListener("wheel", onWheel, { passive: false });
        return () => {
            svg.removeEventListener("wheel", onWheel);
            clearTimeout(hintTimer);
        };
    }, []);

    /** The pointer position, its longitude unwrapped against the previous one of the drawing. */
    const drawEnd = (event: ReactPointerEvent, draw: Extract<Gesture, { kind: "draw" }>): [number, number] | null => {
        const end = toGeo(event.clientX, event.clientY);
        if (!end) return null;
        draw.lastLongitude = unwrapLongitude(end[0], draw.lastLongitude);
        return [draw.lastLongitude, end[1]];
    };

    const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
        if (event.button !== 0) return;
        if (drawing) {
            const start = toGeo(event.clientX, event.clientY);
            if (!start) return;
            gesture.current = { kind: "draw", start, lastLongitude: start[0] };
        } else {
            gesture.current = { kind: "pan", startX: event.clientX, startY: event.clientY, view, moved: false };
        }
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    /** The painted marker under the pointer (the SVG markers handle their own events). */
    const paintedMarkerUnder = (event: ReactPointerEvent) => {
        const rect = svgRef.current?.getBoundingClientRect();
        return painted && rect ? paintedMarkerAt(markers, event.clientX - rect.left, event.clientY - rect.top) : null;
    };

    const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
        const current = gesture.current;
        if (!current) {
            if (painted && !drawing) event.currentTarget.style.cursor = paintedMarkerUnder(event) ? "pointer" : "grab";
            return;
        }
        if (current.kind === "draw") {
            const end = drawEnd(event, current);
            if (end) setDraftBox(boxBetween(current.start, end));
            return;
        }
        const dx = event.clientX - current.startX;
        const dy = event.clientY - current.startY;
        if (!current.moved && Math.hypot(dx, dy) < 3) return;
        current.moved = true;
        setView(clampView({ ...current.view, x: current.view.x + dx, y: current.view.y + dy }, kind, projection, height));
    };

    const handlePointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
        const current = gesture.current;
        gesture.current = null;
        if (!current) return;
        if (current.kind === "draw") {
            const end = drawEnd(event, current);
            setDraftBox(null);
            const box = end && boxBetween(current.start, end);
            if (box && box.north !== box.south && box.east !== box.west) onBoundsDrawn?.(box);
            return;
        }
        // A click (no drag) opens the painted marker under it; on the background, it closes the open popup.
        if (!current.moved) setOpenPointId(paintedMarkerUnder(event)?.key ?? null);
    };

    const switchView = (nextKind: MapProjection, nextHemisphere: Hemisphere) => {
        setKind(nextKind);
        setHemisphere(nextHemisphere);
        setOpenPointId(null);
        setView(fitView(
            buildProjection(nextKind, nextHemisphere, width, height), nextKind, nextHemisphere, validPoints, width, height,
        ));
    };

    const outline = markerOutline === undefined ? theme.palette.common.white : markerOutline;
    // Before the browser paints, so the markers never lag a frame behind the panned map.
    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) return;
        const ratio = window.devicePixelRatio || 1;
        const [pixelWidth, pixelHeight] = [Math.round(width * ratio), Math.round(height * ratio)];
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
            canvas.width = pixelWidth;
            canvas.height = pixelHeight;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        if (markerStyle === "fine") paintFineMarkers(context, markers, outline);
        else paintMarkers(context, markers, outline);
    }, [markers, width, height, outline, markerStyle]);

    // Polar: along the 45°E meridian. Mercator: along the left edge of the map.
    const labelLatitudes = kind === "mercator"
        ? [75, 60, 45, 30, 15, 0, -15, -30, -45, -60, -75]
        : hemisphere === "north" ? [75, 60, 45, 30, 15, 0, -15] : [-75, -60, -45, -30, -15, 0, 15];
    const parallelLabels = labelLatitudes
        .map((latitude) => {
            const xy = toScreen(projection([kind === "mercator" ? 0 : 45, latitude]));
            return { latitude, xy: xy && kind === "mercator" ? [4, xy[1]] as [number, number] : xy };
        })
        .filter((label): label is { latitude: number; xy: [number, number] } =>
            label.xy !== null && label.xy[0] > 0 && label.xy[0] < width && label.xy[1] > 0 && label.xy[1] < height);

    // `quiet`: under thousands of markers, a grey-blue sea and a light grey land keep the markers the most contrasted thing on the map.
    const colors = basemap === "quiet"
        ? {
            background: ecotaxaColors.stone[50],
            ocean: ecotaxaColors.stone[100],
            land: ecotaxaColors.stone[200],
            coast: ecotaxaColors.stone[300],
            graticule: ecotaxaColors.stone[300],
            label: ecotaxaColors.stone[500],
            labelOpacity: 0.8,
        }
        : {
            background: ecotaxaColors.stone[50],
            ocean: ecotaxaColors.mainblue[100],
            land: theme.palette.common.white,
            coast: ecotaxaColors.stone[300],
            graticule: ecotaxaColors.mainblue[300],
            label: ecotaxaColors.mainblue[700],
            labelOpacity: 0.7,
        };

    return (
        <Box>
            <Box
                ref={containerRef}
                sx={{
                    position: "relative",
                    height,
                    borderRadius: 2,
                    overflow: "hidden",
                    border: 1,
                    borderColor: "divider",
                    bgcolor: colors.background,
                    userSelect: "none",
                }}
            >
                <svg
                    ref={svgRef}
                    width={width}
                    height={height}
                    role="img"
                    aria-label={kind === "mercator"
                        ? "Mercator map, world view"
                        : `Polar map, ${hemisphere === "north" ? "North" : "South"} pole view`}
                    style={{ display: "block", touchAction: "none", cursor: drawing ? "crosshair" : "grab" }}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={() => { gesture.current = null; setDraftBox(null); }}
                >
                    <defs>
                        {shownLandDetail && (
                            <>
                                {/* Everything but the cells of the OpenStreetMap coast, and the Earth's outline. */}
                                <clipPath id={`${worldId}-outside-detail`} clipPathUnits="userSpaceOnUse">
                                    <path d={`${farRect(projection)}${shownLandDetail.outline}`} clipRule="evenodd" />
                                </clipPath>
                                <clipPath id={`${worldId}-sphere`} clipPathUnits="userSpaceOnUse">
                                    <path d={spherePath} />
                                </clipPath>
                            </>
                        )}
                        <g id={worldId}>
                            <path d={spherePath} fill={colors.ocean} stroke={colors.graticule} strokeWidth={1} vectorEffect="non-scaling-stroke" />
                            <path d={graticulePath} fill="none" stroke={colors.graticule} strokeOpacity={0.5} strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
                            <path
                                d={landPath}
                                fill={colors.land}
                                stroke={colors.coast}
                                strokeWidth={0.7}
                                vectorEffect="non-scaling-stroke"
                                clipPath={shownLandDetail ? `url(#${worldId}-outside-detail)` : undefined}
                            />
                            {shownLandDetail && (
                                <g clipPath={`url(#${worldId}-sphere)`} data-testid="map-land-detail" data-level={shownLandDetail.level.level}>
                                    <path d={shownLandDetail.fill} fill={colors.land} fillRule="nonzero" />
                                    <path
                                        d={shownLandDetail.coast}
                                        fill="none"
                                        stroke={colors.coast}
                                        strokeWidth={0.7}
                                        strokeLinejoin="round"
                                        vectorEffect="non-scaling-stroke"
                                    />
                                </g>
                            )}
                            {boxPath && (
                                <path
                                    d={boxPath}
                                    fill={theme.palette.primary.main}
                                    fillOpacity={0.12}
                                    stroke={theme.palette.primary.main}
                                    strokeWidth={2}
                                    vectorEffect="non-scaling-stroke"
                                />
                            )}
                        </g>
                    </defs>
                    <g transform={`translate(${centerX + view.x},${centerY + view.y}) scale(${view.k})`}>
                        {copies.map((copy) => <use key={copy} href={`#${worldId}`} x={copy * worldWidth} />)}
                    </g>

                    {parallelLabels.map(({ latitude, xy }) => (
                        <text
                            key={latitude}
                            x={xy[0] + 3}
                            y={xy[1] - 3}
                            fontSize={10}
                            fill={colors.label}
                            fillOpacity={colors.labelOpacity}
                            pointerEvents="none"
                        >
                            {formatLatitude(latitude)}
                        </text>
                    ))}

                    {!painted && markers.map(({ key, point, xy, shape, size }) => {
                        const isPin = shape === "pin";
                        const d = markerPath(shape, size);
                        return (
                            <g
                                key={key}
                                transform={`translate(${xy[0]},${xy[1]})`}
                                role="button"
                                tabIndex={0}
                                aria-label={point.label}
                                style={{ cursor: "pointer", outline: "none" }}
                                onPointerDown={(event) => { if (!drawing) event.stopPropagation(); }}
                                onClick={() => !drawing && setOpenPointId(key)}
                                onKeyDown={(event) => {
                                    if (event.key !== "Enter" && event.key !== " ") return;
                                    // Space would also scroll the page.
                                    event.preventDefault();
                                    setOpenPointId(key);
                                }}
                            >
                                <title>{point.label}</title>
                                {markerStyle === "fine" && !isPin ? (
                                    <>
                                        {point.ring && outline && (
                                            <path d={d} fill="none" stroke={outline} strokeWidth={2 * (FINE_RING + FINE_HALO)} strokeLinejoin="round" />
                                        )}
                                        {/* The stroke is painted under the fill: only its outer half shows, as a halo or a ring. */}
                                        <path
                                            d={d}
                                            fill={point.color}
                                            stroke={point.ring ?? outline ?? "none"}
                                            strokeWidth={2 * (point.ring ? FINE_RING : FINE_HALO)}
                                            strokeLinejoin="round"
                                            paintOrder="stroke"
                                        />
                                    </>
                                ) : (
                                    <path
                                        d={d}
                                        transform={isPin ? PIN_TRANSFORM : undefined}
                                        fill={point.color}
                                        stroke={point.ring ?? outline ?? "none"}
                                        strokeWidth={(point.ring ? 2.5 : 1.2) / (isPin ? PIN_SCALE : 1)}
                                        style={{ filter: "drop-shadow(0 1px 1.5px rgba(0,0,0,0.35))" }}
                                    />
                                )}
                            </g>
                        );
                    })}
                </svg>
                {painted && (
                    <canvas
                        ref={canvasRef}
                        aria-hidden
                        style={{ position: "absolute", top: 0, left: 0, width, height, pointerEvents: "none" }}
                    />
                )}

                {openMarker && (
                    <Paper
                        elevation={4}
                        sx={{
                            position: "absolute",
                            left: openMarker.xy[0],
                            top: openMarker.xy[1] - (openMarker.shape === "pin" ? PIN_SIZE : openMarker.size / 2 + 6),
                            transform: "translate(-50%, -100%)",
                            px: 1.5,
                            py: 1,
                            pr: 4,
                            borderRadius: 1.5,
                            maxWidth: 280,
                        }}
                    >
                        <IconButton
                            size="small"
                            aria-label="Close"
                            onClick={() => setOpenPointId(null)}
                            sx={{ position: "absolute", top: 2, right: 2 }}
                        >
                            <CloseIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                        <Typography variant="subtitle2">{openMarker.point.label}</Typography>
                        {(openMarker.point.details ?? []).map((line) => (
                            <Typography key={line} variant="caption" color="text.secondary" component="div">{line}</Typography>
                        ))}
                        <Typography variant="caption" color="text.secondary" component="div">
                            Lat {openMarker.point.latitude.toFixed(5)}, Lon {openMarker.point.longitude.toFixed(5)}
                        </Typography>
                        <PopupLinks links={openMarker.point.links} />
                    </Paper>
                )}

                {/* Only the buttons catch the pointer: the strip around them stays part of the map. */}
                <Box
                    sx={{
                        position: "absolute", top: 10, left: 10, right: 56, display: "flex", flexWrap: "wrap", gap: 1,
                        pointerEvents: "none", "& > *": { pointerEvents: "auto" },
                    }}
                >
                    <Paper elevation={2} sx={{ p: 0.5, borderRadius: 2 }}>
                        <ToggleButtonGroup
                            size="small"
                            exclusive
                            value={kind}
                            onChange={(_event, next: MapProjection | null) => next && switchView(next, hemisphere)}
                            aria-label="Projection"
                        >
                            <ToggleButton value="mercator" sx={{ py: 0.25, px: 1, fontSize: 12 }}>Mercator</ToggleButton>
                            <ToggleButton value="polar" sx={{ py: 0.25, px: 1, fontSize: 12 }}>Polar</ToggleButton>
                        </ToggleButtonGroup>
                    </Paper>
                    {kind === "polar" && (
                        <Paper elevation={2} sx={{ p: 0.5, borderRadius: 2 }}>
                            <ToggleButtonGroup
                                size="small"
                                exclusive
                                value={hemisphere}
                                onChange={(_event, next: Hemisphere | null) => next && switchView("polar", next)}
                                aria-label="Pole"
                            >
                                <ToggleButton value="north" sx={{ py: 0.25, px: 1, fontSize: 12 }}>North pole</ToggleButton>
                                <ToggleButton value="south" sx={{ py: 0.25, px: 1, fontSize: 12 }}>South pole</ToggleButton>
                            </ToggleButtonGroup>
                        </Paper>
                    )}
                </Box>

                <Paper
                    elevation={2}
                    sx={{ position: "absolute", top: 10, right: 10, display: "flex", flexDirection: "column", borderRadius: 2 }}
                >
                    <Tooltip title="Zoom in" placement="left">
                        <IconButton size="small" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
                            <AddIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Zoom out" placement="left">
                        <IconButton size="small" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
                            <RemoveIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title={validPoints.length > 0 ? "Fit to points" : "Reset view"} placement="left">
                        <IconButton
                            size="small"
                            aria-label="Fit to points"
                            onClick={() => setView(fitView(projection, kind, hemisphere, validPoints, width, height))}
                        >
                            <CenterFocusStrongIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Paper>

                <Fade in={showZoomHint}>
                    <Box
                        sx={{
                            position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
                            bgcolor: "rgba(16, 32, 59, 0.35)", pointerEvents: "none",
                        }}
                    >
                        <Typography sx={{ color: "common.white", fontWeight: 500 }}>
                            Use Ctrl + scroll to zoom the map
                        </Typography>
                    </Box>
                </Fade>

                {scale && (
                    <Box
                        aria-label={`Scale: ${scale.label}`}
                        sx={{
                            position: "absolute", bottom: 10, left: 10, width: scale.px, boxSizing: "border-box",
                            border: 2, borderTop: 0, borderColor: "text.secondary",
                            bgcolor: "rgba(255, 255, 255, 0.75)", px: 0.5, pointerEvents: "none",
                            fontSize: 11, lineHeight: "16px", color: "text.primary", whiteSpace: "nowrap",
                        }}
                    >
                        {scale.label}
                    </Box>
                )}

                {kind === "polar" && hiddenCount > 0 && (
                    <Paper elevation={2} sx={{ position: "absolute", bottom: 36, left: 10, px: 1.5, py: 0.5, borderRadius: 2 }}>
                        <Typography variant="caption" color="text.secondary">
                            {hiddenCount} more near the{" "}
                            <Link component="button" type="button" variant="caption" onClick={() => switchView("polar", otherHemisphere)}>
                                {otherHemisphere === "north" ? "North" : "South"} pole
                            </Link>
                        </Typography>
                    </Paper>
                )}

                {validPoints.length === 0 && (
                    <Paper
                        elevation={2}
                        sx={{
                            position: "absolute", bottom: 16, left: "50%", transform: "translateX(-50%)",
                            px: 2, py: 1, pointerEvents: "none", borderRadius: 2,
                        }}
                    >
                        <Typography variant="body2" color="text.secondary">{emptyMessage}</Typography>
                    </Paper>
                )}

                <Typography
                    variant="caption"
                    sx={{ position: "absolute", bottom: 4, right: 8, fontSize: 10, color: "text.secondary", pointerEvents: "none" }}
                >
                    Natural Earth
                    {shownLandDetail && landManifest && (
                        <>
                            {" · "}
                            <Link
                                href="https://www.openstreetmap.org/copyright"
                                target="_blank"
                                rel="noopener noreferrer"
                                color="inherit"
                                sx={{ pointerEvents: "auto" }}
                            >
                                {landManifest.attribution}
                            </Link>
                        </>
                    )}
                </Typography>
            </Box>
            {legend}
        </Box>
    );
}
