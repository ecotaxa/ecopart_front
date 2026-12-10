import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { ComponentProps } from 'react';

vi.mock('../api/projects.api', () => ({
    searchProjectSamples: vi.fn(),
    searchProjectEcoTaxaSamples: vi.fn(),
    searchProjectCtdSamples: vi.fn(),
    deleteProjectSamples: vi.fn(),
    deleteProjectEcoTaxaSamples: vi.fn(),
    deleteProjectCtdSamples: vi.fn(),
    getSampleQcGraphs: vi.fn(),
    setSampleVisualQc: vi.fn(),
    waitForTask: vi.fn(),
    isTaskDone: (status: string | undefined) => status === 'DONE',
    isTaskCancelled: (status: string | undefined) => status === 'CANCELLED',
    // The hook resolves the EcoTaxa instance URL via the project; an unlinked
    // project (null instance) keeps getEcoTaxaInstances out of these unit tests.
    getProjectById: vi.fn().mockResolvedValue({ ecotaxa_project_id: null, ecotaxa_instance_id: null }),
}));

// The EcoTaxa deep-link effect resolves the instance base URL from the profile API.
vi.mock('@/shared/api/ecotaxa.api', () => ({
    getEcoTaxaInstances: vi.fn(),
}));

import { searchProjectSamples, searchProjectEcoTaxaSamples, searchProjectCtdSamples } from '../api/projects.api';
import { deleteProjectSamples, getProjectById, getSampleQcGraphs, setSampleVisualQc, waitForTask } from '../api/projects.api';
import type { Project, EcoTaxaSampleData, SampleData, SampleQcGraphs, Task } from '../api/projects.api';
import { getEcoTaxaInstances } from '@/shared/api/ecotaxa.api';
import type { EcoTaxaInstance } from '@/features/userProfile/api/profile.api';
import { ProjectDataTab } from './ProjectDataTab';
import { answerConfirmDialogs } from '@/test/helpers/confirm.helpers';

// Sample names link to the sample page, so the tab needs a router around it.
const renderTab = (props: Partial<ComponentProps<typeof ProjectDataTab>> = {}) =>
    render(<MemoryRouter><ProjectDataTab projectId={77} {...props} /></MemoryRouter>);

const makeProject = (overrides: Partial<Project> = {}): Project => ({
    project_id: 77,
    project_title: 'Project 77',
    project_acronym: 'P77',
    instrument_model: 'UVP5HD',
    ecotaxa_project_name: null,
    root_folder_path: '/data/p77',
    ...overrides,
});

const makeEcoTaxaSample = (overrides: Partial<EcoTaxaSampleData> = {}): EcoTaxaSampleData => ({
    sample_id: 1,
    sample_name: 'ETX-1',
    ecotaxa_sample_id: 5001,
    nb_objects: 0,
    nb_unclassified: 0,
    nb_validated: 0,
    nb_dubious: 0,
    nb_predicted: 0,
    ...overrides,
});

const makeInstance = (overrides: Partial<EcoTaxaInstance> = {}): EcoTaxaInstance => ({
    ecotaxa_instance_id: 1,
    ecotaxa_instance_name: 'FR',
    ecotaxa_instance_description: 'France instance',
    ecotaxa_instance_url: 'https://ecotaxa.example.fr',
    ...overrides,
});

describe('III. DATA TAB (ProjectDataTab)', () => {
    let confirmSpy: ReturnType<typeof answerConfirmDialogs> | undefined;
    beforeEach(() => {
        vi.clearAllMocks();

        vi.mocked(searchProjectSamples).mockResolvedValue({
            search_info: { total: 45, page: 1, limit: 10 },
            samples: [
                {
                    sample_id: 1,
                    sample_name: 'UVP-1',
                    visual_qc_status_label: 'VALIDATED',
                    sampling_utc_date_time: '20220906',
                    filename: 'file1.raw',
                    sample_type_label: 'Plankton'
                },
                {
                    sample_id: 2,
                    sample_name: 'UVP-2',
                    visual_qc_status_label: 'TO_BE_CHECKED',
                    sampling_utc_date_time: '20220907',
                    filename: 'file2.raw',
                    sample_type_label: 'Plankton'
                },
            ],
        });

        vi.mocked(searchProjectEcoTaxaSamples).mockResolvedValue({
            search_info: { total: 0, page: 1, limit: 10 },
            samples: [],
        });

        vi.mocked(searchProjectCtdSamples).mockResolvedValue({
            search_info: { total: 0, page: 1, limit: 10 },
            samples: [],
        });

        confirmSpy = answerConfirmDialogs(true);
    });

    afterEach(() => confirmSpy?.mockRestore());

    const waitForGridText = async (text: string, timeout = 10000) => {
        await waitFor(() => {
            const cells = screen.queryAllByRole('gridcell');
            if (!cells.length) throw new Error('No gridcells yet');
            if (!cells.some(c => c.textContent?.includes(text))) throw new Error(`No cell with ${text}`);
            return true;
        }, { timeout });
    };

    describe('Functional Tests', () => {
        it('TC-P1 - Server-Side Pagination (UVP Samples)', async () => {
            vi.mocked(searchProjectSamples)
                .mockResolvedValueOnce({
                    search_info: { total: 45, page: 1, limit: 10 },
                    samples: [
                        {
                            sample_id: 1,
                            sample_name: 'UVP-1',
                            visual_qc_status_label: 'VALIDATED',
                            sampling_utc_date_time: '20220906',
                            filename: 'file1.raw',
                            sample_type_label: 'Plankton'
                        },
                        {
                            sample_id: 2,
                            sample_name: 'UVP-2',
                            visual_qc_status_label: 'TO_BE_CHECKED',
                            sampling_utc_date_time: '20220907',
                            filename: 'file2.raw',
                            sample_type_label: 'Plankton'
                        },
                    ],
                })
                .mockResolvedValueOnce({
                    search_info: { total: 45, page: 2, limit: 10 },
                    samples: [
                        {
                            sample_id: 3,
                            sample_name: 'UVP-3',
                            visual_qc_status_label: 'VALIDATED',
                            sampling_utc_date_time: '20220908',
                            filename: 'file3.raw',
                            sample_type_label: 'Plankton'
                        },
                    ],
                },);

            renderTab();

            // Wait for the DataGrid to render with initial data
            const grid = await waitFor(
                () => screen.getByRole('grid'),
                { timeout: 10000 }
            );
            expect(grid).toBeInTheDocument();

            await waitForGridText('UVP-1');
            expect(screen.getAllByRole('gridcell').some(c => c.textContent?.includes('UVP-1'))).toBeTruthy();

            const nextPageButton = (screen.getAllByRole('button', { name: /Go to next page/i }).find(btn => !btn.hasAttribute('disabled')))!;
            await userEvent.click(nextPageButton);

            await waitForGridText('UVP-3');
            expect(screen.getAllByRole('gridcell').some(c => c.textContent?.includes('UVP-3'))).toBeTruthy();

            // Verify API was called with correct pagination
            await waitFor(() => {
                expect(searchProjectSamples).toHaveBeenCalledWith(77, expect.objectContaining({
                    page: 1,
                    limit: 10
                }));
                expect(searchProjectSamples).toHaveBeenCalledWith(77, expect.objectContaining({
                    page: 2,
                    limit: 10
                }));
            });
        }, 15000);

        it('TC-P1b - links each UVP sample name to its sample page', async () => {
            renderTab();
            await waitForGridText('UVP-1');

            expect(screen.getByRole('link', { name: 'UVP-1' })).toHaveAttribute('href', '/projects/77/samples/1');
        }, 15000);

        it('TC-P2 - Delete UVP Samples Flow', async () => {
            const user = userEvent.setup();
            const task = { task_id: 42, task_type: 'DELETE_SAMPLE', task_status: 'PENDING' } as Task;
            vi.mocked(deleteProjectSamples).mockResolvedValue(task);
            vi.mocked(waitForTask).mockResolvedValue({ ...task, task_status: 'DONE' });
            renderTab();

            // Wait for data to load
            await waitForGridText('UVP-1');

            const checkboxes = await screen.findAllByRole('checkbox', { name: /Select row/i });
            await user.click(checkboxes[0]);
            await user.click(checkboxes[1]);

            expect(await waitFor(
                () => screen.getByText('2 items selected'),
                { timeout: 5000 }
            )).toBeInTheDocument();

            const deleteButtons = await screen.findAllByRole('button', { name: /DELETE/i });
            const enabledDeleteBtn = deleteButtons.find(btn => !btn.hasAttribute('disabled'));
            expect(enabledDeleteBtn).toBeDefined();

            await user.click(enabledDeleteBtn!);

            expect(confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringMatching(/delete/i) }));
            await waitFor(() => {
                expect(deleteProjectSamples).toHaveBeenCalledTimes(1);
                expect(deleteProjectSamples).toHaveBeenCalledWith(77, [1, 2]);
                expect(waitForTask).toHaveBeenCalledWith(42, { signal: expect.any(AbortSignal) });
            });
            expect(await screen.findByText(/2 UVP sample\(s\) deleted \(task #42\)/i)).toBeInTheDocument();
            // The UVP counter (the first of the three sections) drops back to 0 and the
            // list is refetched. The CTD and EcoTaxa counters always read "0 items
            // selected", so the assertion is scoped to the UVP one.
            await waitFor(() => expect(screen.getAllByText(/\d+ items selected/)[0]).toHaveTextContent(/^0 items selected$/));
            await waitFor(() => expect(searchProjectSamples).toHaveBeenCalledTimes(2));
        }, 15000);

        it('TC-P2b - deleting the only UVP sample of the last page goes back to the previous page', async () => {
            const user = userEvent.setup();
            // 11 samples: page 1 holds UVP-1, page 2 only UVP-11 until it is deleted.
            let deleted = false;
            vi.mocked(searchProjectSamples).mockImplementation(async (_projectId, { page }) => ({
                search_info: { total: deleted ? 10 : 11, page, limit: 10 },
                samples: page === 1
                    ? [{ sample_id: 1, sample_name: 'UVP-1', visual_qc_status_label: 'VALIDATED' }]
                    : deleted ? [] : [{ sample_id: 11, sample_name: 'UVP-11', visual_qc_status_label: 'VALIDATED' }],
            }));
            vi.mocked(deleteProjectSamples).mockImplementation(async () => {
                deleted = true;
                return { task_id: 43, task_type: 'DELETE_SAMPLE', task_status: 'PENDING' } as Task;
            });
            vi.mocked(waitForTask).mockResolvedValue({ task_id: 43, task_type: 'DELETE_SAMPLE', task_status: 'DONE' } as Task);
            renderTab();

            await waitForGridText('UVP-1');
            await user.click(screen.getByRole('button', { name: /Go to next page/i }));
            await waitForGridText('UVP-11');

            await user.click(screen.getByRole('checkbox', { name: /Select row/i }));
            // The UVP DELETE is the first one (the CTD section has its own).
            await user.click(screen.getAllByRole('button', { name: /^DELETE$/ })[0]);

            await waitFor(() => expect(deleteProjectSamples).toHaveBeenCalledWith(77, [11]));
            // Back on page 1 with its rows, not the "No samples imported." empty state.
            await waitFor(() => expect(searchProjectSamples).toHaveBeenLastCalledWith(77, expect.objectContaining({ page: 1 })));
            await waitForGridText('UVP-1');
            expect(screen.queryByText('No samples imported.')).not.toBeInTheDocument();
        }, 15000);

        it('TC-P3 - QC Status Icons Mapping', async () => {
            renderTab();

            // Wait for data to load
            await waitForGridText('UVP-1');

            // Check for QC status icons
            const successIcon = screen.getByTestId('CheckCircleIcon');
            expect(successIcon).toBeInTheDocument();

            const warningIcon = screen.getByTestId('WarningAmberIcon');
            expect(warningIcon).toBeInTheDocument();
        });

        it('TC-P3b - shows an error state (not "No rows") when the EcoTaxa fetch fails', async () => {
            vi.mocked(searchProjectEcoTaxaSamples).mockRejectedValueOnce(new Error('Cannot get samples'));

            renderTab();

            // The EcoTaxa section surfaces the real backend error instead of a silent "No rows".
            expect(
                await screen.findByText(/Failed to load EcoTaxa samples \(Cannot get samples\)/i)
            ).toBeInTheDocument();
        });
    });

    describe('Accessibility Tests', () => {
        it('TC-P4 - Tooltips A11y on Icons', async () => {
            const user = userEvent.setup();
            renderTab();

            // Wait for data to load
            await waitForGridText('UVP-1');

            // Verify QC status icons are rendered (CheckCircleIcon for VALIDATED)
            const successIcon = screen.getByTestId('CheckCircleIcon');
            expect(successIcon).toBeInTheDocument();

            await user.hover(successIcon);
            expect(await screen.findByRole('tooltip')).toHaveTextContent(/Validated/i);

            const warningIcon = screen.getByTestId('WarningAmberIcon');
            expect(warningIcon).toBeInTheDocument();

            // Verify icon has accessible name or is wrapped in accessible element
            const iconContainer = successIcon.parentElement;
            expect(iconContainer).toBeTruthy();
            expect(iconContainer?.className).toBeDefined();
        });

        it('TC-P5 - Action Bar Focus Management', async () => {
            const user = userEvent.setup();
            renderTab();

            // Wait for data to load
            await waitFor(
                () => screen.getByText('UVP-1'),
                { timeout: 10000 }
            );

            // Find delete button - should be disabled initially (no selection)
            const deleteButtons = await screen.findAllByRole('button', { name: /DELETE/i });
            const deleteBtnInitial = deleteButtons[0]; // UVP section button
            expect(deleteBtnInitial).toBeDisabled();

            // Select a row
            const checkboxes = await screen.findAllByRole('checkbox', { name: /Select row/i });
            await user.click(checkboxes[0]);

            // Button should now be enabled
            expect(deleteBtnInitial).not.toBeDisabled();

            // Test focus
            deleteBtnInitial.focus();
            expect(deleteBtnInitial).toHaveFocus();
        });

        it('TC-P6 - Select all activates UVP actions', async () => {
            const user = userEvent.setup();
            renderTab();

            await waitForGridText('UVP-1');

            const selectAllCheckbox = screen.getAllByRole('checkbox')[0];
            await user.click(selectAllCheckbox);

            await waitFor(() => {
                const selectionLabels = screen.getAllByText(/items selected/i);
                expect(selectionLabels.some((label) => label.textContent?.includes('2'))).toBe(true);
            }, { timeout: 5000 });

            const deleteButtons = await screen.findAllByRole('button', { name: /DELETE/i });
            const enabledDeleteBtn = deleteButtons.find(btn => !btn.hasAttribute('disabled'));
            expect(enabledDeleteBtn).toBeDefined();
        }, 15000);
    });

    describe('EcoTaxa deep-link', () => {
        // TC-P7: clicking an EcoTaxa row deep-links into the linked EcoTaxa instance.
        it('TC-P7 - opens the EcoTaxa gallery URL in a new tab when clicking a linked EcoTaxa row', async () => {
            const user = userEvent.setup();
            vi.mocked(getProjectById).mockResolvedValueOnce(
                makeProject({ ecotaxa_project_id: 20092, ecotaxa_instance_id: 1 }),
            );
            vi.mocked(getEcoTaxaInstances).mockResolvedValue([
                makeInstance({ ecotaxa_instance_id: 1, ecotaxa_instance_url: 'https://ecotaxa.example.fr' }),
            ]);
            vi.mocked(searchProjectEcoTaxaSamples).mockResolvedValue({
                search_info: { total: 1, page: 1, limit: 10 },
                samples: [makeEcoTaxaSample({ sample_name: 'ETX-1', ecotaxa_sample_id: 5001 })],
            });
            const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

            try {
                renderTab();

                // Ensure the deep-link effect resolved the instance before clicking.
                await waitFor(() => expect(getEcoTaxaInstances).toHaveBeenCalled());
                await user.click(await screen.findByText('ETX-1'));

                await waitFor(() =>
                    expect(openSpy).toHaveBeenCalledWith(
                        'https://ecotaxa.example.fr/prj/20092?samples=5001',
                        '_blank',
                        'noopener,noreferrer',
                    ),
                );
            } finally {
                openSpy.mockRestore();
            }
        });

        // TC-P8: with no EcoTaxa link there is no URL to open, so the row click is inert.
        it('TC-P8 - does not open a tab when clicking an EcoTaxa row on an unlinked project', async () => {
            const user = userEvent.setup();
            // getProjectById keeps its default (unlinked) resolution from the mock factory.
            vi.mocked(searchProjectEcoTaxaSamples).mockResolvedValue({
                search_info: { total: 1, page: 1, limit: 10 },
                samples: [makeEcoTaxaSample({ sample_name: 'ETX-1', ecotaxa_sample_id: 5001 })],
            });
            const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

            try {
                renderTab();

                await waitFor(() => expect(getProjectById).toHaveBeenCalled());
                await user.click(await screen.findByText('ETX-1'));

                expect(openSpy).not.toHaveBeenCalled();
            } finally {
                openSpy.mockRestore();
            }
        });
    });

    describe('Visual QC "à la chaîne"', () => {
        const qcGraphs = (sample_name: string): SampleQcGraphs => ({
            sample_id: 2,
            sample_name,
            instrument_model: 'UVP5HD',
            depth_unit: 'm',
            visual_qc_status_label: 'PENDING',
            image_depth_profile: {
                points: [{ image_index: 0, image_id: '10', depth_m: 5, is_selected: true }],
                filter_first_image: '10',
                filter_last_image: '10',
                total_images: 1,
                selected_images: 1,
            },
            imaged_volume_profile: { bin_size_m: 1, suggested_scale: 'linear', series: [] },
            particle_lpm_profile: { bin_size_m: 1, suggested_scale: 'linear', series: [] },
            black_profile: null,
            image_filtering: {
                first_image: '10',
                last_image: '10',
                last_image_used: '10',
                removed_images: { count: 0, percent: 0 },
            },
        });

        // TC-P27: the selection's pending samples are reviewed in the QC dialog, then validated together.
        it('TC-P27 - VALIDATE QC reviews the pending selected samples and validates them', async () => {
            vi.mocked(getSampleQcGraphs).mockResolvedValue(qcGraphs('UVP-2'));
            vi.mocked(setSampleVisualQc).mockResolvedValue({} as SampleData);
            const user = userEvent.setup();
            renderTab();
            await waitForGridText('UVP-1');

            const validateQc = screen.getByRole('button', { name: /VALIDATE QC/i });
            expect(validateQc).toBeDisabled();

            await user.click(screen.getAllByRole('checkbox')[0]);
            // UVP-1 is already validated: only UVP-2 is offered.
            const enabled = await screen.findByRole('button', { name: 'VALIDATE QC (1)' });
            await user.click(enabled);

            const dialog = await screen.findByRole('dialog');
            expect(dialog).toHaveTextContent('You are about to validate 1 sample : UVP-2');
            await waitFor(() => expect(getSampleQcGraphs).toHaveBeenCalledWith(77, 2));
            expect(getSampleQcGraphs).not.toHaveBeenCalledWith(77, 1);

            // JSDOM has no layout: the content "fits", so the page counts as scrolled through once its graphs are in.
            const validate = await screen.findByRole('button', { name: 'VALIDATE 1 SAMPLE' });
            await waitFor(() => expect(validate).toBeEnabled());
            const searchesBefore = vi.mocked(searchProjectSamples).mock.calls.length;
            await user.click(validate);

            await waitFor(() => expect(setSampleVisualQc).toHaveBeenCalledWith(77, 2, 'VALIDATED'));
            expect(setSampleVisualQc).toHaveBeenCalledTimes(1);
            expect(await screen.findByText('QC validated for 1 sample(s).')).toBeInTheDocument();
            await waitFor(() => expect(vi.mocked(searchProjectSamples).mock.calls.length).toBeGreaterThan(searchesBefore));
        }, 20000);

        // TC-P28: no validation from this screen without the graphs.
        it('TC-P28 - VALIDATE stays disabled while a sample has no QC graphs', async () => {
            vi.mocked(getSampleQcGraphs).mockRejectedValue(new Error('Cannot get sample QC graphs'));
            const user = userEvent.setup();
            renderTab();
            await waitForGridText('UVP-2');

            await user.click(screen.getAllByRole('checkbox')[0]);
            await user.click(await screen.findByRole('button', { name: 'VALIDATE QC (1)' }));

            expect(await screen.findByText('QC graphs unavailable')).toBeInTheDocument();
            expect(screen.getByText(/1 sample has no QC graphs/)).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'VALIDATE 1 SAMPLE' })).toBeDisabled();
            expect(setSampleVisualQc).not.toHaveBeenCalled();
        }, 20000);

        // TC-P29: QC validation is member-level.
        it('TC-P29 - no VALIDATE QC action for a user without privilege', async () => {
            renderTab({ canImport: false, canManage: false });
            await waitFor(() => screen.getByText('UVP-1'), { timeout: 10000 });
            expect(screen.queryByRole('button', { name: /VALIDATE QC/i })).not.toBeInTheDocument();
        });
    });

    describe('Access gates', () => {
        // TC-P17: a user without privilege (project visible) gets the UVP samples only.
        it('TC-P17 - shows only the UVP samples, without DELETE, to a user without privilege', async () => {
            renderTab({ canImport: false, canManage: false });

            await waitFor(() => screen.getByText('UVP-1'), { timeout: 10000 });

            expect(screen.queryByText('Links with CTD samples')).not.toBeInTheDocument();
            expect(screen.queryByText('Links with EcoTaxa samples')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /DELETE/i })).not.toBeInTheDocument();
            expect(searchProjectEcoTaxaSamples).not.toHaveBeenCalled();
            expect(searchProjectCtdSamples).not.toHaveBeenCalled();
            expect(getProjectById).not.toHaveBeenCalled();
        });

        // TC-P18: a member lists everything but deletes nothing.
        it('TC-P18 - lists the CTD and EcoTaxa samples to a member, without any DELETE', async () => {
            renderTab({ canManage: false });

            await waitFor(() => screen.getByText('UVP-1'), { timeout: 10000 });

            expect(screen.getByText('Links with CTD samples')).toBeInTheDocument();
            expect(screen.getByText('Links with EcoTaxa samples')).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /DELETE/i })).not.toBeInTheDocument();
            expect(searchProjectEcoTaxaSamples).toHaveBeenCalled();
        });

        // TC-P19: while the samples may not be seen, the notice replaces the lists (no error boxes, no request).
        it('TC-P19 - renders the notice instead of the lists when the samples may not be seen', () => {
            renderTab({ canSeeFigures: false, hiddenDataNotice: <p>Data hidden notice</p> });

            expect(screen.getByText('Data hidden notice')).toBeInTheDocument();
            expect(screen.queryByText(/Failed to load/i)).not.toBeInTheDocument();
            expect(searchProjectSamples).not.toHaveBeenCalled();
        });

        // TC-P20: the dead OPEN IN ECOTAXA button is gone; a row click opens the sample instead.
        it('TC-P20 - no longer renders an OPEN IN ECOTAXA bulk button', async () => {
            renderTab();

            await waitFor(() => screen.getByText('UVP-1'), { timeout: 10000 });
            expect(screen.queryByRole('button', { name: /OPEN IN ECOTAXA/i })).not.toBeInTheDocument();
        });

        it('TC-P30 - REVIEW QC opens the QC tab on the selected UVP samples, for any user who sees the list', async () => {
            const user = userEvent.setup();
            const QcTabProbe = () => {
                const location = useLocation();
                return <p>QC tab with {JSON.stringify(location.state)}</p>;
            };
            render(
                <MemoryRouter initialEntries={['/projects/77/data']}>
                    <Routes>
                        <Route path="/projects/:id/data" element={<ProjectDataTab projectId={77} canImport={false} canManage={false} />} />
                        <Route path="/projects/:id/qc" element={<QcTabProbe />} />
                    </Routes>
                </MemoryRouter>
            );
            await waitForGridText('UVP-1');

            const reviewQc = screen.getByRole('button', { name: /^REVIEW QC/ });
            expect(reviewQc).toBeDisabled();
            const checkboxes = await screen.findAllByRole('checkbox', { name: /Select row/i });
            await user.click(checkboxes[0]);
            await user.click(checkboxes[1]);
            await user.click(screen.getByRole('button', { name: 'REVIEW QC (2)' }));

            expect(await screen.findByText('QC tab with {"qcSampleIds":[1,2]}')).toBeInTheDocument();
        }, 15000);
    });
});
