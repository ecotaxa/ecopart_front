import { describe, it, expect, beforeEach } from 'vitest';

import type { ExploreExportSubset, ExploreFilters } from '../types/explore.types';
import { createEmptyDraft, toFilters } from './exploreFilters';
import {
    archiveComponentCounts,
    archiveComponents,
    binAxes,
    clearExploreSelection,
    defaultArchiveOptions,
    defaultBinnedOptions,
    describeArchiveExport,
    describeBinnedExport,
    describeBinnedFormats,
    describeBins,
    describeCriteria,
    describeSampleTypes,
    estimateDepthRows,
    formatDateTime,
    projectsExportSelection,
    readExploreSelection,
    readExportPageOrigin,
    readStartedExport,
    samplesWord,
    saveExploreSelection,
    saveStartedExport,
    toArchiveRequest,
    toBinnedRequest,
    type SavedExploreSelection,
} from './exportSelection';

const SELECTION_KEY = 'ecopart.explore.exportSelection';
const STARTED_KEY = 'ecopart.explore.startedExport';

const emptyFilters = (): ExploreFilters => toFilters(createEmptyDraft());

const savedSelection = (overrides: Partial<SavedExploreSelection> = {}): SavedExploreSelection => ({
    filters: { ...emptyFilters(), project_ids: [1] },
    aggregation: { pressure_bin: 10, time_bin: 6 },
    size_classes: { depth: 'detailed', time: 'reduced' },
    selected_at: '2026-12-14T09:30:00.000Z',
    ...overrides,
});

/** 12 samples: 10 UVP5 profiles and 2 UVP6 time series. */
const subset = (overrides: Partial<ExploreExportSubset> = {}): ExploreExportSubset => ({
    sample_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    nb_projects: 2,
    nb_depth: 10,
    nb_time: 2,
    depth_extent_dbar: 4203,
    instruments: [{ label: 'UVP5HD', count: 7 }, { label: 'uvp5sd', count: 3 }, { label: 'UVP6LP', count: 2 }],
    nb_ctd: 4,
    nb_ecotaxa: 0,
    nb_with_vignettes: 9,
    ...overrides,
});

describe('exportSelection', () => {
    beforeEach(() => {
        window.sessionStorage.clear();
    });

    describe('the selection handed over by Explore', () => {
        it('is read back as it was saved', () => {
            expect(readExploreSelection()).toBeNull();
            const selection = savedSelection();
            saveExploreSelection(selection);
            expect(readExploreSelection()).toEqual(selection);
        });

        it('is not read when the storage holds something else, or no sample type', () => {
            window.sessionStorage.setItem(SELECTION_KEY, 'not json');
            expect(readExploreSelection()).toBeNull();
            window.sessionStorage.setItem(SELECTION_KEY, JSON.stringify({ aggregation: { pressure_bin: 5, time_bin: 1 } }));
            expect(readExploreSelection()).toBeNull();
            saveExploreSelection(savedSelection({ filters: { ...emptyFilters(), sample_types: [] } }));
            expect(readExploreSelection()).toBeNull();
        });

        it('falls back on the default bins and the reduced classes when they cannot be used', () => {
            window.sessionStorage.setItem(SELECTION_KEY, JSON.stringify({
                filters: emptyFilters(),
                aggregation: { pressure_bin: 500, time_bin: 5 },
                size_classes: { depth: 'huge' },
            }));
            const read = readExploreSelection();
            expect(read?.aggregation).toEqual({ pressure_bin: 5, time_bin: 1 });
            expect(read?.size_classes).toEqual({ depth: 'reduced', time: 'reduced' });
            expect(Number.isNaN(new Date(read!.selected_at).getTime())).toBe(false);
        });

        it('gives its empty value to a criterion the saved filters do not have', () => {
            window.sessionStorage.setItem(SELECTION_KEY, JSON.stringify({ filters: { sample_types: ['time'], project_ids: [7] } }));
            expect(readExploreSelection()?.filters).toEqual({ ...emptyFilters(), sample_types: ['time'], project_ids: [7] });
        });

        it('from the project pages is every sample of the projects, with the Explore defaults', () => {
            saveExploreSelection(projectsExportSelection([42, 7]));
            const read = readExploreSelection();
            expect(read?.filters).toEqual({ ...emptyFilters(), project_ids: [42, 7] });
            expect(read?.filters.sample_types).toEqual(['depth', 'time']);
            expect(read?.aggregation).toEqual({ pressure_bin: 5, time_bin: 1 });
            expect(read?.size_classes).toEqual({ depth: 'reduced', time: 'reduced' });
        });

        it('forgets the export started for the previous selection at each hand-over', () => {
            saveExploreSelection(savedSelection());
            saveStartedExport({ task_id: 77, description: 'Binned export · 2 samples' });
            expect(readStartedExport()).toEqual({ task_id: 77, description: 'Binned export · 2 samples' });

            saveExploreSelection(savedSelection({ selected_at: '2026-12-14T10:00:00.000Z' }));
            expect(readStartedExport()).toBeNull();
            expect(readExploreSelection()?.selected_at).toBe('2026-12-14T10:00:00.000Z');
        });

        it('is forgotten, with its started export, once the selection of Explore changed', () => {
            saveExploreSelection(savedSelection());
            saveStartedExport({ task_id: 77, description: '' });
            clearExploreSelection();
            expect(readExploreSelection()).toBeNull();
            expect(readStartedExport()).toBeNull();
        });

        it('reads a started export only with a task id', () => {
            window.sessionStorage.setItem(STARTED_KEY, 'not json');
            expect(readStartedExport()).toBeNull();
            window.sessionStorage.setItem(STARTED_KEY, JSON.stringify({ task_id: '77', description: 'x' }));
            expect(readStartedExport()).toBeNull();
            window.sessionStorage.setItem(STARTED_KEY, JSON.stringify({ task_id: 77 }));
            expect(readStartedExport()).toEqual({ task_id: 77, description: '' });
        });

        it('tells where the back button of the export page goes when the page was opened elsewhere than in Explore', () => {
            expect(readExportPageOrigin({ backTo: { path: '/projects/42/stats', label: 'Back to project' } }))
                .toEqual({ path: '/projects/42/stats', label: 'Back to project' });
            expect(readExportPageOrigin(null)).toBeNull();
            expect(readExportPageOrigin({ restoreSelection: true })).toBeNull();
            expect(readExportPageOrigin({ backTo: { path: 'https://example.org', label: 'Away' } })).toBeNull();
            expect(readExportPageOrigin({ backTo: { path: '/projects/42' } })).toBeNull();
        });
    });

    describe('the criteria in words', () => {
        it('only tells the sample types, the statuses and the classification state of an empty selection', () => {
            expect(describeCriteria({ ...emptyFilters(), my_projects: false }, [])).toEqual([
                { label: 'Sample type', values: ['Depth profiles', 'Time series'] },
                { label: 'Status', values: ['Private', 'Visible', 'Public', 'Open'] },
                { label: 'CTD · EcoTaxa', values: ['All classification states'] },
            ]);
        });

        it('tells every criterion that is set, in the order of the Explore panel', () => {
            const filters: ExploreFilters = {
                ...emptyFilters(),
                sample_types: ['depth'],
                project_ids: [1, 99],
                instrument_models: ['UVP5HD', 'UVP6LP'],
                bounds: { north: 45.5, south: 40, east: 10.25, west: -5 },
                date_from: '2009-01-01',
                date_to: '2010-12-31',
                months: [11, 3],
                sample_names: ['tara', 'ge_'],
                hour_range: [6, 18.5],
                pressure_range: [0, 1000],
                privacy_statuses: ['open', 'public'],
                my_projects: true,
                ctd_only: true,
                ecotaxa_imported_only: true,
                ecotaxa_exclude_not_living: true,
                classification_state: 'fully_validated',
            };
            const projects = [{ project_id: 1, project_title: 'Tara Oceans 2009', nb_samples: 120 }];

            expect(describeCriteria(filters, projects)).toEqual([
                { label: 'Sample type', values: ['Depth profiles'] },
                { label: 'Project', values: ['Tara Oceans 2009 [1]', 'Project 99'] },
                { label: 'Instrument', values: ['UVP5HD', 'UVP6LP'] },
                { label: 'Location', values: ['N 45.5', 'S 40', 'E 10.25', 'W -5'] },
                { label: 'Date', values: ['2009-01-01 to 2010-12-31', 'Mar, Nov'] },
                { label: 'Sample', values: ['Name tara', 'Name ge_'] },
                { label: 'Time', values: ['06:00 to 18:30 UTC'] },
                { label: 'Pressure', values: ['0 to 1000 dbar'] },
                { label: 'Status', values: ['Public', 'Open', 'Also my projects, whatever their status'] },
                {
                    label: 'CTD · EcoTaxa',
                    values: ['Linked to CTD data', 'Imported in EcoTaxa', 'Not living categories excluded', 'Fully validated samples'],
                },
            ]);
        });

        it('tells a date range open on one side', () => {
            const dates = (date_from: string | null, date_to: string | null) => describeCriteria({ ...emptyFilters(), date_from, date_to }, [])
                .find((group) => group.label === 'Date')?.values;
            expect(dates('2009-01-01', null)).toEqual(['From 2009-01-01']);
            expect(dates(null, '2010-12-31')).toEqual(['Until 2010-12-31']);
            expect(dates(null, null)).toBeUndefined();
        });

        it('counts the samples and their types', () => {
            expect(samplesWord(1)).toBe('1 sample');
            expect(samplesWord(12345)).toBe('12,345 samples');
            expect(describeSampleTypes({ nb_depth: 1, nb_time: 0 })).toBe('1 depth profile');
            expect(describeSampleTypes({ nb_depth: 0, nb_time: 4 })).toBe('4 time series');
            expect(describeSampleTypes({ nb_depth: 3, nb_time: 2 })).toBe('3 depth profiles and 2 time series');
        });

        it('writes a date-time, and nothing for what is not one', () => {
            expect(formatDateTime('2026-11-03T10:52:00.000Z')).toMatch(/^\d{1,2} \w{3} 2026 at \d{2}:\d{2}$/);
            expect(formatDateTime('not a date')).toBeNull();
            expect(formatDateTime(null)).toBeNull();
            expect(formatDateTime(undefined)).toBeNull();
        });
    });

    describe('the binned export', () => {
        it('proposes the bins of the Explore graphs, the detailed classes and TSV', () => {
            expect(defaultBinnedOptions({ pressure_bin: 10, time_bin: 6 })).toEqual({
                bin_mode: 'auto', size_classes: 'detailed', depth_bin: 10, time_bin: 6, format: 'tsv',
            });
        });

        it('slices each sample on its own axis, or every sample on the chosen one', () => {
            expect(binAxes({ nb_depth: 10, nb_time: 2 }, 'auto')).toEqual({ depth: true, time: true });
            expect(binAxes({ nb_depth: 10, nb_time: 0 }, 'auto')).toEqual({ depth: true, time: false });
            expect(binAxes({ nb_depth: 0, nb_time: 2 }, 'auto')).toEqual({ depth: false, time: true });
            expect(binAxes({ nb_depth: 10, nb_time: 0 }, 'time')).toEqual({ depth: false, time: true });
            expect(binAxes({ nb_depth: 0, nb_time: 2 }, 'depth')).toEqual({ depth: true, time: false });
        });

        it('estimates the rows of the depth profiles from the pressure they cover', () => {
            // 4203 dbar by steps of 5 m: 841 bins, and the last, partial bin of each of the 10 profiles.
            expect(estimateDepthRows(subset(), { bin_mode: 'auto', depth_bin: 5 })).toBe(851);
            expect(estimateDepthRows(subset(), { bin_mode: 'depth', depth_bin: 100 })).toBe(53);
            expect(estimateDepthRows(subset(), { bin_mode: 'time', depth_bin: 5 })).toBeNull();
            expect(estimateDepthRows(subset({ nb_depth: 0, depth_extent_dbar: 0 }), { bin_mode: 'auto', depth_bin: 5 })).toBeNull();
        });

        it('describes its bins and what was asked', () => {
            const options = { ...defaultBinnedOptions({ pressure_bin: 5, time_bin: 1 }), format: 'parquet' as const };
            expect(describeBins(subset(), options)).toEqual(['5 m depth bins', '1 h time bins']);
            expect(describeBins(subset({ nb_time: 0 }), options)).toEqual(['5 m depth bins']);
            expect(describeBins(subset(), { ...options, bin_mode: 'time' })).toEqual(['1 h time bins']);
            expect(describeBinnedExport(subset(), options)).toBe('Binned export · 12 samples · 5 m · 1 h · Detailed classes · Parquet');
            expect(describeBinnedExport(subset({ nb_time: 0 }), { ...options, size_classes: 'reduced', format: 'tsv' }))
                .toBe('Binned export · 12 samples · 5 m · Reduced classes · TSV');
        });

        it('tells that the format chosen is for the particle table only, the metadata tables staying TSV', () => {
            expect(describeBinnedFormats('tsv')).toBe('TSV');
            expect(describeBinnedFormats('parquet')).toBe('Parquet for the particle table, TSV for the metadata tables');
        });

        it('sends the samples with the options as the route names them', () => {
            const options = { bin_mode: 'depth' as const, size_classes: 'reduced' as const, depth_bin: 20, time_bin: 12, format: 'parquet' as const };
            expect(toBinnedRequest(subset({ sample_ids: [101, 102] }), options)).toEqual({
                sample_ids: [101, 102], bin_mode: 'depth', bin_size_m: 20, bin_size_h: 12, size_classes: 'reduced', format: 'parquet',
            });
        });
    });

    describe('the archive recovery', () => {
        it('proposes every component, with the "not living" choice made in Explore', () => {
            expect(defaultArchiveOptions(emptyFilters())).toEqual({
                components: { lpm: true, images: true, instrument_config: true, ctd: true, ecotaxa: true },
                ecotaxa_exclude_not_living: false,
            });
            expect(defaultArchiveOptions({ ...emptyFilters(), ecotaxa_exclude_not_living: true }).ecotaxa_exclude_not_living).toBe(true);
        });

        it('counts the samples that have something for each component: the configuration files are those of the UVP5', () => {
            expect(archiveComponentCounts(subset())).toEqual({ lpm: 12, images: 9, instrument_config: 10, ctd: 4, ecotaxa: 0 });
        });

        it('holds the metadata, then what is checked and exists for one sample at least', () => {
            const options = defaultArchiveOptions(emptyFilters());
            expect(archiveComponents(subset(), options)).toEqual(['metadata', 'lpm', 'images', 'instrument_config', 'ctd']);
            expect(archiveComponents(subset(), { ...options, components: { ...options.components, images: false, ctd: false } }))
                .toEqual(['metadata', 'lpm', 'instrument_config']);
            expect(describeArchiveExport(subset(), options)).toBe('Archive recovery · 12 samples · 5 components');
            const none = { lpm: false, images: false, instrument_config: false, ctd: false, ecotaxa: false };
            expect(describeArchiveExport(subset({ sample_ids: [1] }), { ...options, components: none }))
                .toBe('Archive recovery · 1 sample · 1 component');
        });

        it('asks to exclude the not living categories only when the EcoTaxa classification is exported', () => {
            const options = { ...defaultArchiveOptions(emptyFilters()), ecotaxa_exclude_not_living: true };
            const withEcotaxa = subset({ sample_ids: [101, 102], nb_ecotaxa: 2 });

            expect(toArchiveRequest(withEcotaxa, options)).toEqual({
                sample_ids: [101, 102],
                export_types: ['metadata', 'lpm', 'images', 'instrument_config', 'ctd', 'ecotaxa'],
                ecotaxa_exclude_not_living: true,
            });
            // No sample in EcoTaxa, or the component unchecked: nothing to exclude.
            expect(toArchiveRequest(subset(), options).ecotaxa_exclude_not_living).toBe(false);
            const unchecked = { ...options, components: { ...options.components, ecotaxa: false } };
            expect(toArchiveRequest(withEcotaxa, unchecked)).toMatchObject({
                export_types: ['metadata', 'lpm', 'images', 'instrument_config', 'ctd'],
                ecotaxa_exclude_not_living: false,
            });
        });
    });
});
