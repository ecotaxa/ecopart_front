import { describe, it, expect } from 'vitest';
import type { SampleQcGraphs } from '../api/projects.api';
import {
    chunkQcPages, defaultQcPageSize, isQcSampleSettled, nextQcSampleToFetch, qcPageOfSample, qcSamplesToValidate,
    QC_LOOK_AHEAD_LIMIT,
    type QcSampleState,
} from './qcReview';

const done: QcSampleState = { status: 'done', graphs: {} as SampleQcGraphs };
const NONE: ReadonlySet<string> = new Set();
const names = (count: number) => Array.from({ length: count }, (_, i) => `s${i + 1}`);

describe('defaultQcPageSize', () => {
    it.each([
        ['UVP5SD', 1, 'all'],
        ['UVP5SD', 20, 'all'],
        ['UVP5SD', 21, 10],
        ['UVP5HD', 200, 10],
        ['UVP5Z', 1000, 10],
        ['UVP6LP', 20, 'all'],
        ['UVP6LP', 21, 20],
        ['UVP6HF', 200, 20],
        ['UVP6MHP', 201, 50],
        ['uvp6lp', 1000, 50],
        [undefined, 300, 10],
        [null, 5, 'all'],
    ] as const)('%s with %i samples opens on %s', (model, count, expected) => {
        expect(defaultQcPageSize(model, count)).toBe(expected);
    });
});

describe('chunkQcPages and qcPageOfSample', () => {
    it('cuts the list into pages, the last one shorter', () => {
        expect(chunkQcPages(names(12), 5).map((page) => page.length)).toEqual([5, 5, 2]);
        expect(chunkQcPages(names(10), 5)).toHaveLength(2);
    });

    it('"all" is one page, none for an empty list', () => {
        expect(chunkQcPages(names(12), 'all')).toEqual([names(12)]);
        expect(chunkQcPages([], 'all')).toEqual([]);
        expect(chunkQcPages([], 10)).toEqual([]);
    });

    it('finds the page of a sample', () => {
        expect(qcPageOfSample(0, 5)).toBe(0);
        expect(qcPageOfSample(4, 5)).toBe(0);
        expect(qcPageOfSample(5, 5)).toBe(1);
        expect(qcPageOfSample(37, 10)).toBe(3);
        expect(qcPageOfSample(37, 'all')).toBe(0);
        expect(qcPageOfSample(-1, 10)).toBe(0);
    });
});

describe('nextQcSampleToFetch', () => {
    const list = names(8);

    it('asks for the samples on screen first, in their order', () => {
        expect(nextQcSampleToFetch(list, {}, ['s4', 's5'], NONE)).toBe('s4');
        expect(nextQcSampleToFetch(list, { s4: done }, ['s4', 's5'], NONE)).toBe('s5');
    });

    it('then for those after the samples on screen, down to the end of the list', () => {
        expect(nextQcSampleToFetch(list, { s4: done, s5: { status: 'loading' } }, ['s4', 's5'], NONE)).toBe('s6');
        expect(nextQcSampleToFetch(list, { s4: done, s5: done, s6: done, s7: done }, ['s4', 's5'], NONE)).toBe('s8');
    });

    it('then for the ones before, from the start of the list', () => {
        const after = { s4: done, s5: done, s6: done, s7: done, s8: done };
        expect(nextQcSampleToFetch(list, after, ['s4', 's5'], NONE)).toBe('s1');
        expect(nextQcSampleToFetch(list, { ...after, s1: done, s2: { status: 'error', message: 'x' } }, ['s4', 's5'], NONE)).toBe('s3');
    });

    it('is undefined once every sample has been asked for, whatever came back', () => {
        const all = Object.fromEntries(list.map((name) => [name, done]));
        expect(nextQcSampleToFetch(list, { ...all, s2: { status: 'notImportable' } }, ['s1'], NONE)).toBeUndefined();
        expect(nextQcSampleToFetch([], {}, [], NONE)).toBeUndefined();
    });

    it('pauses the look-ahead once the limit of samples waiting for review is reached, never the samples on screen', () => {
        const noReview = new Set<string>();
        // s1 to s3 computed and not reviewed: with a limit of 3 nothing more is asked for ahead.
        const three = { s1: done, s2: done, s3: { status: 'error' as const, message: 'x' } };
        expect(nextQcSampleToFetch(list, three, ['s1'], noReview, 3)).toBeUndefined();
        expect(nextQcSampleToFetch(list, three, ['s1'], noReview, 4)).toBe('s4');
        // What the operator looks at is asked for whatever the limit.
        expect(nextQcSampleToFetch(list, three, ['s6', 's7'], noReview, 3)).toBe('s6');
        expect(nextQcSampleToFetch(list, { ...three, s6: done }, ['s6', 's7'], noReview, 3)).toBe('s7');
    });

    it('resumes as samples are reviewed, and a sample removed from the list no longer counts', () => {
        const three = { s1: done, s2: done, s3: done };
        expect(nextQcSampleToFetch(list, three, ['s3'], new Set(['s1']), 3)).toBe('s4');
        expect(nextQcSampleToFetch(list, three, ['s3'], new Set(['removed']), 3)).toBeUndefined();
        expect(nextQcSampleToFetch(list.filter((name) => name !== 's2'), three, ['s3'], new Set(), 3)).toBe('s4');
    });

    it('lets 500 samples wait for review by default', () => {
        const many = names(600);
        const asked = (count: number) => Object.fromEntries(many.slice(0, count).map((name) => [name, done]));
        expect(QC_LOOK_AHEAD_LIMIT).toBe(500);
        expect(nextQcSampleToFetch(many, asked(499), ['s1'], new Set())).toBe('s500');
        expect(nextQcSampleToFetch(many, asked(500), ['s1'], new Set())).toBeUndefined();
        expect(nextQcSampleToFetch(many, asked(500), ['s1'], new Set(['s1', 's2']))).toBe('s501');
    });

    it('starts from the top when nothing is on screen, and ignores names that left the list', () => {
        expect(nextQcSampleToFetch(list, {}, [], NONE)).toBe('s1');
        expect(nextQcSampleToFetch(list, {}, ['removed'], NONE)).toBe('s1');
        expect(nextQcSampleToFetch(list, { s1: done }, ['removed', 's3'], NONE)).toBe('s3');
    });
});

describe('qcSamplesToValidate', () => {
    const list = ['a', 'b', 'c', 'd'];
    const samples: Record<string, QcSampleState> = {
        a: done,
        b: done,
        c: { status: 'error', message: 'no graphs' },
    };
    const reviewed = new Set(['a', 'c', 'removed']);

    it('"reviewed" validates the samples reviewed with their graphs, in the order of the list', () => {
        // b has graphs but was not scrolled through, c was seen as an error, d is not computed yet.
        expect(qcSamplesToValidate('reviewed', list, samples, reviewed, NONE)).toEqual(['a']);
        expect(qcSamplesToValidate('reviewed', list, samples, new Set(['b', 'a']), NONE)).toEqual(['a', 'b']);
    });

    it('"all" validates every sample and "none" not one', () => {
        expect(qcSamplesToValidate('all', list, samples, reviewed, NONE)).toEqual(list);
        expect(qcSamplesToValidate('none', list, samples, reviewed, NONE)).toEqual([]);
    });

    it('a sample kept pending is never validated, whatever the import', () => {
        const kept = new Set(['a', 'removed']);
        expect(qcSamplesToValidate('reviewed', list, samples, new Set(['a', 'b']), kept)).toEqual(['b']);
        expect(qcSamplesToValidate('all', list, samples, reviewed, kept)).toEqual(['b', 'c', 'd']);
        expect(qcSamplesToValidate('none', list, samples, reviewed, kept)).toEqual([]);
    });
});

describe('isQcSampleSettled', () => {
    it('is false while a sample is not asked for or still computing', () => {
        expect(isQcSampleSettled(undefined)).toBe(false);
        expect(isQcSampleSettled({ status: 'loading' })).toBe(false);
        expect(isQcSampleSettled(done)).toBe(true);
        expect(isQcSampleSettled({ status: 'error', message: 'x' })).toBe(true);
        expect(isQcSampleSettled({ status: 'notImportable' })).toBe(true);
    });
});
