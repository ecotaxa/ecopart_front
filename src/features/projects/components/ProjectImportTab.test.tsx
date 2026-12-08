import { beforeEach, describe, expect, it, vi } from 'vitest';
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

import { useProjectImportTab } from '../hooks/useProjectImportTab';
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
    beforeEach(() => {
        vi.clearAllMocks();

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
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-1']);
            expect(result.current.qcPreviews).toHaveLength(1);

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
            expect(result.current.qcPreviews.map((p) => p.sample_name)).toEqual(['raw-3']);
            expect(result.current.isQcModalOpen).toBe(true);

            // Removing the last sample closes the modal (nothing left to import).
            act(() => {
                result.current.removeQcSample('raw-3');
            });

            expect(result.current.qcSampleNames).toEqual([]);
            expect(result.current.isQcModalOpen).toBe(false);
        });

        it('TC-N1d - partial importability: previews the good samples, keeps the bad one removable (Hook level)', async () => {
            // The batch endpoint rejects the whole request when any name is not importable; the good
            // names must be re-fetched.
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

            expect(result.current.qcNotImportable).toEqual(['raw-2']);
            expect(result.current.qcPreviews.map((p) => p.sample_name)).toEqual(['raw-1']);
            expect(result.current.qcPreviewError).toBeNull();
            expect(result.current.qcSampleNames).toEqual(['raw-1', 'raw-2']);

            // Removing the bad sample clears the blocker.
            act(() => {
                result.current.removeQcSample('raw-2');
            });
            expect(result.current.qcNotImportable).toEqual([]);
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
            expect(removeButtons).toHaveLength(2);
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-1', 'raw-3']);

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

            expect(await screen.findByText(/QC graphs unavailable/i)).toBeInTheDocument();
            expect(screen.getByText(/raw particle data is most likely missing or unreadable/i)).toBeInTheDocument();
            expect(screen.getByText(/_Particule\.zip/i)).toBeInTheDocument();
            // The raw server string never reaches the operator.
            expect(screen.queryByText(/Cannot preview sample QC graphs/i)).not.toBeInTheDocument();

            // Nothing is flagged as not-importable, so the import stays available.
            expect(screen.queryByRole('button', { name: /REMOVE FROM IMPORT/i })).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: /IMPORT & PENDING/i })).not.toBeDisabled();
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

            expect(await screen.findByText(/took too long to compute the graphs\. Preview fewer samples at a time/i)).toBeInTheDocument();
        }, 20000);

        it('TC-N21 - the Images column shows the vignettes counted by the back, a spinner while not counted (UI level)', async () => {
            mockedGetImportableRawSamples.mockResolvedValue([
                // 91 images acquired between first and last: the column shows the 7 vignettes instead.
                { sample_name: 'raw-1', qc_lvl1: true, first_image: 10, last_image: 100, vignette_number: 7 },
                { sample_name: 'raw-2', qc_lvl1: true, first_image: 10, last_image: 100, vignette_number: null },
                { sample_name: 'raw-3', qc_lvl1: true, first_image: 10, last_image: 100, vignette_number: 0 },
            ]);
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const cellOf = async (sampleName: string) =>
                (await screen.findByText(sampleName)).closest('[role="row"]')!.querySelector('[data-field="vignette_number"]') as HTMLElement;
            expect(await cellOf('raw-1')).toHaveTextContent(/^7$/);
            expect(within(await cellOf('raw-2')).getByRole('progressbar', { name: /counting images/i })).toBeInTheDocument();
            expect(await cellOf('raw-3')).toHaveTextContent(/^0$/);
        }, 20000);

        it('TC-N22 - a sample not checked yet cannot be selected, and IMPORT ALL waits for it (UI level)', async () => {
            mockedGetImportableRawSamples.mockResolvedValue([
                { sample_name: 'raw-1', qc_lvl1: true, vignette_number: 7 },
                { sample_name: 'raw-2', qc_lvl1: null, vignette_number: null },
            ]);
            mockedGetImportableCtdSamples.mockResolvedValue([]);
            renderWithRouter(<ProjectImportTab projectId={77} />);

            const rowOf = async (sampleName: string) => (await screen.findByText(sampleName)).closest('[role="row"]') as HTMLElement;
            const checked = await rowOf('raw-1');
            const notChecked = await rowOf('raw-2');
            expect(within(notChecked).getByRole('progressbar', { name: /checking sample/i })).toBeInTheDocument();
            expect(within(notChecked).getByRole('checkbox')).toBeDisabled();
            expect(within(checked).getByRole('checkbox')).toBeEnabled();
            // The raw IMPORT ALL is the first one of the tab.
            expect(screen.getAllByRole('button', { name: /^IMPORT ALL$/i })[0]).toBeDisabled();
        }, 20000);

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
