import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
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
} from '../api/projects.api';

import { useProjectImportTab } from '../hooks/useProjectImportTab';
import { ProjectImportTab } from './ProjectImportTab';
import { renderHookWithProviders, renderWithRouter } from '@/test/utils';
import { mockQcGraphs } from '@/test/helpers/qcGraphs.fixtures';
import { ApiError } from '@/shared/api/http';

const mockedGetProjectById = vi.mocked(getProjectById);
const mockedGetImportableRawSamples = vi.mocked(getImportableRawSamples);
const mockedGetImportableEcoTaxaSamples = vi.mocked(getImportableEcoTaxaSamples);
const mockedGetImportableCtdSamples = vi.mocked(getImportableCtdSamples);
const mockedImportRawSamples = vi.mocked(importRawSamples);
const mockedPreviewSamplesQcGraphs = vi.mocked(previewSamplesQcGraphs);

type UserEvent = ReturnType<typeof userEvent.setup>;

/** Importable rows that all passed the level-1 QC, so that IMPORT ALL takes every one of them. */
const importableRows = (names: string[]) => names.map((sample_name) => ({ sample_name, qc_lvl1: true }));

/**
 * IMPORT ALL of the UVP section, once its samples are listed, and the QC dialog it opens. The CTD
 * section has an IMPORT ALL too, after the UVP one in the page.
 */
const openReviewWithImportAll = async (user: UserEvent) => {
    const rawImportAll = await waitFor(() => {
        const button = screen.getAllByRole('button', { name: /^IMPORT ALL$/i })[0];
        expect(button).toBeEnabled();
        return button;
    });
    await user.click(rawImportAll);
    return screen.findByRole('dialog', { name: /visual quality control and import/i });
};

// Role queries skip the QC dialog while the confirmation (another modal) is open: call these when it is not.
const qcDialog = () => screen.getByRole('dialog', { name: /visual quality control and import/i });
const footerButtons = () =>
    within(qcDialog().querySelector('.MuiDialogActions-root') as HTMLElement).getAllByRole('button');
const footerLabels = () => footerButtons().map((button) => button.textContent);
const cardOf = (name: string) => document.querySelector(`[data-sample-name="${name}"]`) as HTMLElement | null;
const shownSamples = () => Array.from(document.querySelectorAll('[data-sample-name]'), (el) => el.getAttribute('data-sample-name'));

const CONFIRMATION_TITLE = 'Not every sample has been reviewed';
const findConfirmation = () => screen.findByRole('dialog', { name: CONFIRMATION_TITLE });
const confirmationClosed = () =>
    waitFor(() => expect(screen.queryByRole('dialog', { name: CONFIRMATION_TITLE })).not.toBeInTheDocument());

/**
 * The previews of the `held` samples wait until the test answers them, the others answer at once.
 * The hook asks for one sample at a time, so a held sample also holds back the samples after it.
 */
const holdPreviews = (held: string[]) => {
    const answers = new Map<string, () => void>();
    mockedPreviewSamplesQcGraphs.mockImplementation((_projectId, names) => {
        const [name] = names;
        if (!held.includes(name)) return Promise.resolve(names.map(mockQcGraphs));
        return new Promise((resolve) => {
            answers.set(name, () => resolve(names.map(mockQcGraphs)));
        });
    });
    return {
        answer: async (name: string) => {
            await waitFor(() => expect(answers.has(name)).toBe(true));
            await act(async () => answers.get(name)?.());
        },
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
            await waitFor(() => expect(result.current.qcSamples['raw-1']?.status).toBe('done'));
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-1']);

            // IMPORT & PENDING → validated_samples is empty.
            await act(async () => {
                await result.current.confirmAndExecuteRawImport('none');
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

        it('TC-N1b - IMPORT & VALIDATE sends every selected sample as validated (Hook level)', async () => {
            const { result } = renderHookWithProviders(() => useProjectImportTab(77));

            await waitFor(() => expect(result.current.loadingRaw).toBe(false));

            act(() => {
                result.current.setSelectedRawSamples({ type: 'include', ids: new Set(['raw-1', 'raw-3']) });
            });

            await act(async () => {
                await result.current.handlePreImportRawSamples(false);
            });

            // "all" is what IMPORT & VALIDATE (and IMPORT & VALIDATE ALL) asks for: no dialog is
            // rendered here, so nothing is reviewed, and every sample is validated all the same.
            await act(async () => {
                await result.current.confirmAndExecuteRawImport('all');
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

        it('TC-N3a - QC modal renders one card per previewed sample, each removable and marked reviewed once computed', async () => {
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            // Subtitle lists the sample names being imported.
            expect(screen.getByText(/You are about to import/i)).toHaveTextContent('You are about to import 2 samples : raw-1, raw-3');

            // One "REMOVE FROM IMPORT" button per previewed sample. raw-2 failed the level-1 QC: the
            // grid refuses to select it and the backend would refuse the whole batch, so IMPORT ALL
            // leaves it out.
            await waitFor(() => expect(document.querySelectorAll('.MuiCircularProgress-root')).toHaveLength(0));
            expect(screen.getAllByRole('button', { name: /REMOVE FROM IMPORT/i })).toHaveLength(2);
            // One request per sample: none of them can outlive the proxy timeout.
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-1']);
            expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-3']);
            // JSDOM has no layout, so a computed card counts as seen at once: the dialog reports it
            // to the hook, whose reviewed list comes back as the mark under the card.
            await waitFor(() => expect(within(qcDialog()).getAllByText('Reviewed')).toHaveLength(2));
            // Two samples are reviewed whole: no page size to choose, no pagination.
            expect(screen.queryByRole('combobox', { name: /samples per page/i })).not.toBeInTheDocument();
            expect(screen.queryByRole('navigation', { name: /QC review pages/i })).not.toBeInTheDocument();

            // CANCEL IMPORT closes the review and imports nothing.
            await user.click(screen.getByRole('button', { name: 'CANCEL IMPORT' }));
            await waitFor(() => expect(screen.queryByRole('dialog', { name: /visual quality control and import/i })).not.toBeInTheDocument());
            expect(mockedImportRawSamples).not.toHaveBeenCalled();
        }, 20000);

        it('TC-N3b - partial importability shows a removable error card and blocks import until it is removed (UI level)', async () => {
            mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => {
                if (names.includes('raw-3')) throw new Error('Samples not importable: raw-3');
                return names.map(mockQcGraphs);
            });

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            // The not-importable sample is shown with an error, and every sample keeps a remove button.
            expect(await screen.findByText(/not importable/i)).toBeInTheDocument();
            const removeButtons = await screen.findAllByRole('button', { name: /REMOVE FROM IMPORT/i });
            expect(removeButtons).toHaveLength(2); // raw-1 card + raw-3 error card

            // The backend would refuse the whole batch: every import is blocked, with the reason.
            expect(screen.getByText('Remove the non-importable sample (raw-3) to continue.')).toBeInTheDocument();
            const imports = footerButtons().filter((button) => button.textContent !== 'CANCEL IMPORT');
            expect(imports.length).toBeGreaterThan(0);
            imports.forEach((button) => expect(button).toBeDisabled());

            // Removing it from the import unblocks the rest.
            await user.click(within(cardOf('raw-3') as HTMLElement).getByRole('button', { name: 'REMOVE FROM IMPORT' }));
            await waitFor(() => expect(screen.getByRole('button', { name: 'IMPORT & VALIDATE' })).toBeEnabled());
            expect(cardOf('raw-3')).toBeNull();
            expect(screen.getByText(/You are about to import/i)).toHaveTextContent('You are about to import 1 sample : raw-1');
        }, 20000);

        it('TC-N3d - the catch-all preview failure is explained, not echoed verbatim (UI level)', async () => {
            // "Cannot preview sample QC graphs" is the backend catch-all for any unexpected read
            // failure; on its own it tells the operator nothing, so it must be translated.
            mockedPreviewSamplesQcGraphs.mockRejectedValue(new Error('Cannot preview sample QC graphs'));

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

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
            // Without any graph to look at, nothing can be validated: IMPORT & PENDING is the only import.
            await waitFor(() => expect(footerLabels()).toEqual(['IMPORT & PENDING', 'CANCEL IMPORT']));
            expect(screen.getByRole('button', { name: 'IMPORT & PENDING' })).toBeEnabled();
            expect(screen.getByText('2 samples have no QC graphs: import as pending, or remove them to validate.')).toBeInTheDocument();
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

    // The real hook and the real dialog together. JSDOM has no layout: every settled card of the
    // page on screen counts as reviewed at once, a card still computing does not.
    describe('QC review (hook and dialog together)', () => {
        it('TC-QCI1 - every sample computed and reviewed: IMPORT & VALIDATE sends them all validated, without confirmation', async () => {
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            expect(await screen.findByText('2 of 2 samples reviewed')).toBeInTheDocument();
            expect(footerLabels()).toEqual(['IMPORT & VALIDATE', 'IMPORT & PENDING', 'CANCEL IMPORT']);

            await user.click(screen.getByRole('button', { name: 'IMPORT & VALIDATE' }));

            await waitFor(() => expect(mockedImportRawSamples).toHaveBeenCalledWith(77, {
                samples: ['raw-1', 'raw-3'],
                validated_samples: ['raw-1', 'raw-3'],
                backup_project: true,
                backup_project_skip_already_imported: true,
            }));
            expect(screen.queryByRole('dialog', { name: CONFIRMATION_TITLE })).not.toBeInTheDocument();
            await waitFor(() => expect(screen.queryByRole('dialog', { name: /visual quality control and import/i })).not.toBeInTheDocument());
        }, 20000);

        it('TC-QCI7 - a reviewed sample kept pending is imported as pending, the other one validated', async () => {
            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);
            expect(await screen.findByText('2 of 2 samples reviewed')).toBeInTheDocument();

            await user.click(within(cardOf('raw-3') as HTMLElement).getByRole('button', { name: 'KEEP PENDING' }));

            // "Validate" would no longer be true: the button says what the import does.
            await waitFor(() => expect(footerLabels()).toEqual(['IMPORT : 1 VALIDATED, 1 PENDING', 'IMPORT & PENDING', 'CANCEL IMPORT']));
            expect(within(cardOf('raw-3') as HTMLElement).getByRole('button', { name: 'UNDO KEEP PENDING' })).toBeInTheDocument();
            expect(screen.getByText('2 of 2 samples reviewed')).toBeInTheDocument();

            // Everything has been dealt with: no confirmation.
            await user.click(screen.getByRole('button', { name: 'IMPORT : 1 VALIDATED, 1 PENDING' }));
            await waitFor(() => expect(mockedImportRawSamples).toHaveBeenCalledWith(77, expect.objectContaining({
                samples: ['raw-1', 'raw-3'],
                validated_samples: ['raw-1'],
            })));
            expect(screen.queryByRole('dialog', { name: CONFIRMATION_TITLE })).not.toBeInTheDocument();
        }, 20000);

        it('TC-QCI2 - a partial review counts the reviewed samples, and the mixed import validates exactly them once confirmed', async () => {
            const names = ['raw-1', 'raw-2', 'raw-3', 'raw-4'];
            mockedGetImportableRawSamples.mockResolvedValue(importableRows(names));
            const previews = holdPreviews(['raw-3', 'raw-4']);

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            // raw-1 and raw-2 show their graphs; raw-3 is being computed and raw-4 waits for it.
            expect(await screen.findByText('2 of 4 samples reviewed')).toBeInTheDocument();
            expect(within(cardOf('raw-3') as HTMLElement).getByText('Computing QC graphs…')).toBeInTheDocument();
            expect(within(cardOf('raw-4') as HTMLElement).getByText(/Waiting for its turn/)).toBeInTheDocument();
            expect(footerLabels()).toEqual([
                'IMPORT : 2 VALIDATED, 2 PENDING', 'IMPORT & VALIDATE ALL', 'IMPORT & PENDING', 'CANCEL IMPORT',
            ]);
            footerButtons().forEach((button) => expect(button).toBeEnabled());

            // KEEP REVIEWING goes back to the graphs and imports nothing.
            await user.click(screen.getByRole('button', { name: 'IMPORT : 2 VALIDATED, 2 PENDING' }));
            const confirmation = await findConfirmation();
            expect(confirmation).toHaveTextContent('2 of 4 samples have not been reviewed.');
            expect(confirmation).toHaveTextContent('The 2 reviewed samples will be imported as validated.');
            await user.click(within(confirmation).getByRole('button', { name: 'KEEP REVIEWING' }));
            await confirmationClosed();
            expect(qcDialog()).toBeInTheDocument();
            expect(mockedImportRawSamples).not.toHaveBeenCalled();

            // The graphs of raw-3 arrive while its card is on screen: reviewed without any action.
            await previews.answer('raw-3');
            expect(await screen.findByText('3 of 4 samples reviewed')).toBeInTheDocument();

            await user.click(screen.getByRole('button', { name: 'IMPORT : 3 VALIDATED, 1 PENDING' }));
            await user.click(within(await findConfirmation()).getByRole('button', { name: 'IMPORT' }));

            await waitFor(() => expect(mockedImportRawSamples).toHaveBeenCalledWith(77, expect.objectContaining({
                samples: names,
                validated_samples: ['raw-1', 'raw-2', 'raw-3'],
            })));
            expect(mockedImportRawSamples).toHaveBeenCalledTimes(1);
        }, 20000);

        it('TC-QCI3 - nothing computed yet: IMPORT & PENDING alone, confirmed, sends no validated sample', async () => {
            // raw-1 is never answered, and raw-3 waits for it.
            holdPreviews(['raw-1']);

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            await waitFor(() => expect(mockedPreviewSamplesQcGraphs).toHaveBeenCalledWith(77, ['raw-1']));
            expect(screen.getByText('0 of 2 samples reviewed')).toBeInTheDocument();
            expect(within(qcDialog()).getAllByText('Computing QC graphs…')).toHaveLength(1);
            expect(within(qcDialog()).getAllByText(/Waiting for its turn/)).toHaveLength(1);
            expect(footerLabels()).toEqual(['IMPORT & PENDING', 'CANCEL IMPORT']);

            await user.click(screen.getByRole('button', { name: 'IMPORT & PENDING' }));
            const confirmation = await findConfirmation();
            expect(confirmation).toHaveTextContent('2 of 2 samples have not been reviewed. All 2 samples will be imported as pending');
            await user.click(within(confirmation).getByRole('button', { name: 'IMPORT AS PENDING' }));

            await waitFor(() => expect(mockedImportRawSamples).toHaveBeenCalledWith(77, expect.objectContaining({
                samples: ['raw-1', 'raw-3'],
                validated_samples: [],
            })));
        }, 20000);

        it('TC-QCI4 - a long list opens at its default page size, pages and page sizes show the right samples, and the import sends every page', async () => {
            // 25 samples of a UVP5 project: pages of 10.
            const names = Array.from({ length: 25 }, (_, i) => `raw-${String(i + 1).padStart(2, '0')}`);
            mockedGetImportableRawSamples.mockResolvedValue(importableRows(names));

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            const pageSize = screen.getByRole('combobox', { name: /samples per page/i });
            expect(pageSize).toHaveTextContent('10');
            expect(screen.getByText('Page 1 of 3, samples 1 to 10 of 25')).toBeInTheDocument();
            expect(shownSamples()).toEqual(names.slice(0, 10));
            // A sample is reviewed only while its page is shown: page 1 is settled before leaving it.
            expect(await screen.findByText('10 of 25 samples reviewed', {}, { timeout: 15000 })).toBeInTheDocument();

            await user.click(within(screen.getByRole('navigation', { name: 'QC review pages, top' })).getByRole('button', { name: 'Go to page 2' }));
            expect(screen.getByText('Page 2 of 3, samples 11 to 20 of 25')).toBeInTheDocument();
            expect(shownSamples()).toEqual(names.slice(10, 20));
            expect(await screen.findByText('20 of 25 samples reviewed', {}, { timeout: 15000 })).toBeInTheDocument();

            // A smaller page size keeps raw-11, the first sample on screen, in view.
            await user.click(pageSize);
            await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '5' }));
            await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
            expect(screen.getByText('Page 3 of 5, samples 11 to 15 of 25')).toBeInTheDocument();
            expect(pageSize).toHaveTextContent('5');
            expect(shownSamples()).toEqual(names.slice(10, 15));

            // raw-21 to raw-25 were never shown: they go pending, and the samples of every page are sent.
            await user.click(screen.getByRole('button', { name: 'IMPORT : 20 VALIDATED, 5 PENDING' }));
            await user.click(within(await findConfirmation()).getByRole('button', { name: 'IMPORT' }));

            await waitFor(() => expect(mockedImportRawSamples).toHaveBeenCalledWith(77, expect.objectContaining({
                samples: names,
                validated_samples: names.slice(0, 20),
            })));
        }, 45000);

        it('TC-QCI5 - a sample whose graphs failed offers RETRY and counts as pending, and VALIDATE ALL waits for every graph', async () => {
            mockedGetImportableRawSamples.mockResolvedValue(importableRows(['raw-1', 'raw-2', 'raw-3']));
            const failing = new Set(['raw-1', 'raw-3']);
            mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => {
                if (failing.has(names[0])) throw new Error('Request timed out (504)');
                return names.map(mockQcGraphs);
            });

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            // An error card is settled, so it is reviewed, but it has nothing to validate.
            expect(await screen.findByText('3 of 3 samples reviewed')).toBeInTheDocument();
            expect(within(cardOf('raw-1') as HTMLElement).getByText('QC graphs unavailable')).toBeInTheDocument();
            expect(within(cardOf('raw-3') as HTMLElement).getByText('QC graphs unavailable')).toBeInTheDocument();
            expect(footerLabels()).toEqual([
                'IMPORT : 1 VALIDATED, 2 PENDING', 'IMPORT & VALIDATE ALL', 'IMPORT & PENDING', 'CANCEL IMPORT',
            ]);
            expect(screen.getByRole('button', { name: 'IMPORT & VALIDATE ALL' })).toBeDisabled();
            expect(screen.getByRole('button', { name: 'IMPORT : 1 VALIDATED, 2 PENDING' })).toBeEnabled();
            expect(screen.getByRole('button', { name: 'IMPORT & PENDING' })).toBeEnabled();
            expect(screen.getByText('2 samples have no QC graphs: import as pending, or remove them to validate.')).toBeInTheDocument();

            failing.delete('raw-1');
            await user.click(within(cardOf('raw-1') as HTMLElement).getByRole('button', { name: 'RETRY' }));

            // raw-1 is reviewed again with its graphs; raw-3 still has none, so VALIDATE ALL stays off.
            expect(await screen.findByRole('button', { name: 'IMPORT : 2 VALIDATED, 1 PENDING' })).toBeEnabled();
            expect(within(cardOf('raw-1') as HTMLElement).queryByText('QC graphs unavailable')).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'IMPORT & VALIDATE ALL' })).toBeDisabled();
            expect(mockedPreviewSamplesQcGraphs.mock.calls.filter(([, requested]) => requested[0] === 'raw-1')).toHaveLength(2);

            // Every sample reviewed: no confirmation, and raw-3 goes pending.
            await user.click(screen.getByRole('button', { name: 'IMPORT : 2 VALIDATED, 1 PENDING' }));
            await waitFor(() => expect(mockedImportRawSamples).toHaveBeenCalledWith(77, expect.objectContaining({
                samples: ['raw-1', 'raw-2', 'raw-3'],
                validated_samples: ['raw-1', 'raw-2'],
            })));
            expect(screen.queryByRole('dialog', { name: CONFIRMATION_TITLE })).not.toBeInTheDocument();
        }, 20000);

        it('TC-QCI6 - a preview cut by the gateway says, on the card of that sample, to retry or import it as pending', async () => {
            // 504 from nginx, 502 from Apache: both mean the reverse proxy gave up on the request.
            mockedPreviewSamplesQcGraphs.mockImplementation(async (_projectId, names) => {
                throw new ApiError(names[0] === 'raw-1' ? 504 : 502, []);
            });

            const user = userEvent.setup();
            renderWithRouter(<ProjectImportTab projectId={77} />);

            await openReviewWithImportAll(user);

            // The samples are asked for one at a time: both cards have settled once both are reviewed.
            expect(await screen.findByText('2 of 2 samples reviewed')).toBeInTheDocument();
            for (const name of ['raw-1', 'raw-3']) {
                const card = within(cardOf(name) as HTMLElement);
                expect(card.getByText(
                    'The server took too long to compute the graphs of this sample. Retry; if it fails again, the sample can be imported as pending.',
                )).toBeInTheDocument();
                expect(card.getByRole('button', { name: 'RETRY' })).toBeInTheDocument();
            }
            expect(screen.queryByText(/Preview fewer samples/i)).not.toBeInTheDocument();
        }, 20000);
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
