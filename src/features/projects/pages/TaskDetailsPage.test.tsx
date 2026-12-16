import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Routes, Route } from 'react-router-dom';

vi.mock('../api/projects.api', async (importOriginal) => ({
    getOneTask: vi.fn(),
    getTaskLog: vi.fn(),
    deleteProjectTask: vi.fn(),
    cancelTask: vi.fn(),
    relaunchImportWithoutFailedSamples: vi.fn(),
    downloadTaskFile: vi.fn(),
    getTaskLogRetention: vi.fn(),
    // Same rule as the real one: the EXPORT* task types
    isExportTask: vi.fn((task: { task_type?: string }) => (task.task_type ?? '').toUpperCase().startsWith('EXPORT')),
    taskParamsOf: (await importOriginal<typeof import('../api/projects.api')>()).taskParamsOf,
}));

import { getOneTask, getTaskLog, getTaskLogRetention, deleteProjectTask, cancelTask, relaunchImportWithoutFailedSamples, type Task } from '../api/projects.api';
import { ApiError } from '@/shared/api/http';
import TaskDetailsPage from './TaskDetailsPage';
import { renderWithRouter } from '@/test/utils';
import { answerConfirmDialogs } from '@/test/helpers/confirm.helpers';
import { loginAs, loginAsAdmin, logoutUser } from '@/test/helpers/auth.helpers';

const mockedGetOneTask = vi.mocked(getOneTask);
const mockedGetTaskLog = vi.mocked(getTaskLog);
const mockedDeleteProjectTask = vi.mocked(deleteProjectTask);
const mockedCancelTask = vi.mocked(cancelTask);
const mockedRelaunch = vi.mocked(relaunchImportWithoutFailedSamples);
const mockedGetTaskLogRetention = vi.mocked(getTaskLogRetention);
const DAY_MS = 86_400_000;

const makeTask = (overrides: Partial<Task> = {}): Task => ({
    task_id: 42,
    task_type_id: 1,
    task_type: 'IMPORT',
    task_status_id: 3,
    task_status: 'DONE', // non-processing by default => no polling
    task_owner_id: 1,
    task_owner: 'John Doe',
    task_project_id: 77,
    task_creation_utc_date_time: '2026-01-01T00:00:00.000Z',
    task_progress_pct: 100,
    task_progress_msg: 'Completed',
    task_params: { foo: 'bar' },
    ...overrides,
});

const renderDetail = (route = '/projects/77/tasks/42') =>
    renderWithRouter(
        <Routes>
            <Route path="/projects/:id/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
            <Route path="/projects/:id/tasks" element={<h1>Tasks List Page</h1>} />
        </Routes>,
        { route },
    );

describe('TaskDetailsPage (Functional)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedGetOneTask.mockResolvedValue(makeTask());
        mockedGetTaskLog.mockResolvedValue('streaming log output');
        mockedDeleteProjectTask.mockResolvedValue({ message: 'deleted' });
        mockedGetTaskLogRetention.mockResolvedValue({ task_log_retention_days: 30 });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        logoutUser();
    });

    // TC-S1: Malformed Route
    it('TC-S1: renders a malformed-route alert for non-numeric ids', () => {
        renderDetail('/projects/abc/tasks/xyz');

        expect(screen.getByText('Malformed route identifiers.')).toBeInTheDocument();
        expect(mockedGetOneTask).not.toHaveBeenCalled();
    });

    // TC-S2: Initial Render (General tab)
    it('TC-S2: renders the header and pre-filled task fields', async () => {
        renderDetail();

        expect(await screen.findByText('IMPORT task [42]')).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /GENERAL/i })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByDisplayValue('42')).toBeInTheDocument(); // ID field
        expect(screen.getByDisplayValue('DONE')).toBeInTheDocument(); // Status field
        expect(screen.getByDisplayValue('IMPORT')).toBeInTheDocument(); // Type field
        expect(screen.getByDisplayValue('77')).toBeInTheDocument(); // Project ID field
        expect(screen.queryByLabelText('EcoTaxa job')).not.toBeInTheDocument();
    });

    // TC-S12: EcoTaxa import task
    it('TC-S12: gives an admin the EcoTaxa job of an EcoTaxa import task and opens it in EcoTaxa', async () => {
        loginAsAdmin();
        mockedGetOneTask.mockResolvedValue(makeTask({
            task_type: 'IMPORT_ECO_TAXA',
            task_ecotaxa_job_id: 1234,
            task_ecotaxa_job_url: 'https://ecotaxa.example.org/gui/job/show/1234',
        }));
        renderDetail();

        expect(await screen.findByLabelText('EcoTaxa job')).toHaveValue('1234');
        const link = screen.getByRole('link', { name: 'Open EcoTaxa job' });
        expect(link).toHaveAttribute('href', 'https://ecotaxa.example.org/gui/job/show/1234');
        expect(link).toHaveAttribute('target', '_blank');
    });

    it('TC-S12b: says so when the EcoTaxa import task started no EcoTaxa job, without link', async () => {
        loginAsAdmin();
        mockedGetOneTask.mockResolvedValue(makeTask({ task_type: 'IMPORT_ECO_TAXA', task_ecotaxa_job_id: null, task_ecotaxa_job_url: null }));
        renderDetail();

        expect(await screen.findByLabelText('EcoTaxa job')).toHaveValue('No EcoTaxa job started');
        expect(screen.queryByRole('link', { name: 'Open EcoTaxa job' })).not.toBeInTheDocument();
    });

    it('TC-S12c: does not show the EcoTaxa job to a user who is not an admin', async () => {
        loginAs(1, false);
        mockedGetOneTask.mockResolvedValue(makeTask({
            task_type: 'IMPORT_ECO_TAXA',
            task_ecotaxa_job_id: 1234,
            task_ecotaxa_job_url: 'https://ecotaxa.example.org/gui/job/show/1234',
        }));
        renderDetail();

        expect(await screen.findByText('IMPORT_ECO_TAXA task [42]')).toBeInTheDocument();
        expect(screen.queryByLabelText('EcoTaxa job')).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Open EcoTaxa job' })).not.toBeInTheDocument();
    });

    // TC-S11: Exported projects
    it('TC-S11: lists the exported projects as links, instead of the Project ID field', async () => {
        const user = userEvent.setup();
        mockedGetOneTask.mockResolvedValue(makeTask({
            task_type: 'EXPORT_RAW',
            task_project_id: null,
            task_projects: [
                { project_id: 533, project_title: 'NIWA_1a5' },
                { project_id: 534, project_title: 'NIWA_1a6' },
            ],
        }));
        renderWithRouter(
            <Routes>
                <Route path="/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
                <Route path="/projects/:id/stats" element={<h1>Project Page</h1>} />
            </Routes>,
            { route: '/tasks/42/general' },
        );

        const projects = await screen.findByRole('group', { name: 'Projects' });
        expect(within(projects).getAllByRole('link').map((link) => link.textContent)).toEqual(['NIWA_1a5 [533]', 'NIWA_1a6 [534]']);
        expect(screen.queryByLabelText('Project ID')).not.toBeInTheDocument();

        await user.click(within(projects).getByRole('link', { name: 'NIWA_1a6 [534]' }));
        expect(await screen.findByRole('heading', { name: 'Project Page' })).toBeInTheDocument();
    });

    // TC-S11c: Project of the task
    it('TC-S11c: the Open project button of the Project ID field opens the STATS tab of the project', async () => {
        const user = userEvent.setup();
        renderWithRouter(
            <Routes>
                <Route path="/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
                <Route path="/projects/:id/stats" element={<h1>Project Stats Page</h1>} />
            </Routes>,
            { route: '/tasks/42/general' },
        );

        await user.click(await screen.findByRole('button', { name: 'Open project' }));
        expect(await screen.findByRole('heading', { name: 'Project Stats Page' })).toBeInTheDocument();
    });

    // TC-S11b: Export whose projects no longer exist
    it('TC-S11b: says so when no exported project is left', async () => {
        mockedGetOneTask.mockResolvedValue(makeTask({ task_type: 'EXPORT_RAW', task_project_id: null, task_projects: [] }));
        renderDetail();

        const projects = await screen.findByRole('group', { name: 'Projects' });
        expect(within(projects).getByText('No project found')).toBeInTheDocument();
    });

    // TC-S2b: Global task route (opened from /tasks, no project in the URL)
    it('TC-S2b: renders from the global /tasks route and returns to /tasks', async () => {
        const user = userEvent.setup();
        renderWithRouter(
            <Routes>
                <Route path="/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
                <Route path="/tasks" element={<h1>Global Tasks List</h1>} />
            </Routes>,
            { route: '/tasks/42/general' },
        );

        // Renders the task (no "Malformed route identifiers." alert) despite the
        // absent project id, and "back" returns to the global tasks list.
        expect(await screen.findByText('IMPORT task [42]')).toBeInTheDocument();
        expect(screen.queryByText('Malformed route identifiers.')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /Back to tasks list/i }));
        expect(await screen.findByRole('heading', { name: 'Global Tasks List' })).toBeInTheDocument();
    });

    // TC-S3: Tab Switch Loads Log
    it('TC-S3: fetches and renders the log when switching to the LOG FILE tab', async () => {
        const user = userEvent.setup();
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(mockedGetTaskLog).not.toHaveBeenCalled();

        await user.click(screen.getByRole('tab', { name: /LOG FILE/i }));

        await waitFor(() => expect(mockedGetTaskLog).toHaveBeenCalledWith(42, 0));
        expect(await screen.findByText('streaming log output')).toBeInTheDocument();
    });

    it('TC-S3c: a running task log is followed from the bytes already shown', async () => {
        vi.useFakeTimers();
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status: 'RUNNING', task_progress_pct: 40 }));
        mockedGetTaskLog
            .mockResolvedValueOnce('début\n')
            .mockResolvedValueOnce('second line\n');
        renderDetail('/projects/77/tasks/42/logfile');

        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect(mockedGetTaskLog).toHaveBeenLastCalledWith(42, 0);

        await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
        // "début\n" is 7 bytes in UTF-8
        expect(mockedGetTaskLog).toHaveBeenLastCalledWith(42, 7);
        expect(screen.getByText('début')).toBeInTheDocument();
        expect(screen.getByText('second line')).toBeInTheDocument();
    });

    it('TC-S3d: downloads the log shown on the page', async () => {
        const user = userEvent.setup();
        const createObjectURL = vi.fn(() => 'blob:log');
        const revokeObjectURL = vi.fn();
        Object.assign(window.URL, { createObjectURL, revokeObjectURL });
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        renderDetail('/projects/77/tasks/42/logfile');
        await screen.findByText('streaming log output');

        await user.click(screen.getByRole('button', { name: /DOWNLOAD LOG/i }));

        expect(click).toHaveBeenCalledTimes(1);
        const blob = (createObjectURL.mock.calls[0] as unknown[])[0] as Blob;
        // jsdom's Blob has no text(): read it like a browser would
        const text = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsText(blob);
        });
        expect(text).toBe('streaming log output');
    });

    it('TC-S3e: tells that an export archive and its FTP copy are deleted with its task', async () => {
        const user = userEvent.setup();
        loginAsAdmin();
        const confirm = answerConfirmDialogs(false);
        mockedGetOneTask.mockResolvedValue(makeTask({ task_type: 'EXPORT_BACKUP', task_params: { out_to_ftp: true } }));
        renderDetail();

        expect(await screen.findByText(/Export archives, and their copy in the FTP export folder, are kept until their export task is deleted/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /^DELETE$/i }));
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('its log and its export archive, with its copy in the FTP export folder.') }));
    });

    it('TC-S3f: a log read again after opening another task starts from its beginning', async () => {
        const user = userEvent.setup();
        mockedGetOneTask.mockImplementation((taskId) => Promise.resolve(makeTask({ task_id: taskId })));
        mockedGetTaskLog.mockImplementation((taskId) => Promise.resolve(`whole log of ${taskId}\n`));
        renderWithRouter(
            <>
                <Link to="/projects/77/tasks/43/general">open task 43</Link>
                <Link to="/projects/77/tasks/42/logfile">back to the log of 42</Link>
                <Routes>
                    <Route path="/projects/:id/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
                </Routes>
            </>,
            { route: '/projects/77/tasks/42/logfile' },
        );
        expect(await screen.findByText('whole log of 42')).toBeInTheDocument();

        // Task 43 is opened on its GENERAL tab: no log is read for it
        await user.click(screen.getByRole('link', { name: 'open task 43' }));
        await screen.findByText('IMPORT task [43]');
        await user.click(screen.getByRole('link', { name: 'back to the log of 42' }));

        expect(await screen.findByText('whole log of 42')).toBeInTheDocument();
        expect(mockedGetTaskLog).toHaveBeenLastCalledWith(42, 0);
    });

    // TC-S3b: Back keeps the caller's origin after a tab switch
    it('TC-S3b: returns to the admin console from the LOG FILE tab when opened from it', async () => {
        const user = userEvent.setup();
        renderWithRouter(
            <Routes>
                <Route path="/projects/:id/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
                <Route path="/projects/:id/tasks" element={<h1>Tasks List Page</h1>} />
                <Route path="/admin/tasks" element={<h1>Admin Tasks Page</h1>} />
            </Routes>,
            { route: '/projects/77/tasks/42/general', state: { from: '/admin/tasks' } },
        );
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('tab', { name: /LOG FILE/i }));
        await screen.findByText('streaming log output');
        await user.click(screen.getByRole('button', { name: /Back to tasks list/i }));

        expect(await screen.findByRole('heading', { name: 'Admin Tasks Page' })).toBeInTheDocument();
    });

    // TC-S4: Empty Log Fallback
    it('TC-S4: shows the empty-log fallback when no log content is returned', async () => {
        const user = userEvent.setup();
        mockedGetTaskLog.mockResolvedValue('');
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('tab', { name: /LOG FILE/i }));

        expect(
            await screen.findByText('No log messages captured yet by the kernel stream handler.'),
        ).toBeInTheDocument();
    });

    // TC-S4b..e: Log retention of a successful task
    it('TC-S4b: tells until when the log of a successful task is kept whole', async () => {
        const user = userEvent.setup();
        const end = Date.now() - 20 * DAY_MS;
        mockedGetOneTask.mockResolvedValue(makeTask({
            task_end_utc_date_time: new Date(end).toISOString(),
            task_log_expiration_utc_date_time: new Date(end + 30 * DAY_MS).toISOString(),
        }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('tab', { name: /LOG FILE/i }));

        expect(await screen.findByText('streaming log output')).toBeInTheDocument();
        expect(screen.getByText(/This task succeeded: its log is kept whole until .*, 30 days after the task ended, then only its warnings are kept/)).toBeInTheDocument();
    });

    it('TC-S4c: an expired log shows the warnings the server kept', async () => {
        const user = userEvent.setup();
        mockedGetOneTask.mockResolvedValue(makeTask({
            task_end_utc_date_time: '2026-01-01T00:00:00.000Z',
            task_log_expiration_utc_date_time: '2026-01-08T00:00:00.000Z',
        }));
        mockedGetTaskLog.mockResolvedValue('2026-01-01T00:00:00.000Z Step 3/4 particle statistics : s1 : WARNING particle statistics not computed\n');
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('tab', { name: /LOG FILE/i }));

        expect(await screen.findByText(/WARNING particle statistics not computed/)).toBeInTheDocument();
        expect(screen.getByText(/This task succeeded more than 7 days ago: since .* only the warnings of its log are kept/)).toBeInTheDocument();
        expect(mockedGetTaskLog).toHaveBeenCalledWith(42, 0);
    });

    it('TC-S4d: says the log was deleted when the server has nothing left (410), instead of an error', async () => {
        const user = userEvent.setup();
        mockedGetOneTask.mockResolvedValue(makeTask({
            task_end_utc_date_time: '2026-01-01T00:00:00.000Z',
            task_log_expiration_utc_date_time: '2026-01-31T00:00:00.000Z',
        }));
        mockedGetTaskLog.mockRejectedValue(new ApiError(410, ['The log of this successful task has expired and had no warning to keep: it has been removed']));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('tab', { name: /LOG FILE/i }));

        expect(await screen.findByText(/This task succeeded more than 30 days ago and its log had no warning to keep: it was deleted on/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /DOWNLOAD LOG/i })).not.toBeInTheDocument();
        expect(screen.queryByText('Failed to synchronize task metrics from server.')).not.toBeInTheDocument();
    });

    it('TC-S4e: tells the retention set on the server for a task that has not succeeded', async () => {
        const user = userEvent.setup();
        mockedGetTaskLogRetention.mockResolvedValue({ task_log_retention_days: 45 });
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status: 'ERROR' }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('tab', { name: /LOG FILE/i }));

        expect(await screen.findByText(/The log of a successful task is kept whole 45 days after the task ends, then only its warnings are kept/)).toBeInTheDocument();
    });

    // TC-S5: Delete Success + Navigation
    it('TC-S5: deletes the task and navigates back to the tasks list', async () => {
        const user = userEvent.setup();
        // Deleting a task is admin-only server-side.
        loginAsAdmin();
        answerConfirmDialogs(true);
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('button', { name: /^DELETE$/i }));

        await waitFor(() => expect(mockedDeleteProjectTask).toHaveBeenCalledWith(42));
        expect(await screen.findByRole('heading', { name: 'Tasks List Page' })).toBeInTheDocument();
    });

    // TC-S6: Delete Error keeps the user on the page
    it('TC-S6: stays on the detail page and re-enables DELETE when deletion fails', async () => {
        const user = userEvent.setup();
        loginAsAdmin();
        answerConfirmDialogs(true);
        mockedDeleteProjectTask.mockRejectedValueOnce(new Error('boom'));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('button', { name: /^DELETE$/i }));

        await waitFor(() => expect(mockedDeleteProjectTask).toHaveBeenCalledWith(42));
        // No navigation happened; header still present and the button is usable again.
        expect(screen.getByText('IMPORT task [42]')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('button', { name: /^DELETE$/i })).toBeEnabled());
    });

    // TC-S10: only an admin may delete a task, not even its owner
    it('TC-S10: does not offer DELETE on a finished task to its owner who is not an admin', async () => {
        loginAs(1);
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(screen.queryByRole('button', { name: /^DELETE$/i })).not.toBeInTheDocument();
    });

    // TC-S7: Load Error
    it('TC-S7: shows a sync-error alert when the initial load fails', async () => {
        mockedGetOneTask.mockRejectedValueOnce(new Error('down'));
        renderDetail();

        expect(
            await screen.findByText('Failed to synchronize task metrics from server.'),
        ).toBeInTheDocument();
    });

    // TC-S8: Adaptive Polling while RUNNING (fake timers — no real wall-clock wait)
    it('TC-S8: keeps polling getOneTask while the task is RUNNING', async () => {
        vi.useFakeTimers();
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status: 'RUNNING', task_progress_pct: 40 }));
        renderDetail();

        // Settle the initial async hydration so the polling interval is armed.
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect(mockedGetOneTask).toHaveBeenCalledTimes(1);

        // Advance one 2500ms interval and flush the poll's promise.
        await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
        expect(mockedGetOneTask).toHaveBeenCalledTimes(2);
    });

    // TC-S8c: A slow answer for the previous task must not overwrite the task now open
    it('TC-S8c: ignores a late response for a task the user has already left', async () => {
        let resolveTask42!: (task: Task) => void;
        mockedGetOneTask.mockImplementation((taskId) =>
            taskId === 42
                ? new Promise<Task>((resolve) => { resolveTask42 = resolve; })
                : Promise.resolve(makeTask({ task_id: 43 })),
        );
        const user = userEvent.setup();
        renderWithRouter(
            <>
                <Link to="/projects/77/tasks/43">open task 43</Link>
                <Routes>
                    <Route path="/projects/:id/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
                </Routes>
            </>,
            { route: '/projects/77/tasks/42' },
        );

        // Task 42 is still loading when the user opens task 43.
        await user.click(screen.getByRole('link', { name: 'open task 43' }));
        expect(await screen.findByText(/IMPORT task \[43\]/)).toBeInTheDocument();

        // The answer for task 42 arrives afterwards and must be ignored.
        await act(async () => { resolveTask42(makeTask({ task_id: 42 })); });
        expect(screen.getByText(/IMPORT task \[43\]/)).toBeInTheDocument();
        expect(screen.queryByText(/IMPORT task \[42\]/)).not.toBeInTheDocument();
    });

    // TC-S8d: A failed poll is reported even though a task is already shown
    it('TC-S8d: shows the sync-error alert when a poll fails after the task was loaded', async () => {
        vi.useFakeTimers();
        mockedGetOneTask
            .mockResolvedValueOnce(makeTask({ task_status: 'RUNNING', task_progress_pct: 40 }))
            .mockRejectedValueOnce(new Error('down'));
        renderDetail();

        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect(screen.getByText('IMPORT task [42]')).toBeInTheDocument();

        await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
        expect(screen.getByText('Failed to synchronize task metrics from server.')).toBeInTheDocument();
        // The last known task stays visible below the alert.
        expect(screen.getByText('IMPORT task [42]')).toBeInTheDocument();
    });

    // TC-S8e: Opening another task shows a spinner, not the previous task
    it('TC-S8e: shows a loading state instead of the previous task when the task id changes', async () => {
        mockedGetOneTask.mockImplementation((taskId) =>
            taskId === 42 ? Promise.resolve(makeTask()) : new Promise<Task>(() => {}),
        );
        const user = userEvent.setup();
        renderWithRouter(
            <>
                <Link to="/projects/77/tasks/43">open task 43</Link>
                <Routes>
                    <Route path="/projects/:id/tasks/:taskId/:tabName?" element={<TaskDetailsPage />} />
                </Routes>
            </>,
            { route: '/projects/77/tasks/42' },
        );
        await screen.findByText('IMPORT task [42]');

        // Task 43 never answers: the page must wait for it, not keep task 42.
        await user.click(screen.getByRole('link', { name: 'open task 43' }));
        expect(screen.queryByText('IMPORT task [42]')).not.toBeInTheDocument();
        expect(screen.getByRole('progressbar')).toBeInTheDocument();
    });

    // TC-S8b: No polling once the task is DONE
    it('TC-S8b: does not poll again when the task is already DONE', async () => {
        vi.useFakeTimers();
        renderDetail(); // default task is DONE

        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect(mockedGetOneTask).toHaveBeenCalledTimes(1);

        // Even after several intervals, a non-processing task is never re-polled.
        await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
        expect(mockedGetOneTask).toHaveBeenCalledTimes(1);
    });
});

describe('TaskDetailsPage cancellation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedGetTaskLog.mockResolvedValue('');
        loginAs(1);
    });

    afterEach(() => {
        logoutUser();
    });

    it('lets the owner cancel a running task and shows that it is stopping', async () => {
        const user = userEvent.setup();
        const confirm = answerConfirmDialogs(true);
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status: 'RUNNING', task_progress_pct: 40 }));
        mockedCancelTask.mockResolvedValue(makeTask({ task_status: 'CANCELLING', task_progress_pct: 40 }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('button', { name: /CANCEL TASK/i }));

        await waitFor(() => expect(mockedCancelTask).toHaveBeenCalledWith(42));
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Cancel task #42' }));
        expect(await screen.findByText(/Cancellation requested/i)).toBeInTheDocument();
        expect(screen.getByDisplayValue('CANCELLING')).toBeInTheDocument();
        // A cancelling task can no longer be cancelled
        expect(screen.queryByRole('button', { name: /CANCEL TASK/i })).not.toBeInTheDocument();
    });

    it('does nothing when the confirmation is declined', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(false);
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status: 'PENDING' }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('button', { name: /CANCEL TASK/i }));

        expect(mockedCancelTask).not.toHaveBeenCalled();
    });

    it('lets an admin cancel the task of another user', async () => {
        loginAs(99, true);
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status: 'RUNNING' }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(screen.getByRole('button', { name: /CANCEL TASK/i })).toBeInTheDocument();
    });

    it('offers no cancellation to a user who neither owns the task nor is an admin', async () => {
        loginAs(99);
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status: 'RUNNING' }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(screen.queryByRole('button', { name: /CANCEL TASK/i })).not.toBeInTheDocument();
    });

    it.each(['DONE', 'ERROR', 'CANCELLED', 'CANCELLING'])('offers no cancellation for a %s task', async (task_status) => {
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(screen.queryByRole('button', { name: /CANCEL TASK/i })).not.toBeInTheDocument();
    });

    it.each([
        ['PENDING', true, false],
        ['RUNNING', true, false],
        ['CANCELLING', false, false],
        ['DONE', false, true],
        ['ERROR', false, true],
        ['CANCELLED', false, true],
    ])('%s task: cancel offered %s, delete offered %s (never both)', async (task_status, cancel, del) => {
        // The owner is also an admin here, the only role offered both actions.
        loginAs(1, true);
        mockedGetOneTask.mockResolvedValue(makeTask({ task_status }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(screen.queryByRole('button', { name: /CANCEL TASK/i }) !== null).toBe(cancel);
        expect(screen.queryByRole('button', { name: /^DELETE$/i }) !== null).toBe(del);
    });

    it('shows the server message when the task ended before the request (409)', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(true);
        mockedGetOneTask
            .mockResolvedValueOnce(makeTask({ task_status: 'RUNNING' }))
            .mockResolvedValue(makeTask({ task_status: 'DONE' }));
        mockedCancelTask.mockRejectedValueOnce(new Error('Task cannot be cancelled'));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(screen.getByRole('button', { name: /CANCEL TASK/i }));

        expect(await screen.findByText('Task cannot be cancelled')).toBeInTheDocument();
        // The page re-reads the task and shows its real, final status
        expect(await screen.findByDisplayValue('DONE')).toBeInTheDocument();
    });
});

describe('TaskDetailsPage relaunch without the failed samples', () => {
    // As the backend sends them: JSON text
    const failedImport = (params: Record<string, unknown>, overrides: Partial<Task> = {}) =>
        makeTask({ task_status: 'ERROR', task_params: JSON.stringify(params), ...overrides });
    const relaunchButton = () => screen.queryByRole('button', { name: /RELAUNCH WITHOUT FAILED SAMPLES/i });

    beforeEach(() => {
        vi.clearAllMocks();
        mockedGetTaskLog.mockResolvedValue('');
        mockedGetTaskLogRetention.mockResolvedValue({ task_log_retention_days: 30 });
        loginAs(1);
    });

    afterEach(() => {
        logoutUser();
    });

    it('TC-S13: lets the owner relaunch a failed import without its failed samples, then opens the new task', async () => {
        const user = userEvent.setup();
        const confirm = answerConfirmDialogs(true);
        mockedGetOneTask.mockImplementation((taskId) => Promise.resolve(taskId === 42
            ? failedImport({ samples: ['a', 'b', 'c'], failed_samples: ['b'] })
            : makeTask({ task_id: taskId, task_status: 'PENDING', task_params: JSON.stringify({ samples: ['a', 'c'], relaunch_of_task_id: 42 }) })));
        mockedRelaunch.mockResolvedValue(makeTask({ task_id: 43, task_status: 'PENDING' }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(relaunchButton()!);

        await waitFor(() => expect(mockedRelaunch).toHaveBeenCalledWith(42));
        const options = confirm.mock.calls[0][0];
        expect(options.title).toBe('Relaunch task #42 without its failed samples');
        renderWithRouter(<>{options.message}</>);
        expect(screen.getByText(/imports the 2 other sample\(s\) of this task\. The 1 sample\(s\) it failed on are left out/)).toBeInTheDocument();
        expect(screen.getByText('b')).toBeInTheDocument();
        expect(await screen.findByText('IMPORT task [43]')).toBeInTheDocument();
        expect(screen.getByText(/without the samples it failed on/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'task #42' })).toHaveAttribute('href', '/projects/77/tasks/42/general');
    });

    it('TC-S13b: does nothing when the confirmation is declined', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(false);
        mockedGetOneTask.mockResolvedValue(failedImport({ samples: ['a', 'b'], failed_samples: ['a'] }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(relaunchButton()!);

        expect(mockedRelaunch).not.toHaveBeenCalled();
    });

    it('TC-S13c: lets an admin relaunch the import of another user', async () => {
        loginAs(99, true);
        mockedGetOneTask.mockResolvedValue(failedImport({ samples: ['a', 'b'], failed_samples: ['a'] }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(relaunchButton()).toBeInTheDocument();
    });

    it.each([
        ['to a user who neither owns the task nor is an admin', failedImport({ samples: ['a', 'b'], failed_samples: ['a'] }), 99],
        ['for an import that succeeded', makeTask({ task_params: JSON.stringify({ samples: ['a', 'b'], failed_samples: ['a'] }) }), 1],
        ['for an import that recorded no failed sample', failedImport({ samples: ['a', 'b'] }), 1],
        ['when every sample failed', failedImport({ samples: ['a', 'b'], failed_samples: ['a', 'b'] }), 1],
        ['for an export that failed', failedImport({ samples: ['a', 'b'], failed_samples: ['a'] }, { task_type: 'EXPORT' }), 1],
    ])('TC-S13d: offers no relaunch %s', async (_situation, task, user_id) => {
        loginAs(user_id);
        mockedGetOneTask.mockResolvedValue(task);
        renderDetail();
        await screen.findByText(`${task.task_type} task [42]`);

        expect(relaunchButton()).not.toBeInTheDocument();
    });

    it('TC-S13e: links an import already relaunched to its relaunch instead of offering it again', async () => {
        mockedGetOneTask.mockResolvedValue(failedImport({ samples: ['a', 'b', 'c'], failed_samples: ['a', 'b'], relaunched_as_task_id: 43 }));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        expect(relaunchButton()).not.toBeInTheDocument();
        expect(screen.getByText(/This import was relaunched without its 2 failed sample\(s\) as/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'task #43' })).toHaveAttribute('href', '/projects/77/tasks/43/general');
    });

    it('TC-S13f: shows the server message when the import was relaunched meanwhile (409), and re-reads the task', async () => {
        const user = userEvent.setup();
        answerConfirmDialogs(true);
        mockedGetOneTask
            .mockResolvedValueOnce(failedImport({ samples: ['a', 'b'], failed_samples: ['a'] }))
            .mockResolvedValue(failedImport({ samples: ['a', 'b'], failed_samples: ['a'], relaunched_as_task_id: 43 }));
        mockedRelaunch.mockRejectedValueOnce(new Error('This import task was already relaunched as task 43'));
        renderDetail();
        await screen.findByText('IMPORT task [42]');

        await user.click(relaunchButton()!);

        expect(await screen.findByText('This import task was already relaunched as task 43')).toBeInTheDocument();
        expect(await screen.findByRole('link', { name: 'task #43' })).toBeInTheDocument();
        expect(relaunchButton()).not.toBeInTheDocument();
    });
});
