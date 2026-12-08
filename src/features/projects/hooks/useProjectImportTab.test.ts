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
} from '../api/projects.api';
import { useProjectImportTab, RAW_SAMPLES_REFRESH_MS } from './useProjectImportTab';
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

describe('useProjectImportTab', () => {
    beforeEach(() => {
        vi.clearAllMocks();

        mockedGetProjectById.mockResolvedValue({
            project_id: 77,
            project_title: 'Project',
            project_acronym: 'PRJ',
            instrument_model: 'UVP5HD',
            ecotaxa_project_id: 123,
            ecotaxa_project_name: 'EcoTaxa Project',
            root_folder_path: '/data/project_77',
        });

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
            await result.current.confirmAndExecuteRawImport();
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
            await result.current.confirmAndExecuteRawImport();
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
            await result.current.confirmAndExecuteRawImport();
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
});
