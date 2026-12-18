import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { http, HttpResponse } from 'msw';

// The download writes a file through the browser: only its call is checked.
vi.mock('@/features/projects/api/projects.api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/features/projects/api/projects.api')>()),
    downloadTaskFile: vi.fn(() => Promise.resolve()),
}));

import { downloadTaskFile, type Task } from '@/features/projects/api/projects.api';
import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';
import { exploreFixtures } from '@/test/msw/explore.handlers';
import { loginAsUser } from '@/test/helpers/auth.helpers';
import type { ExploreExportSelection } from '../types/explore.types';
import { createEmptyDraft, toFilters } from '../utils/exploreFilters';
import { readStartedExport, saveExploreSelection, saveStartedExport } from '../utils/exportSelection';
import ExportSelectionPage from './ExportSelectionPage';

/** Stands for the Explore page: tells where the export page sent, and with which state. */
function ExploreStandIn() {
    const location = useLocation();
    return <div data-testid="explore">{location.pathname} {JSON.stringify(location.state)}</div>;
}

const renderPage = () => renderWithRouter(
    <Routes>
        <Route path="/explore/export" element={<ExportSelectionPage />} />
        <Route path="/explore/:tabName?" element={<ExploreStandIn />} />
    </Routes>,
    { route: '/explore/export' },
);

/** What the "Export selection" button of Explore does: the Tara project, bins of 5 m and 1 h. */
const handOver = () => saveExploreSelection({
    filters: { ...toFilters(createEmptyDraft()), project_ids: [1] },
    aggregation: { pressure_bin: 5, time_bin: 1 },
    size_classes: { depth: 'reduced', time: 'reduced' },
    selected_at: '2026-12-14T09:30:00.000Z',
});

const makeTask = (overrides: Partial<Task> = {}): Task => ({
    task_id: 77,
    task_type_id: 4,
    task_type: 'EXPORT',
    task_status_id: 2,
    task_status: 'RUNNING',
    task_owner_id: 1,
    task_owner: 'John Doe',
    task_creation_utc_date_time: '2026-12-14T09:31:00.000Z',
    task_progress_pct: 0,
    ...overrides,
});

const serveExportSelection = (selection: ExploreExportSelection) => {
    server.use(http.post('*/explore/export-selection', () => HttpResponse.json(selection)));
};

/** The export route answers a pending task 77; returns the bodies it received. */
const serveExport = (product: 'binned' | 'archive') => {
    const bodies: unknown[] = [];
    server.use(http.post(`*/exports/${product}`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(makeTask({ task_status: 'PENDING' }));
    }));
    return bodies;
};

/** Task 77 as the polls read it, and the piece of its log written from a byte offset on. */
const serveTask = (task: () => Partial<Task>, log: (from: number) => string = () => '') => {
    server.use(
        http.get('*/tasks/77/', () => HttpResponse.json(makeTask(task()))),
        http.get('*/tasks/77/log', ({ request }) => HttpResponse.text(log(Number(new URL(request.url).searchParams.get('from'))))),
    );
};

const counter = (label: string) => screen.getByText(label, { selector: 'div' }).parentElement!;
const startButton = () => screen.findByRole('button', { name: 'Start export' });

describe('ExportSelectionPage', () => {
    beforeEach(() => {
        window.sessionStorage.clear();
        vi.mocked(downloadTaskFile).mockClear();
        loginAsUser();
        handOver();
    });

    it('sends back to Explore when no selection was handed over', async () => {
        window.sessionStorage.clear();
        let asked = 0;
        server.use(http.post('*/explore/export-selection', () => {
            asked += 1;
            return HttpResponse.json(exploreFixtures.exportSelection);
        }));
        const user = userEvent.setup();
        renderPage();

        expect(screen.getByRole('heading', { level: 1, name: 'Export selection' })).toBeInTheDocument();
        expect(screen.getByText(/There is no selection to export/)).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Your selection' })).not.toBeInTheDocument();
        expect(asked).toBe(0);

        await user.click(screen.getByRole('button', { name: 'Go to Explore data' }));
        expect(screen.getByTestId('explore')).toHaveTextContent('/explore/exportable null');
    });

    it('recalls the criteria, what they leave out and the figures of what can be exported', async () => {
        const bodies: unknown[] = [];
        server.use(http.post('*/explore/export-selection', async ({ request }) => {
            bodies.push(await request.json());
            return HttpResponse.json(exploreFixtures.exportSelection);
        }));
        renderPage();

        expect(screen.getByRole('heading', { name: 'Your selection' })).toBeInTheDocument();
        expect(screen.getByText(/^Criteria applied in Explore data on \d{1,2} Dec 2026 at \d{2}:\d{2}$/)).toBeInTheDocument();
        expect(screen.getByText('Depth profiles')).toBeInTheDocument();
        expect(screen.getByText('Time series')).toBeInTheDocument();
        // The title of the project comes with the list of projects.
        expect(await screen.findByText('Tara Oceans 2009 [1]')).toBeInTheDocument();

        expect(await screen.findByText('Left out of the export')).toBeInTheDocument();
        expect(screen.getByText('3 samples match your criteria, 2 can be exported.')).toBeInTheDocument();
        expect(screen.getByText('1 sample has not passed visual QC yet.')).toBeInTheDocument();
        expect(screen.queryByText(/you cannot export from/)).not.toBeInTheDocument();
        expect(bodies).toEqual([expect.objectContaining({ mode: 'all', filters: expect.objectContaining({ project_ids: [1] }) })]);

        await waitFor(() => expect(within(counter('Samples')).getByText('2')).toBeInTheDocument());
        expect(within(counter('Projects')).getByText('1')).toBeInTheDocument();
        expect(within(counter('Particles')).getByText('80K')).toBeInTheDocument();
        expect(screen.getByText('UVP5HD 2 samples')).toBeInTheDocument();
        expect(screen.getByText('0 to 450 dbar')).toBeInTheDocument();
        expect(screen.getByText('September 2009 to November 2009')).toBeInTheDocument();
        expect(screen.getByText('2 validated')).toBeInTheDocument();
    });

    it('offers the binned export only to a user who is a member of none of the projects', async () => {
        renderPage();

        const products = within(await screen.findByRole('radiogroup', { name: 'Export product' }));
        expect(products.getByRole('radio', { name: 'Binned export' })).toBeChecked();
        expect(products.getByRole('radio', { name: 'Archive recovery' })).toBeDisabled();
        expect(screen.getByText(/Only for the projects you are a member or manager of: no sample of your selection\./)).toBeInTheDocument();
        expect(products.getAllByRole('radio')).toHaveLength(2);
        // Announced, not offered yet.
        for (const name of ['Custom bin bounds', 'EcoTaxa classification per bin', 'CTD per bin']) {
            expect(screen.getByRole('checkbox', { name })).toBeDisabled();
        }
        expect(screen.getByRole('radio', { name: 'ODV' })).toBeDisabled();
    });

    it('tells how many samples the archive recovery takes when the user belongs to some of the projects only', async () => {
        serveExportSelection({
            ...exploreFixtures.exportSelection,
            archive: { ...exploreFixtures.exportSelection.binned, sample_ids: [101], nb_ctd: 0 },
        });
        const user = userEvent.setup();
        renderPage();

        expect(await screen.findByText(/Limited to the projects you are a member or manager of: 1 sample of 2\./)).toBeInTheDocument();
        await user.click(screen.getByRole('radio', { name: 'Archive recovery' }));
        expect(screen.getByText('1 sample in 1 project')).toBeInTheDocument();
        // No sample of the archive has a CTD file.
        expect(screen.getByRole('checkbox', { name: 'CTD files' })).toBeDisabled();
    });

    it('starts the binned export with its default options and follows the task until its archive', async () => {
        const bodies = serveExport('binned');
        const firstPiece = 'Step 1/4 Checks : 2 samples\n';
        let done = false;
        serveTask(
            () => (done
                ? { task_status: 'DONE', task_progress_pct: 100 }
                : { task_progress_pct: 40, task_progress_msg: 'Step 2/4 Particles : 1 of 2 samples' }),
            (from) => {
                if (from === 0) return firstPiece;
                return done && from === firstPiece.length
                    ? 'WARNING Step 2/4 Particles : sample tara_002 has no pivot file, it is left out\nStep 4/4 Archive : done\n'
                    : '';
            },
        );
        const user = userEvent.setup();
        renderPage();

        const content = within(await screen.findByRole('list', { name: 'Content of the archive' }));
        expect(content.getByText('ecopart_export_binned_<task>.zip')).toBeInTheDocument();
        expect(content.getByText('particles.tsv')).toBeInTheDocument();
        expect(content.getByText('projects.tsv')).toBeInTheDocument();
        expect(content.getByText('samples.tsv')).toBeInTheDocument();
        expect(screen.getByText('2 samples in 1 project')).toBeInTheDocument();
        // 600 dbar by steps of 5 m, and the last bin of each of the 2 profiles.
        expect(screen.getByText('5 m depth bins · about 122 rows for the depth profiles')).toBeInTheDocument();
        expect(screen.getByText(/45 size classes × 4 quantities = 180 columns/)).toBeInTheDocument();
        // No time series in the selection: their bin is not asked.
        expect(screen.getByRole('textbox', { name: 'Depth bin' })).toBeEnabled();
        expect(screen.getByRole('combobox', { name: 'Time bin' })).toHaveAttribute('aria-disabled', 'true');

        await user.click(await startButton());

        // The same notification as the other task launches: the task and the Tasks page are one click away.
        const taskLink = await screen.findByRole('link', { name: '#77' });
        const notification = taskLink.closest<HTMLElement>('[role="alert"]')!;
        expect(notification).toHaveTextContent('Export task #77 started successfully! You can check its progress here or on the Tasks page.');
        expect(taskLink).toHaveAttribute('href', '/tasks/77');
        expect(within(notification).getByRole('link', { name: 'Tasks page' })).toHaveAttribute('href', '/tasks');
        expect(bodies).toEqual([{
            sample_ids: [101, 102], bin_mode: 'auto', bin_size_m: 5, bin_size_h: 1, size_classes: 'detailed', format: 'tsv',
        }]);
        expect(readStartedExport()).toEqual({ task_id: 77, description: 'Binned export · 2 samples · 5 m · Detailed classes · TSV' });

        expect(screen.getByRole('heading', { name: 'Export task #77' })).toBeInTheDocument();
        expect(screen.getByText('Binned export · 2 samples · 5 m · Detailed classes · TSV')).toBeInTheDocument();
        expect(await screen.findByText('40 % · Step 2/4 Particles : 1 of 2 samples')).toBeInTheDocument();
        expect(await screen.findByText('Last log line: Step 1/4 Checks : 2 samples')).toBeInTheDocument();
        expect(screen.getByRole('progressbar', { name: 'Progress of export task 77' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Open task' })).toHaveAttribute('href', '/tasks/77');
        expect(screen.getByRole('link', { name: 'View log' })).toHaveAttribute('href', '/tasks/77/logfile');
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Download archive' })).not.toBeInTheDocument();

        done = true;
        const download = await screen.findByRole('button', { name: 'Download archive' });
        expect(screen.getByText('Done')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
        expect(screen.queryByRole('progressbar', { name: 'Progress of export task 77' })).not.toBeInTheDocument();
        // What the task left out is read in its log.
        expect(await screen.findByText('1 warning in the log')).toBeInTheDocument();
        expect(screen.getByText('WARNING Step 2/4 Particles : sample tara_002 has no pivot file, it is left out')).toBeInTheDocument();

        await user.click(download);
        expect(downloadTaskFile).toHaveBeenCalledWith(77);
    });

    it('sends the options chosen for the binned export', async () => {
        const bodies = serveExport('binned');
        serveTask(() => ({ task_status: 'PENDING' }));
        const user = userEvent.setup();
        renderPage();

        await user.click(await screen.findByRole('radio', { name: 'Reduced (15 classes)' }));
        expect(screen.getByText(/15 size classes × 4 quantities = 60 columns/)).toBeInTheDocument();

        await user.click(screen.getByRole('radio', { name: 'Parquet' }));
        const content = within(screen.getByRole('list', { name: 'Content of the archive' }));
        // Parquet is for the particle table only: the metadata tables stay TSV.
        expect(content.getByText('particles.parquet')).toBeInTheDocument();
        expect(content.getByText('projects.tsv')).toBeInTheDocument();
        expect(content.getByText('samples.tsv')).toBeInTheDocument();
        expect(content.queryByText('samples.parquet')).not.toBeInTheDocument();
        expect(screen.getByText('Parquet for the particle table, TSV for the metadata tables')).toBeInTheDocument();

        const depthBin = screen.getByRole('textbox', { name: 'Depth bin' });
        await user.clear(depthBin);
        await user.type(depthBin, '20');
        expect(screen.getByText('20 m depth bins · about 32 rows for the depth profiles')).toBeInTheDocument();

        // Every sample by time: the depth bin no longer counts, and no row estimate is given.
        await user.click(screen.getByRole('radio', { name: 'Time for every sample' }));
        expect(screen.getByText('1 h time bins')).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Depth bin' })).toBeDisabled();

        await user.click(await startButton());

        await waitFor(() => expect(bodies).toEqual([{
            sample_ids: [101, 102], bin_mode: 'time', bin_size_m: 20, bin_size_h: 1, size_classes: 'reduced', format: 'parquet',
        }]));
        expect(await screen.findByText('Binned export · 2 samples · 1 h · Reduced classes · Parquet')).toBeInTheDocument();
    });

    it('starts the archive recovery of a member with the components kept', async () => {
        serveExportSelection(exploreFixtures.memberExportSelection);
        const bodies = serveExport('archive');
        serveTask(() => ({ task_type: 'EXPORT_RAW', task_status: 'PENDING' }));
        const user = userEvent.setup();
        renderPage();

        const archive = await screen.findByRole('radio', { name: 'Archive recovery' });
        expect(archive).toBeEnabled();
        expect(screen.queryByText(/member or manager of/)).not.toBeInTheDocument();
        await user.click(archive);

        expect(screen.getByRole('checkbox', { name: 'Sample and project metadata' })).toBeDisabled();
        expect(screen.getByRole('checkbox', { name: 'Sample and project metadata' })).toBeChecked();
        // One of the two samples has a CTD file.
        expect(screen.getByText('1 sample of 2')).toBeInTheDocument();
        const content = within(screen.getByRole('list', { name: 'Content of the archive' }));
        expect(content.getByText('ecopart_export_raw_<task>.zip')).toBeInTheDocument();
        expect(content.getByText('images/')).toBeInTheDocument();
        expect(screen.getByText('Metadata · Particle data · Vignettes · Instrument configuration · CTD · EcoTaxa')).toBeInTheDocument();
        // No format to choose: the metadata tables are always TSV, the other files are copied as imported.
        expect(screen.queryByRole('radio', { name: 'Parquet' })).not.toBeInTheDocument();
        expect(screen.getByText('TSV for the metadata tables')).toBeInTheDocument();

        await user.click(screen.getByRole('checkbox', { name: 'Vignettes' }));
        expect(content.queryByText('images/')).not.toBeInTheDocument();
        await user.click(screen.getByRole('checkbox', { name: 'Exclude not living categories' }));

        await user.click(await startButton());

        await waitFor(() => expect(bodies).toEqual([{
            sample_ids: [101, 102],
            export_types: ['metadata', 'lpm', 'instrument_config', 'ctd', 'ecotaxa'],
            ecotaxa_exclude_not_living: true,
        }]));
        expect(await screen.findByRole('heading', { name: 'Export task #77' })).toBeInTheDocument();
        expect(screen.getByText('Archive recovery · 2 samples · 5 components')).toBeInTheDocument();
    });

    it('tells why the export could not be started, and starts no task', async () => {
        server.use(http.post('*/exports/binned', () => HttpResponse.json({ errors: ['Too many samples: 500000 at most'] }, { status: 400 })));
        const user = userEvent.setup();
        renderPage();

        await user.click(await startButton());

        expect(await screen.findByText(/Too many samples: 500000 at most/)).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Export task #77' })).not.toBeInTheDocument();
        expect(readStartedExport()).toBeNull();
        expect(screen.getByRole('button', { name: 'Start export' })).toBeEnabled();
    });

    it.each([
        ['the gateway answers in place of the server', () => new HttpResponse('<html><h1>504 Gateway Time-out</h1></html>', { status: 504, headers: { 'Content-Type': 'text/html' } }),
            'The server took too long to answer (HTTP 504).'],
        ['the connection is lost before the answer', () => HttpResponse.error(), 'The server could not be reached, or its answer was lost.'],
    ])('tells that the export may have started when %s, and points to the Tasks page', async (_label, answer, reason) => {
        server.use(http.post('*/exports/binned', answer));
        const user = userEvent.setup();
        renderPage();

        await user.click(await startButton());

        const tasksLink = await screen.findByRole('link', { name: 'Tasks page' });
        expect(tasksLink).toHaveAttribute('href', '/tasks');
        expect(tasksLink.closest('[role="alert"]'))
            .toHaveTextContent(`${reason} The export may have started anyway: check the Tasks page before starting it again.`);
        expect(screen.queryByText(/HTTP Error: 504/)).not.toBeInTheDocument();
        // The task is not known here: nothing is followed, and the export can be started again once checked.
        expect(screen.queryByRole('heading', { name: 'Export task #77' })).not.toBeInTheDocument();
        expect(readStartedExport()).toBeNull();
        expect(screen.getByRole('button', { name: 'Start export' })).toBeEnabled();
    });

    it('cancels the running task and tells how it ended', async () => {
        saveStartedExport({ task_id: 77, description: 'Binned export · 2 samples · 5 m · Detailed classes · TSV' });
        let cancelled = false;
        serveTask(() => (cancelled
            ? { task_status: 'CANCELLED', task_progress_msg: 'Cancelled by John Doe at step 2/4' }
            : { task_progress_pct: 10 }));
        server.use(http.post('*/tasks/77/cancel', () => {
            cancelled = true;
            return HttpResponse.json(makeTask({ task_status: 'CANCELLING' }));
        }));
        const user = userEvent.setup();
        renderPage();

        await user.click(await screen.findByRole('button', { name: 'Cancel' }));

        expect(await screen.findByText('Cancelled by John Doe at step 2/4')).toBeInTheDocument();
        expect(screen.getByText('Cancelled')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Download archive' })).not.toBeInTheDocument();
    });

    it('finds the export it started again when the user comes back to the page, and shows why it failed', async () => {
        saveStartedExport({ task_id: 77, description: 'Binned export · 2 samples · 5 m · Detailed classes · TSV' });
        serveTask(() => ({ task_status: 'ERROR', task_error: 'No particle data could be read for the selected samples.' }));
        renderPage();

        expect(screen.getByRole('heading', { name: 'Export task #77' })).toBeInTheDocument();
        expect(screen.getByText('Binned export · 2 samples · 5 m · Detailed classes · TSV')).toBeInTheDocument();
        expect(await screen.findByText('No particle data could be read for the selected samples.')).toBeInTheDocument();
        expect(screen.getByText('Failed')).toBeInTheDocument();
        // Another export of the same selection can be started.
        expect(await startButton()).toBeEnabled();
    });

    it('offers no export when no sample may be exported, and lists the projects to ask access to', async () => {
        serveExportSelection({
            nb_samples: 2,
            binned: exploreFixtures.emptyExportSubset,
            archive: exploreFixtures.emptyExportSubset,
            left_out: { not_allowed: { nb_samples: 2, projects: [exploreFixtures.taraRow] }, not_validated: { nb_samples: 0 } },
        });
        renderPage();

        expect(await screen.findByText(/No sample of this selection can be exported/)).toBeInTheDocument();
        expect(screen.getByText('2 samples match your criteria, 0 can be exported.')).toBeInTheDocument();
        expect(screen.getByText(/2 samples are in a project you cannot export from/)).toBeInTheDocument();
        expect(screen.getByText(/Tara Oceans 2009 \[1\], 2 samples/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Request access' })).toHaveAttribute('href', expect.stringMatching(/^mailto:.+@/));
        expect(screen.queryByText(/has not passed visual QC/)).not.toBeInTheDocument();
        expect(screen.queryByRole('radiogroup', { name: 'Export product' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start export' })).not.toBeInTheDocument();
    });

    it('says that samples may still join a Classification state selection once EcoTaxa is read', async () => {
        serveExportSelection({
            ...exploreFixtures.exportSelection,
            left_out: { ...exploreFixtures.exportSelection.left_out, classification_pending: { nb_samples: 3 } },
        });
        renderPage();

        expect(await screen.findByText(/3 more samples may match the Classification state criterion/)).toBeInTheDocument();
    });

    it('says so when the exportable samples cannot be read', async () => {
        server.use(http.post('*/explore/export-selection', () => HttpResponse.json({ errors: ['Explore is busy, try again'] }, { status: 500 })));
        renderPage();

        expect(await screen.findByText(/Explore is busy, try again/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start export' })).not.toBeInTheDocument();
    });

    it('gives the selection back to Explore from its two buttons', async () => {
        const user = userEvent.setup();
        const first = renderPage();
        await user.click(screen.getByRole('button', { name: 'Back to Explore data · Exportable selection' }));
        expect(screen.getByTestId('explore')).toHaveTextContent('/explore/exportable {"restoreSelection":true}');
        first.unmount();

        renderPage();
        await user.click(screen.getByRole('button', { name: 'Modify selection' }));
        expect(screen.getByTestId('explore')).toHaveTextContent('/explore/exportable {"restoreSelection":true}');
    });

    it('opened from a project page, goes back to the project, and still modifies the selection in Explore', async () => {
        const user = userEvent.setup();
        const fromProject = () => renderWithRouter(
            <Routes>
                <Route path="/explore/export" element={<ExportSelectionPage />} />
                <Route path="/explore/:tabName?" element={<ExploreStandIn />} />
                <Route path="/projects/:id/:tabName" element={<div data-testid="project">project page</div>} />
            </Routes>,
            { route: '/explore/export', state: { backTo: { path: '/projects/1/stats', label: 'Back to project' } } },
        );

        const first = fromProject();
        expect(screen.queryByRole('button', { name: 'Back to Explore data · Exportable selection' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Back to project' }));
        expect(screen.getByTestId('project')).toBeInTheDocument();
        first.unmount();

        fromProject();
        await user.click(screen.getByRole('button', { name: 'Modify selection' }));
        expect(screen.getByTestId('explore')).toHaveTextContent('/explore/exportable {"restoreSelection":true}');
    });
});
