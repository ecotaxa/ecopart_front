import { describe, expect, it } from 'vitest';

import { samplingRuns, timeTicks } from './samplingTimeline';

const at = (iso: string) => Date.parse(iso);

describe('samplingRuns', () => {
    const start = at('2024-01-01T00:00:00Z');
    const end = at('2024-01-11T00:00:00Z'); // 10 days over 100 px: one px every 2.4 h

    it('groups the dates of touching pixel columns into one block, a gap starts another', () => {
        const times = [start, at('2024-01-01T02:00:00Z'), at('2024-01-01T04:00:00Z'), at('2024-01-06T00:00:00Z')];
        expect(samplingRuns(times, start, end, 100)).toEqual([
            { first: start, last: at('2024-01-01T04:00:00Z'), nb_samples: 3, x: 0, width: 2 },
            { first: at('2024-01-06T00:00:00Z'), last: at('2024-01-06T00:00:00Z'), nb_samples: 1, x: 50, width: 2 },
        ]);
    });

    it('a block spanning many columns is drawn that wide', () => {
        const times = Array.from({ length: 49 }, (_, index) => start + index * 3_600_000); // hourly over 2 days
        const [run] = samplingRuns(times, start, end, 100);
        expect(run).toMatchObject({ nb_samples: 49, x: 0, width: 21 });
    });

    it('the last date stays inside the plot, a single date sits in the middle', () => {
        expect(samplingRuns([end], start, end, 100)).toEqual([{ first: end, last: end, nb_samples: 1, x: 98, width: 2 }]);
        expect(samplingRuns([start], start, start, 100)).toEqual([{ first: start, last: start, nb_samples: 1, x: 50, width: 2 }]);
    });

    it('no date, no block', () => {
        expect(samplingRuns([], start, end, 100)).toEqual([]);
    });
});

describe('timeTicks', () => {
    it('years over a long span, by the first round step that fits', () => {
        const ticks = timeTicks(at('1997-05-02T00:00:00Z'), at('2010-06-15T00:00:00Z'), 6);
        expect(ticks.map((tick) => tick.label)).toEqual(['2000', '2005', '2010']);
        expect(ticks[0].time).toBe(at('2000-01-01T00:00:00Z'));
    });

    it('months over a few months, labelled with their year', () => {
        const ticks = timeTicks(at('2024-03-15T00:00:00Z'), at('2024-07-20T00:00:00Z'), 6);
        expect(ticks.map((tick) => tick.label)).toEqual(['Apr 2024', 'May 2024', 'Jun 2024', 'Jul 2024']);
    });

    it('days, then weeks starting on Mondays, over a few weeks', () => {
        expect(timeTicks(at('2024-06-12T10:00:00Z'), at('2024-06-15T10:00:00Z'), 4).map((tick) => tick.label))
            .toEqual(['13 Jun 2024', '14 Jun 2024', '15 Jun 2024']);
        expect(timeTicks(at('2024-06-01T00:00:00Z'), at('2024-06-30T00:00:00Z'), 6).map((tick) => tick.label))
            .toEqual(['3 Jun 2024', '10 Jun 2024', '17 Jun 2024', '24 Jun 2024']);
    });

    it('hours within a day', () => {
        expect(timeTicks(at('2024-06-12T10:20:00Z'), at('2024-06-12T16:00:00Z'), 3).map((tick) => tick.label))
            .toEqual(['12 Jun 12:00', '12 Jun 15:00']);
    });

    it('never more ticks than asked', () => {
        for (const [start, end] of [['2024-01-01', '2024-01-02'], ['2024-01-01', '2024-12-31'], ['1900-01-01', '2026-01-01']]) {
            expect(timeTicks(at(start), at(end), 4).length).toBeLessThanOrEqual(4);
        }
    });
});
