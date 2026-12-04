import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Mocks API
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
    previewSamplesQcGraphs,
    type SampleQcGraphs,
} from '../api/projects.api';

import { chunkQcPages, DEFAULT_QC_PAGE_SIZE, getQcPageSize, useProjectImportTab } from '../hooks/useProjectImportTab';
import { ProjectImportTab } from './ProjectImportTab';
import { renderHookWithProviders, renderWithRouter } from '@/test/utils';
import { ApiError } from '@/shared/api/http';

const mockedGetProjectById = vi.mocked(getProjectById);
const mockedGetImportableRawSamples = vi.mocked(getImportableRawSamples);
const mockedGetImportableEcoTaxaSamples = vi.mocked(getImportableEcoTaxaSamples);
const mockedGetImportableCtdSamples = vi.mocked(getImportableCtdSamples);
const mockedImportRawSamples = vi.mocked(importRawSamples);
const mockedPreviewSamplesQcGraphs = vi.mocked(previewSamplesQcGraphs);

// Minimal QC-graphs payload for a not-yet-imported sample (shape from ecopart_back).
const mockQcGraphs = (name: string): SampleQcGraphs => ({
    sample_id: null,
    sample_name: name,
    instrument_model: 'UVP5HD',
    depth_unit: 'm',
    visual_qc_status_label: 'NOT_IMPORTED',
    image_depth_profile: {
        points: [
            { image_index: 0, image_id: '10', depth_m: 5, is_selected: true },
            { image_index: 1, image_id: '11', depth_m: 10, is_selected: true },
        ],
        filter_first_image: '10',
        filter_last_image: '11',
        total_images: 2,
        selected_images: 2,
    },
    imaged_volume_profile: {
        bin_size_m: 1,
        suggested_scale: 'linear',
        series: [{ label: 'imaged volume', unit: 'L', points: [{ depth_m: 5, value: 1 }, { depth_m: 10, value: 2 }] }],
    },
    particle_lpm_profile: {
        bin_size_m: 1,
        suggested_scale: 'log',
        series: [
            { label: '1 px', unit: 'count', points: [{ depth_m: 5, value: 3 }] },
            { label: '2 px', unit: 'count', points: [{ depth_m: 5, value: 1 }] },
            { label: '3 px', unit: 'count', points: [{ depth_m: 5, value: 0 }] },
        ],
    },
    black_profile: null,
    image_filtering: {
        first_image: '10',
        last_image: '99999',
        last_image_used: '11',
        removed_images: { count: 0, percent: 0 },
    },
});

/**
 * JSDOM has no layout: every element reports scrollHeight/clientHeight = 0, so the QC dialog would
 * always look "already scrolled to the bottom". Fake a scrollable box for the tests that exercise
 * the review gate, and restore the real (absent) descriptors afterwards.
 */
const stubScrollableLayout = (scrollHeight: number, clientHeight: number) => {
    const previous = (['scrollHeight', 'clientHeight'] as const).map((prop) => [
        prop,
        Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop),
    ] as const);

    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => clientHeight });

    return () => {
        previous.forEach(([prop, descriptor]) => {
            if (descriptor) Object.defineProperty(HTMLElement.prototype, prop, descriptor);
            else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[prop];
        });
    };
};

describe('I. IMPORT TAB (ProjectImportTab)', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    beforeEach(() => {
        vi.clearAllMocks();
        // The QC review page size comes from .env (default 100): pin it so the pagination tests
        // below stay small whatever the local setting.
        vi.stubEnv('VITE_QC_PAGE_SIZE', '5');

        mockedGetProjectById.mockResolvedValue({
            project_id: 77,
            project_title: 'Project',
            project_acronym: 'PRJ',
            instrument_model: 'UVP5HD',
            ecotaxa_project_name: null,
            root_folder_path: '/data/project_77',
        });

        mockedGetImportableRawSamples.mockResolvedValue([
            { sample_name: 'raw-1', qc_lvl1: true },
            { sample_name: 'raw-2', qc_lvl1: false },
            { sample_name: 'raw-3', qc_lvl1: true },
        ]);

        mockedGetImportableEcoTaxaSamples.mockResolvedValue([]);
        mockedGetImportableCtdSamples.mockResolvedValue([]);
        mockedImportRawSamples.mockResolvedValue({ success: true, task_import_samples: 42 });
        mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => names.map(mockQcGraphs));
    });

    describe('Functional Tests', () => {
        it('TC-N1 - Raw import (pending) success + cleanup (Hook level)', async () => {
            const { result } = renderHookWithProviders(() => useProjectImportTab(77));

            await waitFor(() => {
                expect(result.current.loadingRaw).toBe(false);
            });

            // Select the first sample by its sample_name (row id is sample_name)
            act(() => {
                result.current.setSelectedRawSamples({ type: 'include', ids: new Set(['raw-1']) });
            });

            await waitFor(() => {
                expect(result.current.rawSelectionCount).toBeGreaterThan(0);
            });

            // Opening the QC modal fetches the preview for the selected sample.
            await act(async () => {
                await result.current.handlePreImportRawSamples(false);
            });

            expect(result.current.isQcModalOpen).toBe(true);
            await waitFor(() => expect(result.current.qcSamples['raw-1']?.status).toBe('done'));
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-1']);

            // IMPORT & PENDING → validated_samples is empty.
            await act(async () => {
                await result.current.confirmAndExecuteRawImport(false);
            });

            expect(mockedImportRawSamples).toHaveBeenCalledWith(
                77,
                expect.objectContaining({
                    samples: ['raw-1'],
                    validated_samples: [],
                    backup_project: true,
                    backup_project_skip_already_imported: true,
                })
            );

            // Selection should be reset and import flag cleared after execution
            expect(result.current.selectedRawSamples.ids.size).toBe(0);
            expect(result.current.isImporting).toBe(false);
        });

        it('TC-N1b - IMPORT & VALIDATE sends every reviewed sample as validated (Hook level)', async () => {
            const { result } = renderHookWithProviders(() => useProjectImportTab(77));

            await waitFor(() => expect(result.current.loadingRaw).toBe(false));

            act(() => {
                result.current.setSelectedRawSamples({ type: 'include', ids: new Set(['raw-1', 'raw-3']) });
            });

            await act(async () => {
                await result.current.handlePreImportRawSamples(false);
            });

            await act(async () => {
                await result.current.confirmAndExecuteRawImport(true);
            });

            expect(mockedImportRawSamples).toHaveBeenCalledWith(
                77,
                expect.objectContaining({
                    samples: ['raw-1', 'raw-3'],
                    validated_samples: ['raw-1', 'raw-3'],
                })
            );
        });

        it('TC-N1c - REMOVE FROM IMPORT drops a sample from the working set (Hook level)', async () => {
            const { result } = renderHookWithProviders(() => useProjectImportTab(77));

            await waitFor(() => expect(result.current.loadingRaw).toBe(false));

            act(() => {
                result.current.setSelectedRawSamples({ type: 'include', ids: new Set(['raw-1', 'raw-3']) });
            });

            await act(async () => {
                await result.current.handlePreImportRawSamples(false);
            });

            expect(result.current.qcSampleNames).toEqual(['raw-1', 'raw-3']);

            act(() => {
                result.current.removeQcSample('raw-1');
            });

            expect(result.current.qcSampleNames).toEqual(['raw-3']);
            expect(result.current.qcPageNames).toEqual(['raw-3']);
            expect(result.current.isQcModalOpen).toBe(true);

            // Removing the last sample closes the modal (nothing left to import).
            act(() => {
                result.current.removeQcSample('raw-3');
            });

            expect(result.current.qcSampleNames).toEqual([]);
            expect(result.current.isQcModalOpen).toBe(false);
        });

        it('TC-N1d - partial importability: previews the good samples, keeps the bad one removable (Hook level)', async () => {
            // Each sample is previewed on its own: the not-importable one only fails its own request.
            mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => {
                if (names.includes('raw-2')) throw new Error('Samples not importable: raw-2 (already imported in this project)');
                return names.map(mockQcGraphs);
            });

            const { result } = renderHookWithProviders(() => useProjectImportTab(77));
            await waitFor(() => expect(result.current.loadingRaw).toBe(false));

            act(() => {
                result.current.setSelectedRawSamples({ type: 'include', ids: new Set(['raw-1', 'raw-2']) });
            });

            await act(async () => {
                await result.current.handlePreImportRawSamples(false);
            });

            await waitFor(() => expect(result.current.qcSamples['raw-2']?.status).toBe('notImportable'));
            expect(result.current.qcSamples['raw-1']?.status).toBe('done');
            expect(result.current.qcSampleNames).toEqual(['raw-1', 'raw-2']);

            // Removing the bad sample clears the blocker.
            act(() => {
                result.current.removeQcSample('raw-2');
            });
            expect(result.current.qcSamples['raw-2']).toBeUndefined();
            expect(result.current.qcSampleNames).toEqual(['raw-1']);
        });

        it('TC-N2 - Select All UVP Samples (UI level)', async () => {
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            // Wait for data grid to render
            const grid = await waitFor(
                () => screen.getByRole('grid'),
                { timeout: 10000 }
            );
            expect(grid).toBeInTheDocument();

            // Find and click select all checkbox (use accessible name to avoid brittle index-based selection)
            const selectAllCheckbox = await screen.findByRole('checkbox', { name: /select all/i });
            await user.click(selectAllCheckbox);

            // Verify all items are selected
            expect(await waitFor(
                () => screen.getByText(/2 items selected/i),
                { timeout: 5000 }
            )).toBeInTheDocument();

            // Verify import button becomes enabled
            const importBtn = screen.getByRole('button', { name: /IMPORT SELECTION/i });
            expect(importBtn).not.toBeDisabled();
        }, 15000);

        it('TC-N2b - Select all only selects the samples of the current page (UI level)', async () => {
            // 12 samples, 10 per page: page 1 holds raw-01..raw-10, page 2 raw-11 and raw-12.
            mockedGetImportableRawSamples.mockResolvedValue(
                Array.from({ length: 12 }, (_, i) => ({ sample_name: `raw-${String(i + 1).padStart(2, '0')}`, qc_lvl1: true })),
            );
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await user.click(await screen.findByRole('checkbox', { name: /select all rows on this page/i }));
            expect(await screen.findByText(/^10 items selected$/i)).toBeInTheDocument();

            // Page 2: nothing selected there yet, its header checkbox adds its 2 samples to page 1's.
            await user.click(screen.getByRole('button', { name: /next page/i }));
            const pageTwoSelectAll = await screen.findByRole('checkbox', { name: /^select all rows on this page/i });
            expect(pageTwoSelectAll).not.toBeChecked();
            await user.click(pageTwoSelectAll);
            expect(await screen.findByText(/^12 items selected$/i)).toBeInTheDocument();

            // Unchecking it clears page 2 only.
            await user.click(screen.getByRole('checkbox', { name: /unselect all rows on this page/i }));
            expect(await screen.findByText(/^10 items selected$/i)).toBeInTheDocument();
        }, 15000);

        it('TC-N3a - QC modal renders one card per previewed sample with remove + footer actions', async () => {
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            // Both the UVP and (empty) CTD sections render an "IMPORT ALL" button; the UVP one is the
            // only enabled one here.
            const importAllButtons = await screen.findAllByRole('button', { name: /^IMPORT ALL$/i });
            const rawImportAll = importAllButtons.find((b) => !b.hasAttribute('disabled')) ?? importAllButtons[0];
            await user.click(rawImportAll);

            // Subtitle lists the sample names being imported.
            expect(await screen.findByText(/You are about to import/i)).toBeInTheDocument();

            // One "REMOVE FROM IMPORT" button per previewed sample. raw-2 failed the level-1 QC: the
            // grid refuses to select it and the backend would refuse the whole batch, so IMPORT ALL
            // leaves it out.
            const removeButtons = await screen.findAllByRole('button', { name: /REMOVE FROM IMPORT/i });
            await waitFor(() => expect(document.querySelectorAll('.MuiCircularProgress-root')).toHaveLength(0));
            expect(removeButtons).toHaveLength(2);
            // One request per sample: none of them can outlive the proxy timeout.
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-1']);
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-3']);
            // A single page: no pagination.
            expect(screen.queryByRole('navigation', { name: /QC review pages/i })).not.toBeInTheDocument();

            // The three footer actions from the new mockup.
            expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /CANCEL IMPORT/i })).toBeInTheDocument();
        }, 20000);

        it('TC-N3b - partial importability shows a removable error card and blocks import (UI level)', async () => {
            mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => {
                if (names.includes('raw-3')) throw new Error('Samples not importable: raw-3');
                return names.map(mockQcGraphs);
            });

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const importAllButtons = await screen.findAllByRole('button', { name: /^IMPORT ALL$/i });
            const rawImportAll = importAllButtons.find((b) => !b.hasAttribute('disabled')) ?? importAllButtons[0];
            await user.click(rawImportAll);

            // The not-importable sample is shown with an error, and every sample keeps a remove button.
            expect(await screen.findByText(/not importable/i)).toBeInTheDocument();
            const removeButtons = await screen.findAllByRole('button', { name: /REMOVE FROM IMPORT/i });
            expect(removeButtons).toHaveLength(2); // raw-1 card + raw-3 error card

            // Import is blocked until the bad sample is removed.
            expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).toBeDisabled();
            expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).toBeDisabled();
        }, 20000);

        it('TC-N3d - the catch-all preview failure is explained, not echoed verbatim (UI level)', async () => {
            // "Cannot preview sample QC graphs" is the backend catch-all for any unexpected read
            // failure; on its own it tells the operator nothing, so it must be translated.
            mockedPreviewSamplesQcGraphs.mockRejectedValue(new Error('Cannot preview sample QC graphs'));

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const importAllButtons = await screen.findAllByRole('button', { name: /^IMPORT ALL$/i });
            const rawImportAll = importAllButtons.find((b) => !b.hasAttribute('disabled')) ?? importAllButtons[0];
            await user.click(rawImportAll);

            // One "unavailable" card per sample (raw-1 and raw-3), each explained.
            await waitFor(() => expect(screen.getAllByText(/QC graphs unavailable/i)).toHaveLength(2));
            expect(screen.getAllByText(/raw particle data is most likely missing or unreadable/i)).toHaveLength(2);
            expect(screen.getAllByText(/_Particule\.zip/i)).toHaveLength(2);
            // The raw server string never reaches the operator.
            expect(screen.queryByText(/Cannot preview sample QC graphs/i)).not.toBeInTheDocument();

            // Nothing is flagged as not-importable, so the import stays available; each failed sample
            // can be retried or removed.
            expect(screen.getAllByRole('button', { name: /RETRY/i })).toHaveLength(2);
            expect(screen.getAllByRole('button', { name: /REMOVE FROM IMPORT/i })).toHaveLength(2);
            await waitFor(() => expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).not.toBeDisabled());
            // Without any graph to look at, the samples can't be certified as validated.
            expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).toBeDisabled();
        }, 20000);

        it('TC-N3c - import actions stay disabled until the graphs are scrolled to the bottom (UI level)', async () => {
            const restoreLayout = stubScrollableLayout(4000, 600);
            try {
                const user = userEvent.setup();
                renderWithRouter(<ProjectImportTab projectId={77} />);

                const importAllButtons = await screen.findAllByRole('button', { name: /^IMPORT ALL$/i });
                const rawImportAll = importAllButtons.find((b) => !b.hasAttribute('disabled')) ?? importAllButtons[0];
                await user.click(rawImportAll);

                await screen.findByText(/You are about to import/i);

                // Nothing scrolled yet: both imports locked, with the reason spelled out.
                expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).toBeDisabled();
                expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).toBeDisabled();
                expect(screen.getByText(/Scroll down through every graph/i)).toBeInTheDocument();

                // Cancel is never gated by the review.
                expect(screen.getByRole('button', { name: /CANCEL IMPORT/i })).not.toBeDisabled();

                // Reaching the bottom unlocks them.
                const scroller = document.querySelector('.MuiDialogContent-root') as HTMLElement;
                Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: 3400 });
                fireEvent.scroll(scroller);

                await waitFor(() => {
                    expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).not.toBeDisabled();
                });
                expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).not.toBeDisabled();
                expect(screen.queryByText(/Scroll down through every graph/i)).not.toBeInTheDocument();
            } finally {
                restoreLayout();
            }
        }, 20000);

        it('TC-N17 - a timed-out listing shows why with a RETRY, not "0 samples found" (UI level)', async () => {
            mockedGetImportableRawSamples.mockRejectedValueOnce(new ApiError(504, []));

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const alert = await screen.findByRole('alert');
            expect(alert).toHaveTextContent(/took too long to list the samples \(HTTP 504\)/i);
            // The CTD list loaded fine: only it says there is nothing to import.
            expect(screen.getAllByText('0 samples found.')).toHaveLength(1);

            await user.click(within(alert).getByRole('button', { name: /RETRY/i }));

            expect(await screen.findByText('raw-1')).toBeInTheDocument();
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            expect(mockedGetImportableRawSamples).toHaveBeenCalledTimes(2);
        }, 20000);

        it('TC-N18 - a QC preview cut by the gateway asks for a smaller selection (UI level)', async () => {
            mockedPreviewSamplesQcGraphs.mockRejectedValue(new ApiError(504, []));

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const importAllButtons = await screen.findAllByRole('button', { name: /^IMPORT ALL$/i });
            const rawImportAll = importAllButtons.find((b) => !b.hasAttribute('disabled')) ?? importAllButtons[0];
            await user.click(rawImportAll);

            expect(await screen.findAllByText(/took too long to compute the graphs\. Preview fewer samples at a time/i)).toHaveLength(2);
        }, 20000);

        it('TC-N19 - a long import list is previewed page by page, one sample per request (Hook level)', async () => {
            // 12 samples = 3 pages of 5, 5 and 2.
            const names = Array.from({ length: 12 }, (_, i) => `raw-${String(i + 1).padStart(2, '0')}`);
            mockedGetImportableRawSamples.mockResolvedValue(names.map((sample_name) => ({ sample_name, qc_lvl1: true })));

            const { result } = renderHookWithProviders(() => useProjectImportTab(77));
            await waitFor(() => expect(result.current.loadingRaw).toBe(false));

            act(() => { result.current.handlePreImportRawSamples(true); });

            expect(result.current.qcPageCount).toBe(3);
            expect(result.current.qcPageNames).toEqual(names.slice(0, 5));

            // The page on screen and the next one are fetched, one name per request; page 3 is not.
            await waitFor(() => expect(names.slice(0, 10).every((n) => result.current.qcSamples[n]?.status === 'done')).toBe(true));
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledTimes(10);
            mockedPreviewSamplesQcGraphs.mock.calls.forEach(([, requested]) => expect(requested).toHaveLength(1));
            expect(result.current.qcSamples['raw-11']).toBeUndefined();

            // Showing page 3 fetches it.
            act(() => { result.current.setQcPage(2); });
            expect(result.current.qcPageNames).toEqual(['raw-11', 'raw-12']);
            await waitFor(() => expect(result.current.qcSamples['raw-12']?.status).toBe('done'));

            // One import list for every page.
            await act(async () => { await result.current.confirmAndExecuteRawImport(false); });
            expect(mockedImportRawSamples).toHaveBeenCalledWith(77, expect.objectContaining({ samples: names }));
        });

        it('TC-N20 - only the pages around the one on screen keep their graphs (Hook level)', async () => {
            // 20 samples = 4 pages of 5.
            const names = Array.from({ length: 20 }, (_, i) => `raw-${String(i + 1).padStart(2, '0')}`);
            mockedGetImportableRawSamples.mockResolvedValue(names.map((sample_name) => ({ sample_name, qc_lvl1: true })));

            const { result } = renderHookWithProviders(() => useProjectImportTab(77));
            await waitFor(() => expect(result.current.loadingRaw).toBe(false));

            act(() => { result.current.handlePreImportRawSamples(true); });
            await waitFor(() => expect(result.current.qcSamples['raw-10']?.status).toBe('done'));

            // Page 4 on screen: pages 3 and 4 keep their graphs, pages 1 and 2 drop theirs.
            act(() => { result.current.setQcPage(3); });
            await waitFor(() => expect(result.current.qcSamples['raw-20']?.status).toBe('done'));
            expect(result.current.qcSamples['raw-01']).toBeUndefined();
            expect(result.current.qcSamples['raw-06']).toBeUndefined();

            // Back on page 1: its graphs are fetched again.
            act(() => { result.current.setQcPage(0); });
            await waitFor(() => expect(result.current.qcSamples['raw-01']?.status).toBe('done'));
        });

        it('TC-N21 - every page must be scrolled through before the import (UI level)', async () => {
            const names = Array.from({ length: 7 }, (_, i) => `raw-${i + 1}`);
            mockedGetImportableRawSamples.mockResolvedValue(names.map((sample_name) => ({ sample_name, qc_lvl1: true })));
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const importAllButtons = await screen.findAllByRole('button', { name: /^IMPORT ALL$/i });
            const rawImportAll = importAllButtons.find((b) => !b.hasAttribute('disabled')) ?? importAllButtons[0];
            await user.click(rawImportAll);

            expect(await screen.findByText(/Page 1 of 2 — samples 1 to 5 of 7/i)).toBeInTheDocument();

            // JSDOM has no layout, so each page counts as scrolled once its graphs are there: page 1
            // alone leaves 2 samples to review.
            expect(await screen.findByText(/\(5 of 7 samples reviewed\)/i)).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).toBeDisabled();
            expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).toBeDisabled();

            await user.click(screen.getByRole('button', { name: /go to page 2/i }));
            expect(await screen.findByText(/Page 2 of 2 — samples 6 to 7 of 7/i)).toBeInTheDocument();

            await waitFor(() => expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).not.toBeDisabled());
            await user.click(screen.getByRole('button', { name: /IMPORT & VALIDATE/i }));

            await waitFor(() => expect(mockedImportRawSamples).toHaveBeenCalledWith(
                77,
                expect.objectContaining({ samples: names, validated_samples: names }),
            ));
        }, 30000);

        it('TC-N22 - a sample whose graphs failed can be retried (UI level)', async () => {
            let failRaw1 = true;
            mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => {
                if (names.includes('raw-1') && failRaw1) throw new Error('Request timed out (504)');
                return names.map(mockQcGraphs);
            });

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const importAllButtons = await screen.findAllByRole('button', { name: /^IMPORT ALL$/i });
            const rawImportAll = importAllButtons.find((b) => !b.hasAttribute('disabled')) ?? importAllButtons[0];
            await user.click(rawImportAll);

            // Only raw-1 failed: raw-3 still has its graphs, and validation waits for raw-1.
            expect(await screen.findByText(/QC graphs unavailable/i)).toBeInTheDocument();
            await waitFor(() => expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).not.toBeDisabled());
            expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).toBeDisabled();
            expect(screen.getByText(/1 sample has no QC graphs/i)).toBeInTheDocument();

            failRaw1 = false;
            await user.click(screen.getByRole('button', { name: /RETRY/i }));

            await waitFor(() => expect(screen.queryByText(/QC graphs unavailable/i)).not.toBeInTheDocument());
            await waitFor(() => expect(screen.getByRole('button', { name: /IMPORT & VALIDATE/i })).not.toBeDisabled());
            expect(mockedPreviewSamplesQcGraphs.mock.calls.filter(([, n]) => n[0] === 'raw-1')).toHaveLength(2);
        }, 20000);

        it('TC-N23 - the QC review page size comes from VITE_QC_PAGE_SIZE, 100 by default', () => {
            vi.stubEnv('VITE_QC_PAGE_SIZE', '100');
            expect(getQcPageSize()).toBe(100);
            vi.stubEnv('VITE_QC_PAGE_SIZE', '7');
            expect(chunkQcPages(Array.from({ length: 15 }, (_, i) => `s${i}`)).map((p) => p.length)).toEqual([7, 7, 1]);

            // Unset or not a positive integer: the default.
            for (const value of ['', 'abc', '0', '-3', '2.5']) {
                vi.stubEnv('VITE_QC_PAGE_SIZE', value);
                expect(getQcPageSize()).toBe(DEFAULT_QC_PAGE_SIZE);
            }
            expect(DEFAULT_QC_PAGE_SIZE).toBe(100);
        });

        it('TC-N3 - EcoTaxa Empty State Rendering', async () => {
            renderWithRouter(<ProjectImportTab projectId={77} />);

            // Wait for the warning message to appear
            expect(await waitFor(
                () => screen.getByText(/no ecotaxa project linked/i),
                { timeout: 10000 }
            )).toBeInTheDocument();

            // Verify the import button is disabled when no EcoTaxa project is linked
            const importAllEcoBtn = screen.getByRole('button', { name: /IMPORT ALL IN ECOTAXA/i });
            expect(importAllEcoBtn).toBeDisabled();
        }, 15000);
    });

    describe('Accessibility Tests', () => {
        it('TC-N4 - Keyboard Navigation (DataGrid)', async () => {
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            // Wait for data to load
            const grid = await waitFor(
                () => screen.getByRole('grid'),
                { timeout: 10000 }
            );
            expect(grid).toBeInTheDocument();

            // Find first row checkbox (get all and use first)
            const checkboxes = await screen.findAllByLabelText(/Select row/i);
            const firstRowCheckbox = checkboxes[0];

            // Focus the checkbox directly and use Space to toggle the row selection
            firstRowCheckbox.focus();
            expect(firstRowCheckbox).toHaveFocus();

            // Press space to select and deselect
            await user.keyboard('[Space]');
            expect(firstRowCheckbox).toBeChecked();

            await user.keyboard('[Space]');
            expect(firstRowCheckbox).not.toBeChecked();
        });

        it('TC-N5 - Screen Reader Announcement for Empty States', async () => {
            renderWithRouter(<ProjectImportTab projectId={77} />);

            // Wait for the warning message in the EcoTaxa section
            const emptyStateText = await waitFor(
                () => screen.getByText(/no ecotaxa project linked/i),
                { timeout: 10000 }
            );
            expect(emptyStateText).toBeInTheDocument();

            // Only the UVP grid should remain visible when EcoTaxa is empty.
            // (The warning and the grids land in the same render, but waiting for
            // the grid keeps the assertion independent of the render timing.)
            const grids = await screen.findAllByRole('grid');
            expect(grids).toHaveLength(1);
        }, 15000);
    });
});
