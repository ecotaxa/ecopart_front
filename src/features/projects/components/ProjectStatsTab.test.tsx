import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useLocation } from 'react-router-dom';

import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';
import { loginAsUser } from '@/test/helpers/auth.helpers';
import { makeEmptyProjectStats, makeProjectStatsFixture } from '@/test/helpers/projectStats.fixtures';
import type { ProjectStats } from '../api/projectStats.api';
import { ProjectStatsTab } from './ProjectStatsTab';

const answerStats = (stats: ProjectStats) =>
    server.use(http.get('*/projects/:projectId/stats', () => HttpResponse.json(stats)));

const renderTab = (props: Partial<React.ComponentProps<typeof ProjectStatsTab>> = {}) =>
    renderWithRouter(<ProjectStatsTab projectId={101} ecoTaxaLinked={true} {...props} />);

const section = (name: string) => screen.getByRole('region', { name });

/** Shows the current path, to check where a click led. */
function LocationProbe() {
    return <div data-testid="location">{useLocation().pathname}</div>;
}

describe('ProjectStatsTab', () => {
    beforeEach(() => {
        loginAsUser();
    });

    // TC-S1: the populated STATS tab, section by section
    it('TC-S1: shows the counters, the privacy timeline, the raw backup, the map, the samples and the EcoTaxa state', async () => {
        answerStats(makeProjectStatsFixture());
        renderTab();

        // Headline counters: the value shown in the card of each label
        expect(await screen.findByText('Stations')).toBeInTheDocument();
        for (const [label, value] of [['Stations', '6'], ['Samples', '56'], ['Particles', '1.3M'], ['Vignettes', '640'], ['Exports', '7']]) {
            const card = screen.getByText(label).closest('.MuiPaper-root') as HTMLElement;
            expect(within(card).getByText(value)).toBeInTheDocument();
        }

        // Privacy timeline: the current step and the four dates
        const privacy = section('Data privacy status');
        expect(within(privacy).getByTestId('InfoOutlinedIcon')).toBeInTheDocument();
        expect(within(privacy).getByText('Private').closest('[aria-current="step"]')).not.toBeNull();
        expect(within(privacy).getByText('2021-05-05')).toBeInTheDocument();
        expect(within(privacy).getByText('2021-07-05')).toBeInTheDocument();
        expect(within(privacy).getByText('2023-05-05')).toBeInTheDocument();
        expect(within(privacy).getByText('2024-05-05')).toBeInTheDocument();

        // Raw backup: three weeks ago, samples imported since
        const backup = section('Raw backup');
        expect(within(backup).getByText('3 weeks ago')).toBeInTheDocument();
        expect(within(backup).getByText(/Samples imported without raw backup/i)).toBeInTheDocument();

        // Map: both kinds of points and the three warnings
        const map = section('Samples distribution');
        expect(within(map).getByText(/Missing 1 CTD file/i)).toBeInTheDocument();
        expect(within(map).getByText(/Mismatch 1 sample GPS coordinates/i)).toBeInTheDocument();
        expect(within(map).getByText(/^1 sample on land$/i)).toBeInTheDocument();
        expect(await within(map).findByRole('button', { name: 'tara_001' })).toBeInTheDocument();
        expect(within(map).getByRole('button', { name: 'tara_001 (CTD)' })).toBeInTheDocument();
        expect(within(map).queryByRole('button', { name: 'tara_003 (CTD)' })).not.toBeInTheDocument();
        expect(within(map).getByText('Sample GPS points')).toBeInTheDocument();
        expect(within(map).getByText('CTD GPS points')).toBeInTheDocument();

        // Samples: types, ranges and the six warnings
        expect(screen.getByText('Number of individual depth samples')).toBeInTheDocument();
        expect(screen.getByText('0m - 3056m')).toBeInTheDocument();
        expect(screen.getByText('42µm - 81mm')).toBeInTheDocument();
        expect(screen.getByText('May 1997 - June 2010')).toBeInTheDocument();
        expect(screen.getByText(/Mismatch in instrument parameters/i)).toBeInTheDocument();
        expect(screen.getByText(/Mismatch instrument specification/i)).toBeInTheDocument();
        expect(screen.getByText(/^Suspicious time range$/i)).toBeInTheDocument();
        expect(screen.getByText(/project longer than a year/i)).toBeInTheDocument();
        expect(screen.getByText(/Suspicious pressure range/i)).toBeInTheDocument();
        expect(screen.getByText(/Unfiltered UVP5HD project/i)).toBeInTheDocument();
        expect(screen.getByText('Maximum sample pressure')).toBeInTheDocument();
        expect(screen.getByText('Pressure slice [db]')).toBeInTheDocument();

        // Acquisition frequency: one row per configured frequency with its period and its samples, the unknown one last
        expect(screen.getByText('Acquisition frequency')).toBeInTheDocument();
        for (const [frequency, period, count] of [['1 Hz', 'May 1997 - February 2009', '40'], ['0.1 Hz', 'March 2009 - June 2010', '14'], ['Unknown', 'Sampling dates unknown', '2']]) {
            const row = screen.getByText(frequency).closest('.MuiStack-root') as HTMLElement;
            expect(within(row).getByText(period)).toBeInTheDocument();
            expect(within(row).getByText(count)).toBeInTheDocument();
        }

        // EcoTaxa: the categories, the object and sample shares, the two warnings
        expect(screen.getByText('Acartiidae')).toBeInTheDocument();
        expect(screen.getByText('Copepoda')).toBeInTheDocument();
        const state = section('EcoTaxa classification state');
        expect(within(state).getByText(/3 samples not imported in EcoTaxa/i)).toBeInTheDocument();
        expect(within(state).getByText(/Classification uncompleted/i)).toBeInTheDocument();
        expect(within(state).getAllByText('50%')).toHaveLength(3); // validated objects, predicted objects, samples fully validated
        expect(within(state).getByText('49%')).toBeInTheDocument();
        expect(within(state).getByText('1%')).toBeInTheDocument();

        // Nothing to import or link: no call-to-action card
        expect(screen.queryByRole('button', { name: /IMPORT DATA/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /LINK PROJECT/i })).not.toBeInTheDocument();
    }, 15000);

    // TC-S10: every warning leads where to act on it
    it('TC-S10: links each warning to the tab where to act, the classification one to the EcoTaxa project', async () => {
        answerStats(makeProjectStatsFixture());
        renderTab({ ecoTaxaProjectUrl: 'https://ecotaxa.obs-vlfr.fr/prj/20092' });

        expect(await screen.findByRole('link', { name: /Samples imported without raw backup/i })).toHaveAttribute('href', '/projects/101/backup');
        expect(screen.getByRole('link', { name: /Missing 1 CTD file/i })).toHaveAttribute('href', '/projects/101/import');
        expect(screen.getByRole('link', { name: /Mismatch 1 sample GPS coordinates/i })).toHaveAttribute('href', '/projects/101/data');
        expect(screen.getByRole('link', { name: /1 sample on land/i })).toHaveAttribute('href', '/projects/101/data');
        expect(screen.getByRole('link', { name: /Mismatch in instrument parameters/i })).toHaveAttribute('href', '/projects/101/data');
        expect(screen.getByRole('link', { name: /Mismatch instrument specification/i })).toHaveAttribute('href', '/projects/101/data');
        expect(screen.getByRole('link', { name: /^Suspicious time range$/i })).toHaveAttribute('href', '/projects/101/data');
        expect(screen.getByRole('link', { name: /project longer than a year/i })).toHaveAttribute('href', '/projects/101/metadata');
        expect(screen.getByRole('link', { name: /Suspicious pressure range/i })).toHaveAttribute('href', '/projects/101/data');
        expect(screen.getByRole('link', { name: /Unfiltered UVP5HD project/i })).toHaveAttribute('href', '/projects/101/metadata');
        expect(screen.getByRole('link', { name: /3 samples not imported in EcoTaxa/i })).toHaveAttribute('href', '/projects/101/import');
        const classification = screen.getByRole('link', { name: /Classification uncompleted/i });
        expect(classification).toHaveAttribute('href', 'https://ecotaxa.obs-vlfr.fr/prj/20092');
        expect(classification).toHaveAttribute('target', '_blank');
    }, 15000);

    // TC-S11: the map popups lead to the sample page, only for who may open it
    it('TC-S11: links the map popups of a sample to its page when the user may see the figures', async () => {
        const user = userEvent.setup();
        answerStats(makeProjectStatsFixture());
        renderTab({ canOpenSamples: true });

        const map = await screen.findByRole('region', { name: 'Samples distribution' });
        await user.click(await within(map).findByRole('button', { name: 'tara_001' }));
        const sampleLink = within(map).getByRole('link', { name: 'Open sample' });
        expect(sampleLink).toHaveAttribute('href', '/projects/101/samples/1');
        expect(sampleLink).not.toHaveAttribute('target');

        await user.click(within(map).getByRole('button', { name: 'tara_001 (CTD)' }));
        expect(within(map).getByRole('link', { name: 'Open sample' })).toHaveAttribute('href', '/projects/101/samples/1');
    }, 15000);

    // TC-S11c: a flagged (orange) point goes straight to its sample page; its name and hover text say why it is flagged
    it.each([
        ['tara_003: Position on land. Click to open the sample', '/projects/101/samples/3'],
        ['tara_002: CTD position more than 5 km away. Click to open the sample', '/projects/101/samples/2'],
        ['tara_002 (CTD): Sample position more than 5 km away. Click to open the sample', '/projects/101/samples/2'],
    ])('TC-S11c: a click on the flagged point "%s" opens its sample page', async (label, path) => {
        const user = userEvent.setup();
        answerStats(makeProjectStatsFixture());
        renderWithRouter(
            <>
                <ProjectStatsTab projectId={101} ecoTaxaLinked={true} canOpenSamples={true} />
                <LocationProbe />
            </>,
            { route: '/projects/101/stats' },
        );

        const map = await screen.findByRole('region', { name: 'Samples distribution' });
        const point = await within(map).findByRole('button', { name: label });
        expect(point.querySelector('title')).toHaveTextContent(label);
        await user.click(point);
        expect(screen.getByTestId('location')).toHaveTextContent(path);
        expect(within(map).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    }, 15000);

    it('TC-S11d: keeps the popup of a flagged point when the user may not open the samples', async () => {
        const user = userEvent.setup();
        answerStats(makeProjectStatsFixture());
        renderWithRouter(<><ProjectStatsTab projectId={101} ecoTaxaLinked={true} /><LocationProbe /></>, { route: '/projects/101/stats' });

        const map = await screen.findByRole('region', { name: 'Samples distribution' });
        await user.click(await within(map).findByRole('button', { name: 'tara_003' }));
        expect(within(map).getByText('Position on land')).toBeInTheDocument();
        expect(screen.getByTestId('location')).toHaveTextContent('/projects/101/stats');
    }, 15000);

    it('TC-S11b: leaves the sample link out of the map popups when the user may not see the figures', async () => {
        const user = userEvent.setup();
        answerStats(makeProjectStatsFixture());
        renderTab();

        const map = await screen.findByRole('region', { name: 'Samples distribution' });
        await user.click(await within(map).findByRole('button', { name: 'tara_002' }));
        expect(within(map).getByText('CTD position more than 5 km away')).toBeInTheDocument();
        expect(within(map).queryByRole('link', { name: 'Open sample' })).not.toBeInTheDocument();
    }, 15000);

    // TC-S12: when the project has data, from its first to its last sample
    it('TC-S12: draws the sampling dates from the first to the last sample, a block per period with data', async () => {
        answerStats(makeProjectStatsFixture());
        renderTab();

        const timeline = await screen.findByRole('region', { name: 'Data over time' });
        expect(within(timeline).getByText(/from the first sample \(1997-05-02\) to the last \(2010-06-15\)/)).toBeInTheDocument();
        expect(within(timeline).getByRole('img', { name: 'Sampling dates by sample type' })).toBeInTheDocument();
        // A depth row only: the project has no time sample
        expect(within(timeline).getByTestId('sampling-row-depth')).toBeInTheDocument();
        expect(within(timeline).queryByTestId('sampling-row-time')).not.toBeInTheDocument();
        // The 1997 cruise, the 2009 one and the last sample, apart at the chart resolution
        expect(within(timeline).getByText('Depth: 3 samples, 1997-05-02 to 1997-05-04')).toBeInTheDocument();
        expect(within(timeline).getByText('Depth: 2 samples, 2009-02-27 to 2009-03-01')).toBeInTheDocument();
        expect(within(timeline).getByText('Depth: 1 sample, 2010-06-15')).toBeInTheDocument();
        for (const year of ['2000', '2005', '2010']) expect(within(timeline).getByText(year)).toBeInTheDocument();
    }, 15000);

    it('TC-S12b: gives the time samples their own row, and no timeline without the dates of an older backend', async () => {
        const fixture = makeProjectStatsFixture();
        answerStats({ ...fixture, samples: { ...fixture.samples, sampling_dates: { depth: [], time: ['2024-06-12T10:20:00.000Z'] } } });
        const { unmount } = renderTab();

        const timeline = await screen.findByRole('region', { name: 'Data over time' });
        expect(within(timeline).getByTestId('sampling-row-time')).toBeInTheDocument();
        expect(within(timeline).queryByTestId('sampling-row-depth')).not.toBeInTheDocument();
        expect(within(timeline).getByText('Time: 1 sample, 2024-06-12')).toBeInTheDocument();
        expect(within(timeline).getByText(/Every sample was taken on 2024-06-12/)).toBeInTheDocument();
        unmount();

        answerStats({ ...fixture, samples: { ...fixture.samples, sampling_dates: undefined } });
        renderTab();
        expect(await screen.findByRole('region', { name: 'Samples distribution' })).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Data over time' })).not.toBeInTheDocument();
    }, 15000);

    // TC-S2: a project without sample keeps the call-to-action cards
    it('TC-S2: offers the import and link cards to who can act, and no data section, while the project has no sample', async () => {
        const user = userEvent.setup({ delay: null });
        const onImportData = vi.fn();
        const onLinkProject = vi.fn();
        answerStats(makeEmptyProjectStats());
        renderTab({ ecoTaxaLinked: false, onImportData, onLinkProject });

        await user.click(await screen.findByRole('button', { name: /IMPORT DATA/i }));
        expect(onImportData).toHaveBeenCalledTimes(1);
        await user.click(screen.getByRole('button', { name: /LINK PROJECT/i }));
        expect(onLinkProject).toHaveBeenCalledTimes(1);

        expect(screen.getByText('Stations')).toBeInTheDocument();
        expect(screen.getByText('No sample yet: the delays have not started.')).toBeInTheDocument();
        expect(screen.getByText(/No sample imported yet/i)).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Samples distribution' })).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Raw backup' })).not.toBeInTheDocument();
    });

    // TC-S3: no action for a user who may neither import nor manage
    it('TC-S3: shows no card to a user without privilege, the notice first', async () => {
        answerStats(makeEmptyProjectStats());
        renderTab({ ecoTaxaLinked: false, notice: <p>Data hidden notice</p> });

        expect(await screen.findByText('Stations')).toBeInTheDocument();
        expect(screen.getByText('Data hidden notice')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /IMPORT DATA/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /LINK PROJECT/i })).not.toBeInTheDocument();
    });

    // TC-S4: the raw backup is an operational detail of the members
    it('TC-S4: hides the raw backup section when the backend does not serve it', async () => {
        answerStats(makeProjectStatsFixture({ raw_backup: null }));
        renderTab();

        expect(await screen.findByRole('region', { name: 'Samples distribution' })).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Raw backup' })).not.toBeInTheDocument();
    });

    // TC-S5: a project with samples but no EcoTaxa link
    it('TC-S5: leaves the EcoTaxa sections out of an unlinked project, and raises no warning without data issue', async () => {
        const stats = makeProjectStatsFixture();
        answerStats(makeProjectStatsFixture({
            ecotaxa: { ...makeEmptyProjectStats().ecotaxa, nb_samples_not_imported: 56 },
            map: { ...stats.map, nb_samples_without_ctd: 0, nb_coordinates_mismatches: 0, nb_samples_on_land: 0 },
            samples: { ...stats.samples, nb_instrument_parameter_mismatches: 0, nb_object_size_mismatches: 0, nb_suspicious_dates: 0, time_span_over_a_year: false, nb_suspicious_pressures: 0, unfiltered_uvp5hd: false },
            raw_backup: { last_backup_utc_date_time: '2026-10-01T00:00:00.000Z', nb_samples_not_backed_up: 0 },
        }));
        renderTab({ ecoTaxaLinked: false });

        expect(await screen.findByRole('region', { name: 'Samples distribution' })).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'EcoTaxa classification state' })).not.toBeInTheDocument();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    // TC-S6: the EcoTaxa statistics still being read
    it('TC-S6: says which samples are still being read from EcoTaxa', async () => {
        const stats = makeProjectStatsFixture();
        answerStats(makeProjectStatsFixture({ ecotaxa: { ...stats.ecotaxa, partial: true, nb_samples_pending: 4 } }));
        renderTab();

        expect(await screen.findByText(/EcoTaxa statistics are being read for 4 samples/i)).toBeInTheDocument();
    });

    // TC-S7: a failed request
    it('TC-S7: shows the backend error and still offers the actions', async () => {
        server.use(http.get('*/projects/:projectId/stats', () => HttpResponse.json({ errors: ['Cannot get project statistics'] }, { status: 500 })));
        renderTab({ onImportData: vi.fn() });

        expect(await screen.findByRole('alert')).toHaveTextContent('Cannot get project statistics');
        expect(screen.getByRole('button', { name: /IMPORT DATA/i })).toBeInTheDocument();
        expect(screen.queryByText('Stations')).not.toBeInTheDocument();
    });
});
