import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { http, HttpResponse } from 'msw';

import AdminProjectsTab from './AdminProjectsTab';
import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';
import { loginAsUser } from '@/test/helpers/auth.helpers';
import type { Project } from '@/features/projects/api/projects.api';
import { answerConfirmDialogs } from '@/test/helpers/confirm.helpers';

/** Surfaces the current location so navigation-driven actions can be asserted. */
function LocationProbe() {
    const location = useLocation();
    return <div data-testid="location">{location.pathname + location.search}</div>;
}

// ---------------------------------------------------------------------------
// Helpers — the admin PROJECTS tab hits POST /projects/searches (list, with the
// sample totals of each project) and DELETE /projects/:id/ (bulk delete).
// ---------------------------------------------------------------------------
type SearchCall = { page: string | null; limit: string | null; sort_by: string | null; filters: unknown };

let searchCalls: SearchCall[] = [];
let deletedIds: number[] = [];

const makeProject = (overrides: Partial<Project> = {}): Project => ({
    project_id: 1,
    project_title: 'uvp5_sn201_exports02_filtered',
    project_acronym: 'UVP5',
    instrument_model: 'UVP5',
    ecotaxa_project_name: 'BATS2020-21 UVP5 (EU)',
    root_folder_path: 'plankton/uvp5_missions',
    managers: [{ user_id: 10, user_name: 'Marc Picheral' }],
    members: [{ user_id: 20, user_name: 'Julie Coustenoble' }],
    ...overrides,
});

const mockProjectsSearch = (projects: Project[], total = projects.length) => {
    server.use(
        http.post('*/projects/searches', async ({ request }) => {
            const url = new URL(request.url);
            const filters = await request.json();
            searchCalls.push({
                page: url.searchParams.get('page'),
                limit: url.searchParams.get('limit'),
                sort_by: url.searchParams.get('sort_by'),
                filters,
            });
            return HttpResponse.json({ search_info: { total, page: 1, limit: 10 }, projects });
        }),
    );
};

// A project deletion answers with the DELETE_PROJECT task that runs it (here the task
// id is the project id); the grid reports it once that task is DONE (see beforeEach).
const deletionTask = (projectId: number) =>
    HttpResponse.json({ task_id: projectId, task_type: 'DELETE_PROJECT', task_status: 'PENDING' });

const mockProjectDelete = () => {
    server.use(
        http.delete('*/projects/:projectId/', ({ params }) => {
            deletedIds.push(Number(params.projectId));
            return deletionTask(Number(params.projectId));
        }),
    );
};

const renderProjectsTab = () =>
    renderWithRouter(<><AdminProjectsTab /><LocationProbe /></>, { route: '/admin/projects' });

describe('AdminProjectsTab', () => {
    beforeEach(() => {
        loginAsUser();
        vi.clearAllMocks();
        searchCalls = [];
        deletedIds = [];
        server.use(
            http.get('*/tasks/:taskId/', ({ params }) =>
                HttpResponse.json({ task_id: Number(params.taskId), task_type: 'DELETE_PROJECT', task_status: 'DONE' })),
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('TC-AG1: renders the headers and the loaded projects (managers & members)', async () => {
        mockProjectsSearch([
            makeProject({ project_id: 473 }),
            makeProject({
                project_id: 411,
                project_title: 'uvp5_sn209_bval57',
                managers: [{ user_id: 10, user_name: 'Marc Picheral' }],
                members: [],
            }),
        ], 2);

        renderProjectsTab();

        expect(screen.getByRole('heading', { name: 'Project list' })).toBeInTheDocument();
        expect(screen.queryByText('All projects with advanced filters')).not.toBeInTheDocument();

        expect(await screen.findByText('uvp5_sn209_bval57')).toBeInTheDocument();
        expect(screen.getAllByText('Marc Picheral').length).toBeGreaterThan(0);
        expect(screen.getByText('Julie Coustenoble')).toBeInTheDocument();
        // Default sort is desc(project_id) and the admin scope omits for_managing.
        await waitFor(() => {
            const last = searchCalls[searchCalls.length - 1];
            expect(last?.sort_by).toBe('desc(project_id)');
            expect(last?.filters).toEqual([]);
        });
    });

    it('TC-AG2: renders a "Not linked" chip when there is no EcoTaxa project', async () => {
        mockProjectsSearch([makeProject({ project_id: 5, ecotaxa_project_name: null })], 1);

        renderProjectsTab();

        expect(await screen.findByText('Not linked')).toBeInTheDocument();
    });

    it('TC-AG3: shows the no-rows overlay when there are no projects', async () => {
        mockProjectsSearch([], 0);

        renderProjectsTab();

        expect(await screen.findByText(/No rows/i)).toBeInTheDocument();
    });

    it('TC-AG4: sends a LIKE filter on project_title after typing (Title is the default attribute)', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 1 })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        await user.type(screen.getByLabelText('Search'), 'bats');

        await waitFor(
            () => {
                expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([
                    { field: 'project_title', operator: 'LIKE', value: '%bats%' },
                ]);
            },
            { timeout: 2000 },
        );
    });

    it('TC-AG5: sends an exact-match filter when searching by Project id', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 1 })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        await user.click(screen.getByRole('combobox', { name: 'Attribute' }));
        await user.click(await screen.findByRole('option', { name: 'Project id' }));

        await user.type(screen.getByLabelText('Search'), '473');

        await waitFor(
            () => {
                expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([
                    { field: 'project_id', operator: '=', value: 473 },
                ]);
            },
            { timeout: 2000 },
        );
    });

    it('TC-AG6: sends an exact-match managers filter when searching by Manager (user id)', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 1 })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        await user.click(screen.getByRole('combobox', { name: 'Attribute' }));
        await user.click(await screen.findByRole('option', { name: 'Manager (user id)' }));

        await user.type(screen.getByLabelText('Search'), '10');

        await waitFor(
            () => {
                expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([
                    { field: 'managers', operator: '=', value: 10 },
                ]);
            },
            { timeout: 2000 },
        );
    });

    it('TC-AG7: does not send a managers filter for non-numeric input', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 1 })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        await user.click(screen.getByRole('combobox', { name: 'Attribute' }));
        await user.click(await screen.findByRole('option', { name: 'Manager (user id)' }));

        await user.type(screen.getByLabelText('Search'), 'Marc');

        // Non-numeric manager input sends no filter (an empty filter list) rather
        // than a value the backend would reject.
        await waitFor(
            () => {
                expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([]);
            },
            { timeout: 2000 },
        );
    });

    it('TC-AG8: deletes the selection after confirmation', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(true);
        mockProjectsSearch([
            makeProject({ project_id: 1 }),
            makeProject({ project_id: 2, project_title: 'second_project' }),
        ], 2);
        mockProjectDelete();

        renderProjectsTab();
        await screen.findByText('second_project');

        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);

        expect(await screen.findByText('2 items selected')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'DELETE' }));

        await waitFor(() => expect(deletedIds.length).toBe(2));
        expect(deletedIds.sort()).toEqual([1, 2]);
        expect(await screen.findByText('Project(s) deleted.')).toBeInTheDocument();
        expect(screen.getByText('0 items selected')).toBeInTheDocument();
    });

    it('TC-AG9: does not call the API when the delete is not confirmed', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(false);
        mockProjectsSearch([makeProject({ project_id: 1 })], 1);
        mockProjectDelete();

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        await user.click(screen.getAllByRole('checkbox')[1]);
        await user.click(screen.getByRole('button', { name: 'DELETE' }));

        await new Promise((r) => setTimeout(r, 100));
        expect(deletedIds).toHaveLength(0);
    });

    it('TC-AG10: disables DELETE while nothing is selected', async () => {
        mockProjectsSearch([makeProject({ project_id: 1 })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        expect(screen.getByRole('button', { name: 'DELETE' })).toBeDisabled();
    });

    it('TC-AG11: NEW PROJECT and the REMOVE ALL actions are gone; TASKS / USERS are disabled with no selection', async () => {
        mockProjectsSearch([makeProject({ project_id: 1 })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        // Removed per the admin-section feedback.
        expect(screen.queryByRole('button', { name: 'NEW PROJECT' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'REMOVE ALL MANAGER' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'REMOVE ALL MEMBERS' })).not.toBeInTheDocument();

        // TASKS / USERS are wired now but disabled until a project is selected.
        expect(screen.getByRole('button', { name: 'TASKS' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'USERS' })).toBeDisabled();
    });

    it('TC-AG14: TASKS opens the admin tasks tab filtered by the selected project(s)', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([
            makeProject({ project_id: 41 }),
            makeProject({ project_id: 42, project_title: 'second_project' }),
        ], 2);

        renderProjectsTab();
        await screen.findByText('second_project');

        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);

        await user.click(screen.getByRole('button', { name: 'TASKS' }));
        expect(screen.getByTestId('location')).toHaveTextContent('/admin/tasks?project=41,42');
    });

    it('TC-AG15: USERS opens the admin users tab filtered by the selected project', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 41 })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');

        await user.click(screen.getAllByRole('checkbox')[1]);
        await user.click(screen.getByRole('button', { name: 'USERS' }));
        expect(screen.getByTestId('location')).toHaveTextContent('/admin/users?project=41');
    });

    it('TC-AG16: scopes the search by project_id and shows a chip when opened with ?project= (from the TASKS tab)', async () => {
        mockProjectsSearch([makeProject({ project_id: 41 })], 1);

        renderWithRouter(<><AdminProjectsTab /><LocationProbe /></>, { route: '/admin/projects?project=41,42' });
        await screen.findByText('uvp5_sn201_exports02_filtered');

        await waitFor(() => {
            expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([
                { field: 'project_id', operator: 'IN', value: [41, 42] },
            ]);
        });
        expect(screen.getByText('2 projects')).toBeInTheDocument();
    });

    it('TC-AG12: keeps only the failed projects selected when some deletions fail', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(true);
        mockProjectsSearch([
            makeProject({ project_id: 1 }),
            makeProject({ project_id: 2, project_title: 'second_project' }),
        ], 2);
        // project 2 fails, project 1 succeeds.
        server.use(
            http.delete('*/projects/:projectId/', ({ params }) => {
                const projectId = Number(params.projectId);
                if (projectId === 2) return new HttpResponse(null, { status: 500 });
                return deletionTask(projectId);
            }),
        );

        renderProjectsTab();
        await screen.findByText('second_project');

        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);
        await user.click(screen.getByRole('button', { name: 'DELETE' }));

        expect(await screen.findByText('Failed to delete some projects.')).toBeInTheDocument();
        expect(await screen.findByText('1 items selected')).toBeInTheDocument();
    });

    it('TC-AG13: displays an error alert when the search fails', async () => {
        server.use(
            http.post('*/projects/searches', () => new HttpResponse(null, { status: 500 })),
        );

        renderProjectsTab();

        expect(await screen.findByText(/Failed to load projects/i)).toBeInTheDocument();
    });

    // TC-AG17: the admin grid shows the privacy status sent by the backend
    it('TC-AG17: shows a Privacy chip per project (a missing status reads as private)', async () => {
        mockProjectsSearch([
            makeProject({ project_id: 473, privacy_status: 'public' }),
            makeProject({ project_id: 411, project_title: 'uvp5_sn209_bval57' }),
        ], 2);

        renderProjectsTab();

        expect(await screen.findByText('uvp5_sn209_bval57')).toBeInTheDocument();
        expect(within(screen.getByRole('columnheader', { name: 'Privacy' })).getByTestId('InfoOutlinedIcon')).toBeInTheDocument();
        expect(screen.getByText('Public')).toBeInTheDocument();
        expect(screen.getByText('Private')).toBeInTheDocument();
    });

    it('TC-AG19: sends a privacy_status filter when a Privacy is picked', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 473, privacy_status: 'visible' })], 1);

        renderProjectsTab();
        await screen.findByText('uvp5_sn201_exports02_filtered');
        expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([]);

        await user.click(screen.getByRole('combobox', { name: 'Privacy' }));
        await user.click(await screen.findByRole('option', { name: 'Visible' }));

        await waitFor(() => {
            expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([
                { field: 'privacy_status', operator: '=', value: 'visible' },
            ]);
        });
    });

    it('TC-AG18: shows the sample totals the project search returns, each in its own column', async () => {
        mockProjectsSearch([makeProject({ project_id: 473, nbr_sample: 12, nbr_ctd_sample: 7 })], 1);

        renderProjectsTab();

        const cellOf = (field: string) => document.querySelector(`[role="gridcell"][data-field="${field}"]`);
        await waitFor(() => expect(cellOf('nbr_ctd_sample')).toHaveTextContent('7'));
        expect(cellOf('nbr_sample')).toHaveTextContent('12');
        expect(screen.getByRole('columnheader', { name: 'Samples with CTD' })).toBeInTheDocument();
    });

    it('TC-AG21: sorts on the sample totals server-side, over every project and not just the page', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 473, nbr_sample: 12 })], 40);
        renderProjectsTab();
        await screen.findByText('BATS2020-21 UVP5 (EU)');

        // Ascending, then descending: the projects with the most samples first.
        const header = screen.getByRole('columnheader', { name: 'Samples' });
        await user.click(within(header).getByText('Samples'));
        await waitFor(() => expect(searchCalls.at(-1)?.sort_by).toBe('asc(nbr_sample),desc(project_id)'));
        await user.click(within(header).getByText('Samples'));
        await waitFor(() => expect(searchCalls.at(-1)?.sort_by).toBe('desc(nbr_sample),desc(project_id)'));
        expect(searchCalls.at(-1)?.page).toBe('1');
    });

    it('TC-AG20: leaves the columns the backend cannot sort without a sort', async () => {
        mockProjectsSearch([makeProject({ project_id: 473 })], 1);
        renderProjectsTab();
        await screen.findByText('BATS2020-21 UVP5 (EU)');

        expect(screen.getByRole('columnheader', { name: 'Samples' })).toHaveClass('MuiDataGrid-columnHeader--sortable');
        expect(screen.getByRole('columnheader', { name: 'Managers' })).not.toHaveClass('MuiDataGrid-columnHeader--sortable');
        expect(screen.getByRole('columnheader', { name: 'Privacy' })).not.toHaveClass('MuiDataGrid-columnHeader--sortable');
    });

    it('TC-AG22: RECOMPUTE PIVOTS starts one regeneration of the selected projects, keeping the selection', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(true);
        mockProjectsSearch([
            makeProject({ project_id: 1 }),
            makeProject({ project_id: 2, project_title: 'second_project' }),
        ], 2);
        const bodies: unknown[] = [];
        server.use(
            http.post('*/admin/samples/pivots/regenerate', async ({ request }) => {
                bodies.push(await request.json());
                return HttpResponse.json({ task_id: 9, task_type: 'REGENERATE_PIVOT', task_status: 'PENDING' });
            }),
        );

        renderProjectsTab();
        await screen.findByText('second_project');
        expect(screen.getByRole('button', { name: 'RECOMPUTE PIVOTS' })).toBeDisabled();

        await user.click(screen.getAllByRole('checkbox')[2]);
        await user.click(screen.getByRole('button', { name: 'RECOMPUTE PIVOTS' }));

        await waitFor(() => expect(bodies).toEqual([{ project_ids: [2], force: false }]));
        expect(await screen.findByText(/Pivot regeneration task #9 started/)).toBeInTheDocument();
        expect(screen.getByText('1 items selected')).toBeInTheDocument();
    });

    it('TC-AG23: a row click opens the STATS tab of the project', async () => {
        const user = userEvent.setup();
        mockProjectsSearch([makeProject({ project_id: 473 })], 1);

        renderProjectsTab();
        await user.click(await screen.findByText('uvp5_sn201_exports02_filtered'));

        expect(screen.getByTestId('location')).toHaveTextContent('/projects/473/stats');
    });
});
