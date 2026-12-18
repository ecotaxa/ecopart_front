import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';

// The map is replaced by a stand-in, memoized like the real one, which reports its renders.
const mapRendered = vi.hoisted(() => vi.fn());
vi.mock('../components/ExploreMap', async () => {
    const { memo } = await import('react');
    return {
        default: memo(function ExploreMapStandIn() {
            mapRendered();
            return <div data-testid="explore-map" />;
        }),
    };
});
vi.mock('@/shared/api/referenceData.hooks', () => ({
    useInstrumentModels: () => ({ data: [] }),
}));

import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';
import { ecotaxaHandler, exploreFixtures } from '@/test/msw/explore.handlers';
import { loginAsUser, logoutUser } from '@/test/helpers/auth.helpers';
import { ECOTAXA_POLL_MS } from '../hooks/useExploreData';
import { PRESSURE_FILTER_HELP, createEmptyDraft, toFilters } from '../utils/exploreFilters';
import { readExploreSelection, saveExploreSelection } from '../utils/exportSelection';
import ExplorePage from './ExplorePage';

const renderPage = (route = '/explore') => renderWithRouter(
    <Routes>
        <Route path="/explore/:tabName?" element={<ExplorePage />} />
    </Routes>,
    { route },
);

const UNAVAILABLE = /explore data service is not available yet/;

/** Paths of the requests sent to the backend. */
let requests: string[] = [];
const callsTo = (path: string) => requests.filter((requested) => requested === path);

const counter = (label: string) => screen.getByText(label, { selector: 'div' }).parentElement!;
const progress = () => screen.queryByRole('progressbar', { name: 'Loading the explore data' });
const PARTIAL_NOTE = /EcoTaxa statistics are being read for/;

describe('ExplorePage', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    beforeEach(() => {
        // The selection handed over to the export page stays in the tab.
        window.sessionStorage.clear();
        loginAsUser();
        requests = [];
        server.events.removeAllListeners('request:start');
        server.events.on('request:start', ({ request }) => {
            requests.push(new URL(request.url).pathname);
        });
    });

    it('opens on the stats of both sample types with empty criteria and counters', async () => {
        renderPage();

        expect(screen.getByRole('heading', { name: 'Explore data' })).toBeInTheDocument();
        expect(screen.getByRole('checkbox', { name: 'Depth' })).toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'Time' })).toBeChecked();
        expect(screen.getByRole('tab', { name: /Selected data stats/ })).toHaveAttribute('aria-selected', 'true');
        expect(await screen.findByTestId('explore-map')).toBeInTheDocument();

        expect(screen.getByLabelText('North')).toHaveValue('');
        for (const label of ['Projects', 'Samples', 'Particles', 'Images']) {
            expect(within(counter(label)).getByText('—')).toBeInTheDocument();
        }
        expect(screen.getByText(/Set your data selection criteria/)).toBeInTheDocument();
    });

    it('loads the projects of the filter without warning that the service is missing', async () => {
        const user = userEvent.setup();
        renderPage();

        // No warning while the first answer is on its way.
        expect(progress()).toBeInTheDocument();
        expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
        await waitFor(() => expect(progress()).not.toBeInTheDocument());
        expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();

        await user.click(screen.getByRole('combobox', { name: 'EcoPart' }));
        expect(await screen.findByRole('option', { name: 'Tara Oceans 2009 (120)' })).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'Green Edge 2016 (45)' })).toBeInTheDocument();
        // Before any filter, the map asks for every sample; the selection is not asked for.
        expect(callsTo('/explore/map')).toHaveLength(1);
        expect(callsTo('/explore/selection')).toHaveLength(0);
    });

    it('leaves the map alone when only the tab changes', async () => {
        const user = userEvent.setup();
        renderPage();
        await waitFor(() => expect(progress()).not.toBeInTheDocument());
        const renders = mapRendered.mock.calls.length;

        await user.click(screen.getByRole('tab', { name: /Selected data graphs/ }));
        expect(screen.getByRole('tab', { name: /Selected data graphs/ })).toHaveAttribute('aria-selected', 'true');
        await user.click(screen.getByRole('tab', { name: /Exportable selection/ }));
        expect(await screen.findByRole('heading', { name: 'Exportable selection' })).toBeInTheDocument();

        expect(mapRendered).toHaveBeenCalledTimes(renders);
    });

    it('warns that the explore service is missing when the backend has no explore route', async () => {
        server.use(http.all('*/explore/*', () => new HttpResponse(null, { status: 404 })));
        renderPage();

        expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
        expect(screen.queryByText(/HTTP Error/)).not.toBeInTheDocument();
    });

    it('applies the criteria only with "Apply filters", once they are valid', async () => {
        const user = userEvent.setup();
        renderPage();

        const apply = screen.getByRole('button', { name: 'Apply filters' });
        await user.type(screen.getByLabelText('North'), '95');
        expect(apply).toBeDisabled();
        expect(screen.getByText('Fill the four coordinates, or none.')).toBeInTheDocument();

        await user.click(screen.getAllByRole('button', { name: 'Clear' })[2]);
        expect(apply).toBeEnabled();
        await user.click(apply);

        expect(screen.queryByText(/Set your data selection criteria/)).not.toBeInTheDocument();
        // Nothing changed since: applying again is pointless.
        expect(apply).toBeDisabled();
    });

    it('opens on the projects of the route with their filter applied, as the project pages link to it', async () => {
        const selectionBodies: { mode: string; filters: { project_ids: number[] } | null }[] = [];
        server.events.on('request:start', async ({ request }) => {
            if (new URL(request.url).pathname === '/explore/selection') selectionBodies.push(await request.clone().json());
        });
        const user = userEvent.setup();
        renderPage('/explore?projects=1');

        expect(await screen.findByRole('button', { name: 'Tara Oceans 2009 (120)' })).toBeInTheDocument();
        expect(screen.queryByText(/Set your data selection criteria/)).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();
        await waitFor(() => expect(selectionBodies).toHaveLength(1));
        expect(selectionBodies[0]).toMatchObject({ mode: 'all', filters: { project_ids: [1] } });

        // Narrowing the sample type keeps the filter.
        await user.click(screen.getByRole('checkbox', { name: 'Depth' }));
        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        await waitFor(() => expect(selectionBodies).toHaveLength(2));
        expect(selectionBodies[1]).toMatchObject({ mode: 'time', filters: { project_ids: [1] } });
        expect(screen.getByRole('button', { name: 'Tara Oceans 2009 (120)' })).toBeInTheDocument();
    });

    it('shows the counters, projects and EcoTaxa categories of the selection once applied', async () => {
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));

        await waitFor(() => expect(within(counter('Particles')).getByText('125K')).toBeInTheDocument());
        expect(within(counter('Projects')).getByText('2')).toBeInTheDocument();
        expect(within(counter('Samples')).getByText('3')).toBeInTheDocument();
        expect(within(counter('Images')).getByText('4.2K')).toBeInTheDocument();
        expect(screen.getByText('Tara Oceans 2009 [1]')).toBeInTheDocument();
        expect(await screen.findByText('Rhizaria')).toBeInTheDocument();
        expect(screen.queryByText(PARTIAL_NOTE)).not.toBeInTheDocument();
    });

    it('says the EcoTaxa figures cover only some samples until the backend has read them all', async () => {
        // Only the intervals are faked (the EcoTaxa polling), still running with the clock.
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'], shouldAdvanceTime: true });
        server.use(ecotaxaHandler(1));
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        expect(await screen.findByText(
            'EcoTaxa statistics are being read for 2 samples, the figures below cover the others and will complete shortly.',
        )).toBeInTheDocument();
        expect(screen.getByText('Copepoda')).toBeInTheDocument();
        expect(screen.queryByText('Rhizaria')).not.toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: /Exportable selection/ }));
        expect(await screen.findByText(/EcoTaxa statistics are being read for 1 sample,/)).toBeInTheDocument();

        await user.click(screen.getByRole('tab', { name: /Selected data stats/ }));
        act(() => vi.advanceTimersByTime(ECOTAXA_POLL_MS));
        expect(await screen.findByText('Rhizaria')).toBeInTheDocument();
        expect(screen.queryByText(PARTIAL_NOTE)).not.toBeInTheDocument();
        expect(callsTo('/explore/ecotaxa')).toHaveLength(2);
    });

    it('says which samples the Classification state filter still waits for, and completes the selection once EcoTaxa is read', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'], shouldAdvanceTime: true });
        let answers = 0;
        server.use(http.post('*/explore/selection', () => HttpResponse.json({ ...exploreFixtures.selection, classification_pending: answers++ === 0 ? 2 : 0 })));
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getByRole('radio', { name: 'Sample fully validated' }));
        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        expect(await screen.findByText(/2 samples are not in the selection yet: the Classification state filter waits/)).toBeInTheDocument();
        await waitFor(() => expect(callsTo('/explore/map')).toHaveLength(2));

        act(() => vi.advanceTimersByTime(ECOTAXA_POLL_MS));
        await waitFor(() => expect(screen.queryByText(/not in the selection yet/)).not.toBeInTheDocument());
        expect(callsTo('/explore/selection')).toHaveLength(2);
        // The map follows the answer that completes the selection.
        await waitFor(() => expect(callsTo('/explore/map')).toHaveLength(3));
    });

    it('shows the message of a failed request', async () => {
        const user = userEvent.setup();
        server.use(http.post('*/explore/selection', () => HttpResponse.json({ message: 'Database is locked' }, { status: 500 })));
        renderPage();

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        expect(await screen.findByText('Database is locked')).toBeInTheDocument();
    });
    it('applies the sample types with the other criteria', async () => {
        const user = userEvent.setup();
        renderPage('/explore/exportable');
        expect(screen.getByRole('heading', { name: 'Exportable selection' })).toBeInTheDocument();
        // The data aggregation is on the graphs tab, not in the criteria.
        expect(screen.queryByText('Pressure bin')).not.toBeInTheDocument();

        await user.click(screen.getByRole('checkbox', { name: 'Depth' }));
        await user.click(screen.getByRole('checkbox', { name: 'Time' }));
        expect(screen.getByText('Check at least one sample type.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();

        await user.click(screen.getByRole('checkbox', { name: 'Time' }));
        expect(screen.queryByText('Check at least one sample type.')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        await waitFor(() => expect(callsTo('/explore/selection')).toHaveLength(1));
        await waitFor(() => expect(screen.getByRole('button', { name: /Export selection/ })).toBeEnabled());
    });

    it('keeps only my projects when no status is checked, and needs a status once My projects is unchecked too', async () => {
        const bodies: { filters: { privacy_statuses: string[]; my_projects: boolean } | null }[] = [];
        server.events.on('request:start', async ({ request }) => {
            if (new URL(request.url).pathname === '/explore/selection') bodies.push(await request.clone().json());
        });
        const user = userEvent.setup();
        renderPage();

        // fireEvent rather than userEvent: four clicks on the whole page, kept under the test timeout.
        for (const status of ['Private', 'Visible', 'Public', 'Open']) fireEvent.click(screen.getByRole('checkbox', { name: status }));
        expect(screen.queryByText('Check at least one status, or "Also my projects, whatever their status".')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        await waitFor(() => expect(bodies).toHaveLength(1));
        expect(bodies[0]).toMatchObject({ filters: { privacy_statuses: [], my_projects: true } });

        fireEvent.click(screen.getByRole('checkbox', { name: 'Also my projects, whatever their status' }));
        expect(screen.getByText('Check at least one status, or "Also my projects, whatever their status".')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();
    });

    it('draws the graphs of the selection, with the warnings of the backend', async () => {
        const user = userEvent.setup();
        renderPage('/explore/graphs');

        await user.click(screen.getByRole('checkbox', { name: 'Time' }));
        await user.click(screen.getByRole('button', { name: 'Apply filters' }));

        const abundance = await screen.findByRole('region', { name: 'Particles abundance' });
        // No size class is drawn until picked: the "All" preset draws every class of the selection.
        await user.click(await within(abundance).findByRole('button', { name: 'All' }));
        expect(within(abundance).getByRole('img', { name: 'Particles abundance: 64-128 µm' })).toBeInTheDocument();
        expect(within(abundance).getByRole('img', { name: 'Particles abundance: 128-256 µm' })).toBeInTheDocument();
        expect(within(screen.getByRole('region', { name: 'CTD data' })).getByRole('img', { name: 'CTD data: chloro fluo' })).toBeInTheDocument();
        expect(screen.getByText('1 sample of a private project is not drawn')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Selected data graphs' })).toBeInTheDocument();
        expect(callsTo('/explore/graphs')).toHaveLength(1);
    });

    it('switches the particle graphs to the detailed histogram of legacy EcoPart', async () => {
        const user = userEvent.setup();
        loginAsUser();
        renderPage('/explore/graphs');

        await user.click(screen.getByRole('checkbox', { name: 'Time' }));
        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        const abundance = await screen.findByRole('region', { name: 'Particles abundance' });
        expect(await within(abundance).findByRole('button', { name: 'UVP class 6-12' })).toBeInTheDocument();

        await user.click(screen.getByRole('radio', { name: 'Detailed (45 classes)' }));
        await user.click(await within(abundance).findByRole('button', { name: 'UVP class 17-45' }));
        expect(within(abundance).getByRole('img', { name: 'Particles abundance: 64-80.6 µm' })).toBeInTheDocument();
        expect(within(abundance).getByRole('img', { name: 'Particles abundance: 102-128 µm' })).toBeInTheDocument();
        expect(within(abundance).getByText('19 : 64-80.6 µm')).toBeInTheDocument();
        expect(callsTo('/explore/graphs')).toHaveLength(2);
    });

    it('draws one block of graphs per sample type when both are searched', async () => {
        const user = userEvent.setup();
        loginAsUser();
        renderPage('/explore/graphs');

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        expect(await screen.findByRole('heading', { name: 'Selected data graphs: depth profiles' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Selected data graphs: time series' })).toBeInTheDocument();
        // Each block has the bin of its own axis.
        expect(screen.getByRole('slider', { name: 'Pressure bin' })).toBeInTheDocument();
        expect(screen.getByRole('slider', { name: 'Time bin' })).toBeInTheDocument();
        await waitFor(() => expect(screen.getAllByText('1 sample of a private project is not drawn')).toHaveLength(2));
        expect(callsTo('/explore/graphs')).toHaveLength(2);
    });

    it('shows random images of the exportable selection once asked, and asks for others on refresh', async () => {
        const user = userEvent.setup();
        renderPage('/explore/exportable');

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        const load = await screen.findByRole('button', { name: 'Load random images' });
        await waitFor(() => expect(load).toBeEnabled());
        expect(callsTo('/explore/images')).toHaveLength(0);
        expect(screen.queryByRole('button', { name: 'Other random images' })).not.toBeInTheDocument();

        await user.click(load);
        expect(await screen.findAllByRole('img', { name: /^Object / })).toHaveLength(4);
        expect(screen.getByText('tara_001 · 12.5 m')).toBeInTheDocument();
        expect(callsTo('/explore/images')).toHaveLength(1);

        await user.click(screen.getByRole('button', { name: 'Other random images' }));
        await waitFor(() => expect(callsTo('/explore/images')).toHaveLength(2));
    });

    it('also shows the random images on the stats tab once asked, the refresh button waiting for the answer', async () => {
        let answer: () => void = () => undefined;
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        const load = await screen.findByRole('button', { name: 'Load random images' });
        await waitFor(() => expect(load).toBeEnabled());
        await user.click(load);
        expect(await screen.findAllByRole('img', { name: /^Object / })).toHaveLength(4);

        server.use(http.post('*/explore/images', async () => {
            await new Promise<void>((resolve) => { answer = resolve; });
            return HttpResponse.json({ images: [] });
        }));
        const refresh = screen.getByRole('button', { name: 'Other random images' });
        await user.click(refresh);
        await waitFor(() => expect(refresh).toBeDisabled());
        answer();
        await waitFor(() => expect(refresh).toBeEnabled());
        expect(callsTo('/explore/images')).toHaveLength(2);
    });

    it('links each selected project to its page, in a new tab', async () => {
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getByRole('button', { name: 'Apply filters' }));
        const link = await screen.findByRole('link', { name: 'Tara Oceans 2009 [1]' });
        expect(link).toHaveAttribute('href', '/projects/1/stats');
        expect(link).toHaveAttribute('target', '_blank');
    });

    it('applies a typed pressure range, and says the data of the samples kept are not cut to it', async () => {
        const bodies: { filters: { pressure_range: [number, number] | null } | null }[] = [];
        server.events.on('request:start', async ({ request }) => {
            if (new URL(request.url).pathname === '/explore/selection') bodies.push(await request.clone().json());
        });
        const user = userEvent.setup();
        renderPage();

        const pressure = screen.getByRole('region', { name: 'Pressure' });
        expect(within(pressure).getByLabelText(PRESSURE_FILTER_HELP)).toBeInTheDocument();
        const min = within(pressure).getByRole('textbox', { name: 'Min' });
        await user.clear(min);
        await user.type(min, '200');
        expect(within(pressure).getByRole('slider', { name: 'Minimum pressure' })).toHaveAttribute('aria-valuenow', '200');
        await user.click(screen.getByRole('button', { name: 'Apply filters' }));

        await waitFor(() => expect(bodies).toHaveLength(1));
        expect(bodies[0].filters?.pressure_range).toEqual([200, 6000]);
    });

    describe('with the export page', () => {
        /** Explore between a page that links to it and the export page. */
        const renderBetween = (route: string) => renderWithRouter(
            <Routes>
                <Route
                    path="/from"
                    element={(
                        <>
                            <Link to="/explore/exportable">Explore data</Link>
                            <Link to="/explore/exportable" state={{ restoreSelection: true }}>Modify selection</Link>
                        </>
                    )}
                />
                <Route path="/explore/export" element={<div data-testid="export-page" />} />
                <Route path="/explore/:tabName?" element={<ExplorePage />} />
            </Routes>,
            { route },
        );

        /** What an earlier click on "Export selection" left: the depth profiles of a project. */
        const handOver = (projectId = 1) => saveExploreSelection({
            filters: { ...toFilters(createEmptyDraft()), project_ids: [projectId], sample_types: ['depth'] },
            aggregation: { pressure_bin: 10, time_bin: 2 },
            size_classes: { depth: 'detailed', time: 'reduced' },
            selected_at: '2026-12-14T09:30:00.000Z',
        });

        const captureSelectionBodies = () => {
            const bodies: { mode: string; filters: { project_ids: number[] } | null }[] = [];
            server.events.on('request:start', async ({ request }) => {
                if (new URL(request.url).pathname === '/explore/selection') bodies.push(await request.clone().json());
            });
            return bodies;
        };

        it('hands the applied selection over when "Export selection" is clicked', async () => {
            const user = userEvent.setup();
            renderBetween('/explore/exportable');

            await user.click(screen.getByRole('checkbox', { name: 'Time' }));
            await user.click(screen.getByRole('button', { name: 'Apply filters' }));
            const exportButton = screen.getByRole('button', { name: /Export selection/ });
            await waitFor(() => expect(exportButton).toBeEnabled());
            expect(readExploreSelection()).toBeNull();
            await user.click(exportButton);

            expect(screen.getByTestId('export-page')).toBeInTheDocument();
            const handedOver = readExploreSelection();
            expect(handedOver).toMatchObject({
                filters: { sample_types: ['depth'], project_ids: [] },
                aggregation: { pressure_bin: 5, time_bin: 1 },
                size_classes: { depth: 'reduced', time: 'reduced' },
            });
            expect(Number.isNaN(Date.parse(handedOver!.selected_at))).toBe(false);
        });

        it('gets its criteria back, already applied, when the export page sends back to it', async () => {
            handOver();
            const bodies = captureSelectionBodies();
            const user = userEvent.setup();
            renderBetween('/from');

            await user.click(screen.getByRole('link', { name: 'Modify selection' }));

            expect(screen.getByRole('heading', { name: 'Exportable selection' })).toBeInTheDocument();
            expect(screen.getByRole('checkbox', { name: 'Depth' })).toBeChecked();
            expect(screen.getByRole('checkbox', { name: 'Time' })).not.toBeChecked();
            expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();
            expect(await screen.findByRole('button', { name: 'Tara Oceans 2009 (120)' })).toBeInTheDocument();
            await waitFor(() => expect(bodies).toHaveLength(1));
            expect(bodies[0]).toMatchObject({ mode: 'depth', filters: { project_ids: [1] } });
            await waitFor(() => expect(screen.getByRole('button', { name: /Export selection/ })).toBeEnabled());
            // Kept: the export page may be opened again with the browser Forward button.
            expect(readExploreSelection()).not.toBeNull();
        });

        it('gets them back with the Back button of the browser too', async () => {
            handOver();
            const bodies = captureSelectionBodies();
            // The first entry of the history is read as a Back or a reload.
            renderBetween('/explore/exportable');

            expect(screen.getByRole('checkbox', { name: 'Time' })).not.toBeChecked();
            expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();
            await waitFor(() => expect(bodies).toHaveLength(1));
            expect(bodies[0]).toMatchObject({ mode: 'depth', filters: { project_ids: [1] } });
        });

        it('opens empty when reached by a link, whatever was handed over before', async () => {
            handOver();
            const user = userEvent.setup();
            renderBetween('/from');

            await user.click(screen.getByRole('link', { name: 'Explore data' }));

            expect(screen.getByRole('heading', { name: 'Exportable selection' })).toBeInTheDocument();
            expect(screen.getByRole('checkbox', { name: 'Time' })).toBeChecked();
            expect(screen.getByRole('button', { name: 'Apply filters' })).toBeEnabled();
            expect(screen.getByRole('button', { name: /Export selection/ })).toBeDisabled();
            await waitFor(() => expect(callsTo('/explore/projects')).toHaveLength(1));
            expect(callsTo('/explore/selection')).toHaveLength(0);
        });

        it('lets the projects of the route win over a handed-over selection', async () => {
            handOver(2);
            const bodies = captureSelectionBodies();
            renderBetween('/explore?projects=1');

            expect(screen.getByRole('checkbox', { name: 'Time' })).toBeChecked();
            await waitFor(() => expect(bodies).toHaveLength(1));
            expect(bodies[0]).toMatchObject({ mode: 'all', filters: { project_ids: [1] } });
        });

        it('forgets the handed-over selection once other criteria are applied, or all are cleared', async () => {
            handOver();
            const user = userEvent.setup();
            renderBetween('/explore/exportable');

            await user.click(screen.getByRole('checkbox', { name: 'Time' }));
            expect(readExploreSelection()).not.toBeNull();
            await user.click(screen.getByRole('button', { name: 'Apply filters' }));
            expect(readExploreSelection()).toBeNull();

            handOver();
            await user.click(screen.getByRole('button', { name: 'Clear all' }));
            expect(readExploreSelection()).toBeNull();
            expect(screen.getByRole('button', { name: /Export selection/ })).toBeDisabled();
        });
    });

    describe('for an anonymous visitor', () => {
        beforeEach(() => {
            logoutUser();
        });

        it('opens the three tabs on the selection', async () => {
            const user = userEvent.setup();
            renderPage();

            await user.click(screen.getByRole('button', { name: 'Apply filters' }));
            await waitFor(() => expect(within(counter('Samples')).getByText('3')).toBeInTheDocument());

            await user.click(screen.getByRole('tab', { name: /Selected data graphs/ }));
            expect(await screen.findByRole('heading', { name: 'Selected data graphs: depth profiles' })).toBeInTheDocument();
            expect(screen.getByRole('heading', { name: 'Selected data graphs: time series' })).toBeInTheDocument();
            expect((await screen.findAllByRole('region', { name: 'Particles abundance' })).length).toBeGreaterThan(0);
            await waitFor(() => expect(callsTo('/explore/graphs')).toHaveLength(2));

            await user.click(screen.getByRole('tab', { name: /Exportable selection/ }));
            await waitFor(() => expect(within(counter('Samples')).getByText('2')).toBeInTheDocument());
            await user.click(screen.getByRole('button', { name: 'Load random images' }));
            expect(await screen.findAllByRole('img', { name: /^Object / })).toHaveLength(4);
        });

        it('may not export: the button stays disabled once the selection is there, and says to log in', async () => {
            const user = userEvent.setup();
            renderPage('/explore/exportable');

            await user.click(screen.getByRole('button', { name: 'Apply filters' }));
            await waitFor(() => expect(within(counter('Samples')).getByText('2')).toBeInTheDocument());

            const exportButton = screen.getByRole('button', { name: /Export selection/ });
            expect(exportButton).toBeDisabled();
            expect(screen.getByLabelText('Log in to export data')).toContainElement(exportButton);
        });

        it('needs at least one status, "My projects" not being offered', () => {
            renderPage();

            for (const status of ['Private', 'Visible', 'Public', 'Open']) fireEvent.click(screen.getByRole('checkbox', { name: status }));
            expect(screen.getByText('Check at least one status.')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();
        });

        it('offers no "My projects" filter, which only a logged-in user has', () => {
            renderPage();
            expect(screen.queryByRole('checkbox', { name: 'Also my projects, whatever their status' })).not.toBeInTheDocument();

            cleanup();
            loginAsUser();
            renderPage();
            expect(screen.getByRole('checkbox', { name: 'Also my projects, whatever their status' })).toBeInTheDocument();
        });
    });
});
