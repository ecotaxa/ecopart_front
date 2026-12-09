import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';

vi.mock('../api/projects.api', () => ({
    getProjectById: vi.fn(),
    getImportableRawSamples: vi.fn(),
    getImportableEcoTaxaSamples: vi.fn(),
    getImportableCtdSamples: vi.fn(),
    importRawSamples: vi.fn(),
    importEcoTaxaSamples: vi.fn(),
    importProjectCtdSamples: vi.fn(),
    previewSamplesQcGraphs: vi.fn(),
}));

import {
    getProjectById,
    getImportableRawSamples,
    getImportableEcoTaxaSamples,
    getImportableCtdSamples,
    importRawSamples,
    importEcoTaxaSamples,
    importProjectCtdSamples,
    previewSamplesQcGraphs,
    type SampleQcGraphs,
} from '../api/projects.api';
import { useProjectImportTab, RAW_SAMPLES_REFRESH_MS } from './useProjectImportTab';
import { QC_LOOK_AHEAD_LIMIT } from '../utils/qcReview';
import { ApiError } from '@/shared/api/http';
import { renderHookWithProviders } from '@/test/utils';

const mockedGetProjectById = vi.mocked(getProjectById);
const mockedGetImportableRawSamples = vi.mocked(getImportableRawSamples);
const mockedGetImportableEcoTaxaSamples = vi.mocked(getImportableEcoTaxaSamples);
const mockedGetImportableCtdSamples = vi.mocked(getImportableCtdSamples);
const mockedImportRawSamples = vi.mocked(importRawSamples);
const mockedImportEcoTaxaSamples = vi.mocked(importEcoTaxaSamples);
const mockedImportProjectCtdSamples = vi.mocked(importProjectCtdSamples);
const mockedPreviewSamplesQcGraphs = vi.mocked(previewSamplesQcGraphs);

const PROJECT: Awaited<ReturnType<typeof getProjectById>> = {
    project_id: 77,
    project_title: 'Project',
    project_acronym: 'PRJ',
    instrument_model: 'UVP5HD',
    ecotaxa_project_id: 123,
    ecotaxa_project_name: 'EcoTaxa Project',
    root_folder_path: '/data/project_77',
};

// The hook only looks at the sample name of a preview: the graphs themselves are left empty.
const qcGraphs = (name: string): SampleQcGraphs => ({
    sample_id: null,
    sample_name: name,
    instrument_model: 'UVP5HD',
    depth_unit: 'm',
    visual_qc_status_label: 'NOT_IMPORTED',
    image_depth_profile: { points: [], filter_first_image: null, filter_last_image: null, total_images: 0, selected_images: 0 },
    imaged_volume_profile: { suggested_scale: 'linear', series: [] },
    particle_lpm_profile: { suggested_scale: 'log', series: [] },
    black_profile: null,
    image_filtering: { first_image: null, last_image: null, last_image_used: null, removed_images: { count: 0, percent: 0 } },
});

const sampleList = (count: number, from = 1) => Array.from({ length: count }, (_, i) => `s${from + i}`);

// Lets every pending promise chain settle inside act, so that the state an answer sets is rendered
// and the request the next effect starts is already made when this returns.
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

interface PendingPreview {
    name: string;
    answer: () => Promise<void>;
    fail: (error: unknown) => Promise<void>;
}

// Previews answered by hand: records every sample asked for, in order, and how many requests were in
// flight at once.
const controlPreviews = () => {
    const requested: string[] = [];
    const pending: PendingPreview[] = [];
    let maxInFlight = 0;
    mockedPreviewSamplesQcGraphs.mockImplementation((_projectId, names) => {
        requested.push(...names);
        return new Promise((resolve, reject) => {
            const settle = async (outcome: () => void) => {
                pending.splice(pending.indexOf(entry), 1);
                outcome();
                await flush();
            };
            const entry: PendingPreview = {
                name: names[0],
                answer: () => settle(() => resolve(names.map(qcGraphs))),
                fail: (error) => settle(() => reject(error)),
            };
            pending.push(entry);
            maxInFlight = Math.max(maxInFlight, pending.length);
        });
    });
    const answerNext = async (count = 1) => {
        for (let i = 0; i < count && pending.length > 0; i++) await pending[0].answer();
    };
    const answerAll = async () => {
        while (pending.length > 0) await pending[0].answer();
    };
    return { requested, pending, answerNext, answerAll, maxInFlight: () => maxInFlight };
};

describe('useProjectImportTab', () => {
    beforeEach(() => {
        vi.clearAllMocks();

        mockedGetProjectById.mockResolvedValue(PROJECT);

        mockedGetImportableRawSamples.mockResolvedValue([
            { sample_name: 'raw-1' },
            { sample_name: 'raw-2' },
        ]);

        mockedGetImportableEcoTaxaSamples.mockResolvedValue([
            {
                sample_id: 1,
                sample_name: 'eco-1',
                tsv_file_name: 'eco-1.tsv',
                local_folder_tsv_path: '/tmp/eco-1.tsv',
                images: 10,
            },
            {
                sample_id: 2,
                sample_name: 'eco-2',
                tsv_file_name: 'eco-2.tsv',
                local_folder_tsv_path: '/tmp/eco-2.tsv',
                images: 8,
            },
        ]);

        mockedGetImportableCtdSamples.mockResolvedValue([
            { sample_name: 'ctd-1', file_extension: 'ctd' },
            { sample_name: 'ctd-2', file_extension: 'ctd' }
        ]);

        mockedImportRawSamples.mockResolvedValue({ success: true, task_import_samples: 42 });
        mockedImportEcoTaxaSamples.mockResolvedValue({ success: true });
        mockedImportProjectCtdSamples.mockResolvedValue({ task_id: 99, task_status: 'PENDING', task_type: 'IMPORT' });
        mockedPreviewSamplesQcGraphs.mockResolvedValue([]);
    });

    // TC-N6: Hook-level raw import success and cleanup
    it('TC-N6: imports selected raw samples and clears importing/selection on success', async () => {
        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingRaw).toBe(false);
            expect(result.current.loadingEcoTaxa).toBe(false);
        });

        act(() => {
            result.current.setSelectedRawSamples({ type: 'include', ids: new Set(['raw-1']) });
        });

        await waitFor(() => {
            expect(result.current.rawSelectionCount).toBe(1);
        });

        await act(async () => {
            await result.current.handlePreImportRawSamples(false);
        });

        expect(result.current.isQcModalOpen).toBe(true);

        await act(async () => {
            await result.current.confirmAndExecuteRawImport('none');
        });

        expect(mockedImportRawSamples).toHaveBeenCalledWith(77, {
            samples: ['raw-1'],
            validated_samples: [],
            backup_project: true,
            backup_project_skip_already_imported: true,
        });
        expect(result.current.selectedRawSamples.ids.size).toBe(0);
        expect(result.current.isImporting).toBe(false);
    });

    // TC-N7: Hook-level EcoTaxa import error handling
    it('TC-N7: maps selected EcoTaxa sample_id to sample_name and clears importing on error', async () => {
        mockedImportEcoTaxaSamples.mockRejectedValueOnce(new Error('import failed'));

        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingRaw).toBe(false);
            expect(result.current.loadingEcoTaxa).toBe(false);
        });

        act(() => {
            result.current.setSelectedEcoTaxaSamples({ type: 'include', ids: new Set([2]) });
        });

        await waitFor(() => {
            expect(result.current.selectedEcoTaxaSamples.ids.size).toBe(1);
        });

        await act(async () => {
            await result.current.handleImportEcoTaxaSamples(false);
        });

        expect(mockedImportEcoTaxaSamples).toHaveBeenCalledWith(77, {
            samples: ['eco-2'],
            backup_project: true,
            backup_project_skip_already_imported: true,
        });
        expect(result.current.isImporting).toBe(false);
        expect(result.current.selectedEcoTaxaSamples.ids.size).toBe(1);
        expect(result.current.snackbar.open).toBe(true);
        expect(result.current.snackbar.severity).toBe('error');
    });

    // TC-N8: Hook-level empty raw import action guard
    it('TC-N8: keeps selection unchanged when there are no raw samples to import', async () => {
        mockedGetImportableRawSamples.mockResolvedValue([]);

        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingRaw).toBe(false);
        });

        act(() => {
            result.current.handlePreImportRawSamples(false);
        });

        expect(result.current.isQcModalOpen).toBe(false);
        expect(result.current.snackbar.open).toBe(true);
        expect(result.current.snackbar.severity).toBe('warning');
    });

    // TC-N9: Hook-level EcoTaxa import supports exclude selection mode
    it('TC-N9: imports EcoTaxa samples using exclude selection mode', async () => {
        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingEcoTaxa).toBe(false);
        });

        // Exclude sample_id=2 so only eco-1 should be imported
        act(() => {
            result.current.setSelectedEcoTaxaSamples({ type: 'exclude', ids: new Set([2]) });
        });

        await waitFor(() => {
            expect(result.current.selectedEcoTaxaSamples.type).toBe('exclude');
        });

        await act(async () => {
            await result.current.handleImportEcoTaxaSamples(false);
        });

        expect(mockedImportEcoTaxaSamples).toHaveBeenCalledWith(77, {
            samples: ['eco-1'],
            backup_project: true,
            backup_project_skip_already_imported: true,
        });
        expect(result.current.selectedEcoTaxaSamples.ids.size).toBe(0);
        expect(result.current.snackbar.open).toBe(true);
        expect(result.current.snackbar.severity).toBe('success');
    });

    // TC-N10: Hook-level raw import all with backup options + snackbar close
    it('TC-N10: imports all raw samples with backup options and closes snackbar', async () => {
        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingRaw).toBe(false);
        });

        act(() => {
            result.current.setEnableAutoBackup(true);
            result.current.setSkipAlreadyImported(false);
        });

        await act(async () => {
            await result.current.handlePreImportRawSamples(true);
        });

        expect(result.current.isQcModalOpen).toBe(true);

        await act(async () => {
            await result.current.confirmAndExecuteRawImport('none');
        });

        expect(mockedImportRawSamples).toHaveBeenCalledWith(77, {
            samples: ['raw-1', 'raw-2'],
            validated_samples: [],
            backup_project: true,
            backup_project_skip_already_imported: false,
        });

        expect(result.current.snackbar.open).toBe(true);
        act(() => {
            result.current.closeSnackbar();
        });
        expect(result.current.snackbar.open).toBe(false);
    });

    // TC-N11: Hook-level initialization fallback when project fetch fails
    it('TC-N11: sets error root path when project loading fails', async () => {
        mockedGetProjectById.mockRejectedValueOnce(new Error('init failed'));

        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.rootFolderPath).toBe('Error loading data');
        });

        expect(result.current.hasEcoTaxaProject).toBe(false);
    });

    // TC-N12: Hook-level EcoTaxa import-all guard when there is no sample
    it('TC-N12: shows warning and skips API call when importing all EcoTaxa samples with empty list', async () => {
        mockedGetImportableEcoTaxaSamples.mockResolvedValueOnce([]);

        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingEcoTaxa).toBe(false);
        });

        await act(async () => {
            await result.current.handleImportEcoTaxaSamples(true);
        });

        expect(mockedImportEcoTaxaSamples).not.toHaveBeenCalled();
        expect(result.current.snackbar.open).toBe(true);
        expect(result.current.snackbar.severity).toBe('warning');
        expect(result.current.snackbar.message).toBe('No samples to import.');
    });

    // TC-N13: Hook-level CTD import success
    it('TC-N13: imports selected CTD samples and clears selection on success', async () => {
        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingCtd).toBe(false);
        });

        act(() => {
            result.current.setSelectedCtdSamples({ type: 'include', ids: new Set(['ctd-1']) });
        });

        await act(async () => {
            await result.current.handleImportCtdSamples(false);
        });

        expect(mockedImportProjectCtdSamples).toHaveBeenCalledWith(77, {
            samples: ['ctd-1'],
        });
        expect(result.current.selectedCtdSamples.ids.size).toBe(0);
        expect(result.current.isImporting).toBe(false);
        expect(result.current.snackbar.open).toBe(true);
    });

    // TC-N14: a listing the server gateway gave up on is explained, and RETRY lists again
    it('TC-N14: explains a gateway timeout of the raw listing and lists again on retry', async () => {
        mockedGetImportableRawSamples.mockRejectedValueOnce(new ApiError(504, []));

        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingRaw).toBe(false);
        });
        expect(result.current.rawSamples).toEqual([]);
        expect(result.current.rawError).toMatch(/took too long to list the samples \(HTTP 504\)/);
        expect(result.current.rawError).toMatch(/retry/i);
        // The other lists are not affected.
        await waitFor(() => {
            expect(result.current.ctdSamples).toHaveLength(2);
        });
        expect(result.current.ctdError).toBeNull();

        act(() => {
            result.current.retryRawSamples();
        });

        await waitFor(() => {
            expect(result.current.rawSamples).toHaveLength(2);
        });
        expect(result.current.rawError).toBeNull();
        expect(mockedGetImportableRawSamples).toHaveBeenCalledTimes(2);
    });

    // TC-N15: any other listing failure keeps the server's own message
    it('TC-N15: keeps the server message of another listing failure', async () => {
        mockedGetImportableCtdSamples.mockRejectedValueOnce(new ApiError(500, ['Cannot list importable CTD samples']));

        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.loadingCtd).toBe(false);
        });
        expect(result.current.ctdError).toBe('Cannot list importable CTD samples');
        expect(result.current.rawError).toBeNull();
    });

    // TC-N16: the import is queued even when the listing that follows it times out
    it('TC-N16: a listing failing after a queued import is not reported as a failed import', async () => {
        const { result } = renderHookWithProviders(() => useProjectImportTab(77));

        await waitFor(() => {
            expect(result.current.rawSamples).toHaveLength(2);
        });

        mockedGetImportableRawSamples.mockRejectedValueOnce(new ApiError(504, []));

        await act(async () => {
            await result.current.handlePreImportRawSamples(true);
        });
        await act(async () => {
            await result.current.confirmAndExecuteRawImport('none');
        });

        expect(mockedImportRawSamples).toHaveBeenCalledTimes(1);
        await waitFor(() => {
            expect(result.current.rawError).toMatch(/HTTP 504/);
        });
        expect(result.current.snackbar.severity).toBe('success');
        expect(result.current.isImporting).toBe(false);
    });

    // TC-N19: the listing after an import is not awaited, so two of the same list can overlap
    it('TC-N19: only the last of two overlapping listings is shown and ends the loading', async () => {
        type CtdList = Awaited<ReturnType<typeof getImportableCtdSamples>>;
        const deferred = () => {
            let resolve!: (samples: CtdList) => void;
            const promise = new Promise<CtdList>((settle) => { resolve = settle; });
            return { promise, resolve };
        };
        const importTwice = async () => {
            await act(async () => {
                await result.current.handleImportCtdSamples(true);
            });
            await act(async () => {
                await result.current.handleImportCtdSamples(true);
            });
        };

        const { result } = renderHookWithProviders(() => useProjectImportTab(77));
        await waitFor(() => {
            expect(result.current.ctdSamples).toHaveLength(2);
        });

        // The older answer arrives last: it is dropped.
        const older = deferred();
        const newer = deferred();
        mockedGetImportableCtdSamples.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
        await importTwice();
        await act(async () => {
            newer.resolve([{ sample_name: 'ctd-new', file_extension: 'ctd' }]);
        });
        await act(async () => {
            older.resolve([{ sample_name: 'ctd-old', file_extension: 'ctd' }]);
        });
        expect(result.current.ctdSamples.map((sample) => sample.sample_name)).toEqual(['ctd-new']);
        expect(result.current.loadingCtd).toBe(false);

        // The older answer arrives first: the list keeps loading until the last one.
        const first = deferred();
        const last = deferred();
        mockedGetImportableCtdSamples.mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise);
        await importTwice();
        await act(async () => {
            first.resolve([{ sample_name: 'ctd-first', file_extension: 'ctd' }]);
        });
        expect(result.current.loadingCtd).toBe(true);
        expect(result.current.ctdSamples.map((sample) => sample.sample_name)).toEqual(['ctd-new']);
        await act(async () => {
            last.resolve([{ sample_name: 'ctd-last', file_extension: 'ctd' }]);
        });
        expect(result.current.ctdSamples.map((sample) => sample.sample_name)).toEqual(['ctd-last']);
        expect(result.current.loadingCtd).toBe(false);
        expect(mockedImportProjectCtdSamples).toHaveBeenCalledTimes(4);
    });

    // TC-N20: the back answers before it has checked and counted every sample, the list is asked again until it has
    it('TC-N20: asks the raw list again until every sample is checked and counted', async () => {
        vi.useFakeTimers();
        try {
            mockedGetImportableRawSamples
                .mockResolvedValueOnce([{ sample_name: 'raw-1', qc_lvl1: true, vignette_number: 12 }, { sample_name: 'raw-2', qc_lvl1: null, vignette_number: null }])
                .mockRejectedValueOnce(new ApiError(504, []))
                // Checked, not counted yet: still asked again.
                .mockResolvedValueOnce([{ sample_name: 'raw-1', qc_lvl1: true, vignette_number: 12 }, { sample_name: 'raw-2', qc_lvl1: true, vignette_number: null }])
                .mockResolvedValueOnce([{ sample_name: 'raw-1', qc_lvl1: true, vignette_number: 12 }, { sample_name: 'raw-2', qc_lvl1: true, vignette_number: 0 }]);
            const refresh = () => act(async () => {
                await vi.advanceTimersByTimeAsync(RAW_SAMPLES_REFRESH_MS);
            });

            const { result } = renderHookWithProviders(() => useProjectImportTab(77));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(0);
            });
            expect(result.current.rawSamples.map((sample) => sample.vignette_number)).toEqual([12, null]);
            expect(result.current.rawSamplesBeingChecked).toBe(true);
            expect(mockedGetImportableRawSamples).toHaveBeenCalledTimes(1);

            // A failed attempt keeps the rows, without error nor loading state, and is tried again.
            await refresh();
            expect(mockedGetImportableRawSamples).toHaveBeenCalledTimes(2);
            expect(result.current.rawSamples).toHaveLength(2);
            expect(result.current.rawError).toBeNull();
            expect(result.current.loadingRaw).toBe(false);

            await refresh();
            expect(result.current.rawSamplesBeingChecked).toBe(false);
            expect(result.current.rawSamples.map((sample) => sample.vignette_number)).toEqual([12, null]);

            await refresh();
            expect(result.current.rawSamples.map((sample) => sample.vignette_number)).toEqual([12, 0]);

            // Nothing is left to read: the list is not asked any more.
            await refresh();
            await refresh();
            expect(mockedGetImportableRawSamples).toHaveBeenCalledTimes(4);
        } finally {
            vi.useRealTimers();
        }
    });

    describe('QC review', () => {
        // IMPORT ALL on a raw list of `names`, once the list (and, unless told otherwise, the project) loaded.
        const openReview = async (
            names: string[],
            { instrumentModel = 'UVP5HD', projectLoaded = true }: { instrumentModel?: string; projectLoaded?: boolean } = {},
        ) => {
            if (projectLoaded) mockedGetProjectById.mockResolvedValue({ ...PROJECT, instrument_model: instrumentModel });
            else mockedGetProjectById.mockReturnValue(new Promise(() => {}));
            mockedGetImportableRawSamples.mockResolvedValue(names.map((sample_name) => ({ sample_name })));
            const hook = renderHookWithProviders(() => useProjectImportTab(77));
            await waitFor(() => {
                expect(hook.result.current.rawSamples).toHaveLength(names.length);
                if (projectLoaded) expect(hook.result.current.rootFolderPath).toBe('/data/project_77');
            });
            act(() => {
                hook.result.current.handlePreImportRawSamples(true);
            });
            return hook;
        };

        it.each([
            ['UVP5HD', 25, 10, 3],
            ['UVP6LP', 25, 20, 2],
            ['UVP6HF', 201, 50, 5],
            ['UVP6HF', 200, 20, 10],
            ['UVP5HD', 12, 'all', 1],
            ['UVP6LP', 12, 'all', 1],
        ] as const)('TC-QCH1: a review of %s with %i samples opens with pages of %s', async (instrumentModel, count, pageSize, pageCount) => {
            controlPreviews();
            const { result } = await openReview(sampleList(count), { instrumentModel });

            expect(result.current.qcPageSize).toBe(pageSize);
            expect(result.current.qcPageCount).toBe(pageCount);
            expect(result.current.qcPage).toBe(0);
            expect(result.current.qcPageNames).toEqual(sampleList(pageSize === 'all' ? count : pageSize));
        });

        it('TC-QCH1b: a review opened before the project has loaded takes the default of an unknown instrument', async () => {
            controlPreviews();
            const { result } = await openReview(sampleList(25), { projectLoaded: false });

            expect(result.current.rootFolderPath).toBe('Loading...');
            expect(result.current.qcPageSize).toBe(10);
        });

        it('TC-QCH2: asks the graphs one sample at a time, in list order, past the next page down to the last sample', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(25));

            expect(previews.requested).toEqual(['s1']);
            await flush();
            expect(previews.requested).toEqual(['s1']);
            expect(result.current.qcSamples).toEqual({ s1: { status: 'loading' } });

            await previews.answerNext();
            expect(previews.requested).toEqual(['s1', 's2']);
            expect(result.current.qcSamples.s1.status).toBe('done');

            await previews.answerAll();
            expect(previews.requested).toEqual(sampleList(25));
            expect(previews.maxInFlight()).toBe(1);
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledTimes(25);
            mockedPreviewSamplesQcGraphs.mock.calls.forEach(([projectId, names]) => {
                expect(projectId).toBe(77);
                expect(names).toHaveLength(1);
            });
            expect(sampleList(25).every((name) => result.current.qcSamples[name]?.status === 'done')).toBe(true);

            await flush();
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledTimes(25);
        });

        it('TC-QCH3: keeps the graphs computed earlier when the operator goes to a far page and back', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(25));

            // Page 1 computed, s11 in flight.
            await previews.answerNext(10);
            expect(previews.requested).toEqual(sampleList(11));

            act(() => result.current.setQcPage(2));
            await previews.answerNext(6);
            // Then the look-ahead goes on from the start of the list: s12 is in flight.
            expect(previews.requested).toEqual([...sampleList(11), ...sampleList(5, 21), 's12']);

            act(() => result.current.setQcPage(0));
            await flush();
            expect(sampleList(10).every((name) => result.current.qcSamples[name]?.status === 'done')).toBe(true);
            expect(result.current.qcSamples.s21.status).toBe('done');

            await previews.answerAll();
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledTimes(25);
            expect(new Set(previews.requested).size).toBe(25);
            expect(sampleList(25).every((name) => result.current.qcSamples[name]?.status === 'done')).toBe(true);
        });

        it('TC-QCH4: a later page is asked for first, then the pages after it, then the ones before from the start', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(35));

            act(() => result.current.setQcPage(2));
            await previews.answerAll();

            expect(previews.requested).toEqual(['s1', ...sampleList(10, 21), ...sampleList(5, 31), ...sampleList(19, 2)]);
            expect(previews.maxInFlight()).toBe(1);
        });

        it('TC-QCH5: the samples reported visible are asked for first, and the same names again change nothing', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(12));
            expect(result.current.qcPageSize).toBe('all');
            const setVisible = result.current.setQcVisibleNames;

            // renderHook updates result.current only when a render is committed: the same object
            // means the state kept its identity and the dialog was not rendered again.
            act(() => result.current.setQcVisibleNames(['s8', 's9']));
            const afterReport = result.current;
            act(() => result.current.setQcVisibleNames(['s8', 's9']));
            expect(result.current).toBe(afterReport);

            await previews.answerAll();
            expect(previews.requested).toEqual(['s1', 's8', 's9', 's10', 's11', 's12', 's2', 's3', 's4', 's5', 's6', 's7']);
            expect(result.current.setQcVisibleNames).toBe(setVisible);
        });

        it('TC-QCH5b: visible names left from another page are ignored, the page shown is asked for from its top', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(25));

            act(() => result.current.setQcVisibleNames(['s3', 's4']));
            act(() => result.current.setQcPage(1));
            await previews.answerNext(3);

            expect(previews.requested).toEqual(['s1', 's11', 's12', 's13']);
        });

        it('TC-QCH6: a new page size shows the page holding the sample the operator is looking at', async () => {
            controlPreviews();
            const { result } = await openReview(sampleList(25));
            const setSize = (size: Parameters<typeof result.current.setQcPageSize>[0]) =>
                act(() => result.current.setQcPageSize(size));

            // Nothing reported visible: the first sample of the page shown (s11) stays on screen.
            act(() => result.current.setQcPage(1));
            setSize(5);
            expect(result.current.qcPageSize).toBe(5);
            expect(result.current.qcPage).toBe(2);
            expect(result.current.qcPageNames).toEqual(sampleList(5, 11));

            act(() => result.current.setQcVisibleNames(['s13', 's14']));
            setSize(20);
            expect(result.current.qcPage).toBe(0);
            expect(result.current.qcPageNames).toContain('s13');

            act(() => result.current.setQcVisibleNames(['s17', 's18']));
            setSize(5);
            expect(result.current.qcPage).toBe(3);
            expect(result.current.qcPageNames).toEqual(sampleList(5, 16));

            setSize('all');
            expect(result.current.qcPage).toBe(0);
            expect(result.current.qcPageCount).toBe(1);
            expect(result.current.qcPageNames).toEqual(sampleList(25));

            act(() => result.current.setQcVisibleNames(['s23', 's24']));
            setSize(10);
            expect(result.current.qcPage).toBe(2);
            expect(result.current.qcPageNames).toEqual(sampleList(5, 21));

            // s3 is not on the page shown: the first sample of the page (s21) is the one kept.
            act(() => result.current.setQcVisibleNames(['s3']));
            setSize(5);
            expect(result.current.qcPage).toBe(4);
            expect(result.current.qcPageNames).toEqual(sampleList(5, 21));
        });

        it('TC-QCH7: the three imports validate the reviewed samples with graphs, all of them, or none', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(4));

            await previews.answerNext();
            await previews.pending[0].fail(new Error('read failure'));
            await previews.answerAll();
            expect(result.current.qcSamples.s2.status).toBe('error');

            // s4 is not reviewed; s2 was, but only its error was on screen.
            act(() => result.current.markQcSamplesReviewed(['s1', 's2', 's3']));

            for (const validation of ['reviewed', 'all', 'none'] as const) {
                await act(async () => {
                    await result.current.confirmAndExecuteRawImport(validation);
                });
            }

            const sent = mockedImportRawSamples.mock.calls.map(([, payload]) => payload);
            expect(sent.map((payload) => payload.samples)).toEqual([sampleList(4), sampleList(4), sampleList(4)]);
            expect(sent.map((payload) => payload.validated_samples)).toEqual([['s1', 's3'], sampleList(4), []]);
            expect(result.current.isQcModalOpen).toBe(false);
        });

        it('TC-QCH11: a sample kept pending is validated by no import, and a new review forgets the choice', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(4));
            await previews.answerAll();

            act(() => result.current.markQcSamplesReviewed(['s1', 's2', 's3']));
            act(() => result.current.keepQcSamplePending('s2', true));
            act(() => result.current.keepQcSamplePending('s4', true));
            expect([...result.current.qcKeptPendingNames]).toEqual(['s2', 's4']);
            // The same choice again keeps the same set: the cards are not rendered for nothing.
            const kept = result.current.qcKeptPendingNames;
            act(() => result.current.keepQcSamplePending('s2', true));
            expect(result.current.qcKeptPendingNames).toBe(kept);
            // UNDO on s4.
            act(() => result.current.keepQcSamplePending('s4', false));
            expect([...result.current.qcKeptPendingNames]).toEqual(['s2']);

            for (const validation of ['reviewed', 'all', 'none'] as const) {
                await act(async () => {
                    await result.current.confirmAndExecuteRawImport(validation);
                });
            }
            const sent = mockedImportRawSamples.mock.calls.map(([, payload]) => payload);
            expect(sent.map((payload) => payload.samples)).toEqual([sampleList(4), sampleList(4), sampleList(4)]);
            expect(sent.map((payload) => payload.validated_samples)).toEqual([['s1', 's3'], ['s1', 's3', 's4'], []]);

            act(() => {
                result.current.handlePreImportRawSamples(true);
            });
            expect(result.current.qcKeptPendingNames.size).toBe(0);
        });

        it('TC-QCH8: closing the dialog stops the requests, and a new review starts from scratch', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(25));
            await previews.answerNext(2);
            act(() => {
                result.current.setQcPage(2);
                result.current.setQcPageSize(5);
                result.current.setQcVisibleNames(['s23']);
                result.current.markQcSamplesReviewed(['s1', 's2']);
            });

            act(() => result.current.setIsQcModalOpen(false));
            await previews.answerAll();
            await flush();
            expect(previews.requested).toEqual(['s1', 's2', 's3']);

            act(() => result.current.setSelectedRawSamples({ type: 'include', ids: new Set(sampleList(12)) }));
            act(() => result.current.handlePreImportRawSamples(false));

            expect(result.current.isQcModalOpen).toBe(true);
            expect(result.current.qcSampleNames).toEqual(sampleList(12));
            expect(result.current.qcPageSize).toBe('all');
            expect(result.current.qcPage).toBe(0);
            expect(result.current.qcReviewedNames.size).toBe(0);
            expect(result.current.qcSamples).toEqual({ s1: { status: 'loading' } });
            expect(previews.requested).toEqual(['s1', 's2', 's3', 's1']);

            await previews.answerAll();
            expect(previews.requested).toEqual(['s1', 's2', 's3', ...sampleList(12)]);
        });

        it('TC-QCH9: an answer for the previous review is dropped', async () => {
            const previews = controlPreviews();
            const { result } = await openReview(sampleList(3));
            const previousReviewRequest = previews.pending[0];

            act(() => result.current.handlePreImportRawSamples(true));
            expect(previews.requested).toEqual(['s1', 's1']);

            await previousReviewRequest.answer();
            expect(result.current.qcSamples).toEqual({ s1: { status: 'loading' } });
            expect(previews.requested).toEqual(['s1', 's1']);

            await previews.answerAll();
            expect(previews.requested).toEqual(['s1', 's1', 's2', 's3']);
            expect(sampleList(3).every((name) => result.current.qcSamples[name]?.status === 'done')).toBe(true);
        });

        it('TC-QCH10: the look-ahead pauses at the limit of samples not reviewed yet and resumes as they are reviewed', async () => {
            const count = QC_LOOK_AHEAD_LIMIT + 5;
            const asked = () => mockedPreviewSamplesQcGraphs.mock.calls.length;
            // Answered at once: the requests chain on their own while waitFor polls.
            mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => names.map(qcGraphs));
            const { result } = await openReview(sampleList(count), { instrumentModel: 'UVP6HF' });
            expect(result.current.qcPageSize).toBe(50);

            await waitFor(() => expect(asked()).toBe(QC_LOOK_AHEAD_LIMIT), { timeout: 20000 });
            await flush();
            expect(asked()).toBe(QC_LOOK_AHEAD_LIMIT);
            expect(Object.keys(result.current.qcSamples)).toEqual(sampleList(QC_LOOK_AHEAD_LIMIT));

            act(() => result.current.markQcSamplesReviewed(['s1', 's2', 's3']));
            await waitFor(() => expect(asked()).toBe(QC_LOOK_AHEAD_LIMIT + 3), { timeout: 5000 });
            await flush();
            expect(asked()).toBe(QC_LOOK_AHEAD_LIMIT + 3);
            expect(Object.keys(result.current.qcSamples)).toEqual(sampleList(QC_LOOK_AHEAD_LIMIT + 3));

            // The last page is on screen: its samples are asked for although the look-ahead is paused.
            act(() => result.current.setQcPage(result.current.qcPageCount - 1));
            await waitFor(() => expect(asked()).toBe(count), { timeout: 5000 });
            expect(sampleList(count).every((name) => result.current.qcSamples[name]?.status === 'done')).toBe(true);
            expect(new Set(mockedPreviewSamplesQcGraphs.mock.calls.map(([, names]) => names[0])).size).toBe(count);
        }, 30000);
    });
});
