import { afterEach, describe, expect, it } from 'vitest';
import { geoAzimuthalEquidistant, geoMercator } from 'd3-geo';
import { http, HttpResponse } from 'msw';

import { server } from '@/test/msw/server';
import {
    cellPaths, decodeRing, landCell, levelFor, loadCells, rangesLoaded, resetLandTiles, viewRanges,
    type LandTileLevel, type LandTilesManifest,
} from './landTiles';

const Q = 16384;
const levels: LandTileLevel[] = [
    { level: 0, cell_deg: 4, tolerance_m: 400, seam_step: 4096 },
    { level: 1, cell_deg: 1, tolerance_m: 50, seam_step: Q },
    { level: 2, cell_deg: 0.25, tolerance_m: 6, seam_step: Q },
];
const manifest: LandTilesManifest = { version: 'v1', quantization: Q, levels, attribution: '© OpenStreetMap contributors' };

afterEach(() => resetLandTiles());

describe('levelFor', () => {
    it('keeps the 1:50m coast on wide views, then takes a finer level as the zoom grows', () => {
        expect(levelFor(manifest, 0.3)).toBeNull();
        expect(levelFor(manifest, 1)?.level).toBe(0);
        expect(levelFor(manifest, 10)?.level).toBe(1);
        expect(levelFor(manifest, 100)?.level).toBe(2);
        // Past what the finest level is precise for, it is still the best there is.
        expect(levelFor(manifest, 1000)?.level).toBe(2);
    });
});

describe('decodeRing', () => {
    it('adds up the steps from the first point', () => {
        expect(Array.from(decodeRing([10, 20, 5, 0, 0, -15]))).toEqual([10, 20, 15, 20, 15, 5]);
    });
});

describe('cellPaths', () => {
    const mercator = geoMercator().scale(100).translate([0, 0]);

    it('fills the whole ring but strokes only the coast, not the edges where the tiles are cut', () => {
        // Land on the west half of the cell: its east side is the coast, the three others are cut edges.
        const ring = Uint16Array.from([0, 0, 0, Q, Q / 2, Q, Q / 2, 0]);

        const paths = cellPaths(mercator, 'mercator', manifest, levels[1], 180, 90, [ring]);

        expect(paths.fill.match(/[ML]/g)).toHaveLength(5);
        expect(paths.coast.match(/M/g)).toHaveLength(1);
        expect(paths.coast.match(/L/g)).toHaveLength(1);
    });

    it('a cell of land only has no coast', () => {
        expect(cellPaths(mercator, 'mercator', manifest, levels[1], 10, 10, 'full').coast).toBe('');
    });

    it('cuts the edges along a parallel into steps in the polar view, where a parallel is a circle', () => {
        const polar = geoAzimuthalEquidistant().rotate([0, 90]).scale(100).translate([0, 0]);

        const paths = cellPaths(polar, 'polar', manifest, levels[1], 10, 10, 'full');

        // 4 corners, the two parallels in 16 steps each.
        expect(paths.fill.match(/[ML]/g)!.length).toBeGreaterThan(30);
    });
});

describe('viewRanges', () => {
    const width = 1100;
    const height = 600;
    const mercatorView = (longitude: number, latitude: number, k: number) => {
        const projection = geoMercator().scale(width / (2 * Math.PI)).translate([0, 0]);
        const worldWidth = 2 * Math.PI * projection.scale();
        const [cx, cy] = projection([longitude, latitude])!;
        return (x: number, y: number) => {
            const px = (x - width / 2 + k * cx) / k;
            const py = (y - height / 2 + k * cy) / k;
            const wrapped = ((((px + worldWidth / 2) % worldWidth) + worldWidth) % worldWidth) - worldWidth / 2;
            return projection.invert!([wrapped, py]);
        };
    };

    it('takes the cells around the view, half a map more on each side', () => {
        // Villefranche: the map spans 20° of longitude, the cells asked for twice that, 10 cells of 4°.
        const ranges = viewRanges(levels[0], width, height, mercatorView(7.3, 43.7, 18), () => false);

        expect(ranges).toHaveLength(1);
        const [range] = ranges;
        expect(range.x0).toBeLessThanOrEqual(46);
        expect(range.x1).toBeGreaterThanOrEqual(46);
        expect(range.x1 - range.x0 + 1).toBeGreaterThanOrEqual(10);
        expect(range.x1 - range.x0 + 1).toBeLessThanOrEqual(11);
    });

    it('cuts a view across the antimeridian in two ranges, one at each end of the grid', () => {
        const ranges = viewRanges(levels[0], width, height, mercatorView(180, -17, 18), () => false);

        expect(ranges).toHaveLength(2);
        expect(ranges[0].x1).toBe(89);
        expect(ranges[1].x0).toBe(0);
    });

    it('takes every longitude down to the pole when the pole is on the map', () => {
        const ranges = viewRanges(levels[0], width, height, () => [10, -88], (pole) => pole === -1);

        expect(ranges).toEqual([{ x0: 0, x1: 89, y0: 0, y1: 0 }]);
    });
});

describe('loadCells', () => {
    it('asks once for the missing cells: the cells left out are sea, `1` is land only', async () => {
        const asked: string[] = [];
        server.use(http.get('*/map/land/1', ({ request }) => {
            asked.push(new URL(request.url).search);
            return HttpResponse.json({ level: 1, cells: [[120, 27, 1], [121, 27, [[0, 0, 100, 0, 0, 100]]]] });
        }));
        const range = { x0: 120, x1: 122, y0: 27, y1: 27 };

        await loadCells(manifest, levels[1], [range]);
        await loadCells(manifest, levels[1], [range]);

        expect(asked).toEqual(['?x_min=120&x_max=122&y_min=27&y_max=27&v=v1']);
        expect(rangesLoaded(manifest, levels[1], [range])).toBe(true);
        expect(landCell(manifest, levels[1], 120, 27)).toBe('full');
        expect(Array.from((landCell(manifest, levels[1], 121, 27) as Uint16Array[])[0])).toEqual([0, 0, 100, 0, 100, 100]);
        expect(landCell(manifest, levels[1], 122, 27)).toBeNull();
    });
});
