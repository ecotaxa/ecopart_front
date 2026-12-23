import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { http, HttpResponse } from 'msw';

import AdminOrganisationsTab from './AdminOrganisationsTab';
import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';
import { loginAsUser } from '@/test/helpers/auth.helpers';
import { answerConfirmDialogs } from '@/test/helpers/confirm.helpers';
import type { AdminOrganisation } from '../api/adminOrganisations.api';

function LocationProbe() {
    const location = useLocation();
    return <div data-testid="location">{location.pathname + location.search}</div>;
}

// ---------------------------------------------------------------------------
// The admin ORGANISATIONS tab: POST /organisations/searches (list),
// PATCH /organisations/:id (edit dialog), GET /organisations/edmo and /ror (EDMO and ROR searches),
// POST /organisations/:id/merge (merge dialog), DELETE /organisations/:id.
// ---------------------------------------------------------------------------
type SearchCall = { sort_by: string | null; filters: unknown };
let searchCalls: SearchCall[] = [];

const makeOrganisation = (overrides: Partial<AdminOrganisation> = {}): AdminOrganisation => ({
    organisation_id: 1,
    organisation_name: 'LOV',
    organisation_edmo_id: null,
    organisation_ror_id: null,
    organisation_creation_utc_date_time: '2026-11-30T00:00:00.000Z',
    user_count: 3,
    ...overrides,
});

const LOV = makeOrganisation();
const SORBONNE = makeOrganisation({ organisation_id: 2, organisation_name: 'Sorbonne University', organisation_edmo_id: 4962, user_count: 1 });

const mockSearch = (organisations: AdminOrganisation[]) => {
    server.use(
        http.post('*/organisations/searches', async ({ request }) => {
            const url = new URL(request.url);
            searchCalls.push({ sort_by: url.searchParams.get('sort_by'), filters: await request.json() });
            return HttpResponse.json({ search_info: { total: organisations.length, page: 1, limit: 10 }, organisations });
        }),
    );
};

const renderTab = () =>
    renderWithRouter(<><AdminOrganisationsTab /><LocationProbe /></>, { route: '/admin/organisations' });

describe('AdminOrganisationsTab', () => {
    beforeEach(() => {
        loginAsUser();
        searchCalls = [];
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('TC-AP1: lists the organisations sorted by name, with a link to the EDMO and ROR pages', async () => {
        mockSearch([{ ...LOV, organisation_ror_id: '05r5y6641' }, SORBONNE]);

        renderTab();

        expect(await screen.findByText('Sorbonne University')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: '4962' })).toHaveAttribute('href', 'https://edmo.seadatanet.org/report/4962');
        expect(screen.getByRole('link', { name: '05r5y6641' })).toHaveAttribute('href', 'https://ror.org/05r5y6641');
        await waitFor(() => expect(searchCalls[searchCalls.length - 1]?.sort_by).toBe('asc(organisation_name)'));
    });

    it('TC-AP20: shows the modification date, or a dash, and sorts on it', async () => {
        const user = userEvent.setup();
        const modified = '2026-12-21T12:00:00.000Z';
        mockSearch([{ ...LOV, organisation_modification_utc_date_time: modified }, SORBONNE]);

        renderTab();

        expect(await screen.findByText(new Date(modified).toLocaleDateString())).toBeInTheDocument();
        await user.click(screen.getByRole('columnheader', { name: 'Modification date' }));
        await waitFor(() => expect(searchCalls[searchCalls.length - 1]?.sort_by).toContain('asc(organisation_modification_utc_date_time)'));
    });

    it('TC-AP2: filters the organisations with neither EDMO nor ROR id', async () => {
        const user = userEvent.setup();
        mockSearch([LOV]);

        renderTab();
        await screen.findByText('LOV');
        await user.click(screen.getByLabelText('Without EDMO or ROR id only'));

        await waitFor(() => expect(searchCalls[searchCalls.length - 1]?.filters).toEqual([
            { field: 'organisation_edmo_id', operator: '=', value: 'null' },
            { field: 'organisation_ror_id', operator: '=', value: 'null' },
        ]));
    });

    it('TC-AP3: edits an organisation: EDMO search, EDMO name taken, then saved', async () => {
        const user = userEvent.setup();
        mockSearch([LOV]);
        let patchBody: unknown;
        let edmoSearched: string | null = null;
        server.use(
            http.get('*/organisations/edmo', ({ request }) => {
                edmoSearched = new URL(request.url).searchParams.get('name');
                return HttpResponse.json([{ edmo_id: 1279, name: "Laboratoire d'Océanographie de Villefranche" }]);
            }),
            http.patch('*/organisations/:id', async ({ request }) => {
                patchBody = await request.json();
                return HttpResponse.json({ ...LOV, organisation_name: "Laboratoire d'Océanographie de Villefranche", organisation_edmo_id: 1279 });
            }),
        );

        renderTab();
        await user.click(await screen.findByText('LOV'));
        const dialog = await screen.findByRole('dialog');
        await user.type(within(dialog).getByLabelText('EDMO organisation'), 'villefranche');
        await user.click(await screen.findByText("Laboratoire d'Océanographie de Villefranche (EDMO 1279)"));
        await user.click(within(dialog).getByRole('button', { name: 'Use the EDMO name' }));
        await user.click(within(dialog).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(patchBody).toEqual({
            organisation_name: "Laboratoire d'Océanographie de Villefranche",
            organisation_edmo_id: 1279,
        }));
        expect(edmoSearched).toBe('villefranche');
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('TC-AP4: shows the backend refusal of a name already used', async () => {
        const user = userEvent.setup();
        mockSearch([LOV]);
        server.use(
            http.patch('*/organisations/:id', () =>
                HttpResponse.json({ errors: ['Organisation name already used by another organisation'] }, { status: 409 })),
        );

        renderTab();
        await user.click(await screen.findByText('LOV'));
        const dialog = await screen.findByRole('dialog');
        const name = within(dialog).getByLabelText(/Name/);
        await user.clear(name);
        await user.type(name, 'IMEV');
        await user.click(within(dialog).getByRole('button', { name: 'Save' }));

        expect(await within(dialog).findByText('Organisation name already used by another organisation')).toBeInTheDocument();
    });

    it('TC-AP5: merges the selected organisations into the one with an EDMO id by default', async () => {
        const user = userEvent.setup();
        mockSearch([LOV, SORBONNE]);
        let merge: { target: string; body: unknown } | null = null;
        server.use(
            http.post('*/organisations/:id/merge', async ({ params, request }) => {
                merge = { target: String(params.id), body: await request.json() };
                return HttpResponse.json({ ...SORBONNE, user_count: 4 });
            }),
        );

        renderTab();
        await screen.findByText('LOV');
        const checkboxes = screen.getAllByRole('checkbox');
        await user.click(checkboxes[1]);
        await user.click(checkboxes[2]);
        await user.click(screen.getByRole('button', { name: 'MERGE' }));

        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText(/1 organisation\(s\) will be deleted and their 3 user\(s\) moved to "Sorbonne University"/)).toBeInTheDocument();
        await user.click(within(dialog).getByRole('button', { name: 'Merge' }));

        await waitFor(() => expect(merge).toEqual({ target: '2', body: { organisation_ids: [1] } }));
    });

    it('TC-AP6: deletes the selected organisations after confirmation', async () => {
        const user = userEvent.setup();
        mockSearch([makeOrganisation({ user_count: 0 })]);
        const deleted: string[] = [];
        server.use(http.delete('*/organisations/:id', ({ params }) => {
            deleted.push(String(params.id));
            return HttpResponse.json({ message: 'Organisation deleted' });
        }));
        answerConfirmDialogs(true);

        renderTab();
        await screen.findByText('LOV');
        await user.click(screen.getAllByRole('checkbox')[1]);
        await user.click(screen.getByRole('button', { name: 'DELETE' }));

        await waitFor(() => expect(deleted).toEqual(['1']));
    });

    it('TC-AP7: opens the users of the selected organisations', async () => {
        const user = userEvent.setup();
        mockSearch([LOV]);

        renderTab();
        await screen.findByText('LOV');
        await user.click(screen.getAllByRole('checkbox')[1]);
        await user.click(screen.getByRole('button', { name: 'USERS' }));

        const location = decodeURIComponent(screen.getByTestId('location').textContent ?? '');
        expect(location).toBe('/admin/users?organisation=["LOV"]');
    });

    it('TC-AP8: says EDMO cannot be searched when the backend cannot reach it', async () => {
        const user = userEvent.setup();
        mockSearch([LOV]);
        server.use(
            http.get('*/organisations/edmo', () =>
                HttpResponse.json({ errors: ['EDMO cannot be reached'] }, { status: 502 })),
        );

        renderTab();
        await user.click(await screen.findByText('LOV'));
        const dialog = await screen.findByRole('dialog');
        await user.type(within(dialog).getByLabelText('EDMO organisation'), 'villefranche');

        expect(await screen.findByText('EDMO cannot be searched now')).toBeInTheDocument();
        expect(screen.queryByText('No EDMO organisation found: search ROR below')).not.toBeInTheDocument();
    });

    it('TC-AP9: tells the admin to narrow an EDMO search that hit the 200 matches limit', async () => {
        const user = userEvent.setup();
        mockSearch([LOV]);
        const universities = Array.from({ length: 200 }, (_, i) => ({ edmo_id: 1000 + i, name: `University ${i}` }));
        server.use(http.get('*/organisations/edmo', ({ request }) => {
            const name = new URL(request.url).searchParams.get('name');
            return HttpResponse.json(name === 'university' ? universities : universities.slice(0, 2));
        }));

        renderTab();
        await user.click(await screen.findByText('LOV'));
        const dialog = await screen.findByRole('dialog');
        const input = within(dialog).getByLabelText('EDMO organisation');
        await user.type(input, 'university');

        const hint = 'Only 200 matches are shown: type more of the name, or the EDMO id.';
        expect(await screen.findByText(hint)).toBeInTheDocument();

        await user.type(input, ' 1');
        expect(await screen.findByText('University 1 (EDMO 1001)')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText(hint)).not.toBeInTheDocument());
    });

    it('TC-AP18: an organisation not in EDMO gets its ROR id and name, the ROR id removed later', async () => {
        const user = userEvent.setup();
        mockSearch([LOV]);
        const patchBodies: unknown[] = [];
        let rorSearched: string | null = null;
        const villefranche = { ror_id: '05r5y6641', name: 'Laboratoire d’Océanographie de Villefranche' };
        server.use(
            http.get('*/organisations/edmo', () => HttpResponse.json([])),
            http.get('*/organisations/ror', ({ request }) => {
                rorSearched = new URL(request.url).searchParams.get('name');
                return HttpResponse.json([villefranche]);
            }),
            http.patch('*/organisations/:id', async ({ request }) => {
                patchBodies.push(await request.json());
                return HttpResponse.json({ ...LOV, organisation_name: villefranche.name, organisation_ror_id: villefranche.ror_id });
            }),
        );

        renderTab();
        await user.click(await screen.findByText('LOV'));
        const dialog = await screen.findByRole('dialog');
        await user.type(within(dialog).getByLabelText('EDMO organisation'), 'villefranche oceanographic');
        expect(await screen.findByText('No EDMO organisation found: search ROR below')).toBeInTheDocument();

        await user.type(within(dialog).getByLabelText('ROR organisation'), 'villefranche oceanographic');
        await user.click(await screen.findByText('Laboratoire d’Océanographie de Villefranche (ROR 05r5y6641)'));
        expect(within(dialog).getByRole('link', { name: 'ROR page of 05r5y6641' })).toHaveAttribute('href', 'https://ror.org/05r5y6641');
        await user.click(within(dialog).getByRole('button', { name: 'Use the ROR name' }));
        await user.click(within(dialog).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(patchBodies).toEqual([{ organisation_name: villefranche.name, organisation_ror_id: '05r5y6641' }]));
        expect(rorSearched).toBe('villefranche oceanographic');
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('TC-AP19: removes the ROR id of an organisation', async () => {
        const user = userEvent.setup();
        mockSearch([{ ...LOV, organisation_ror_id: '05r5y6641' }]);
        let patchBody: unknown;
        server.use(http.patch('*/organisations/:id', async ({ request }) => {
            patchBody = await request.json();
            return HttpResponse.json(LOV);
        }));

        renderTab();
        await user.click(await screen.findByText('LOV'));
        const dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: 'Remove the ROR id' }));
        await user.click(within(dialog).getByRole('button', { name: 'Save' }));

        await waitFor(() => expect(patchBody).toEqual({ organisation_ror_id: null }));
    });
});
