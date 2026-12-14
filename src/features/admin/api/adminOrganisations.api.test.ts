import { describe, it, expect } from 'vitest';
import { http, HttpResponse } from 'msw';

import { server } from '@/test/msw/server';
import { mergeOrganisations, searchEdmoOrganisations, searchRorOrganisations, searchOrganisations, updateOrganisation } from './adminOrganisations.api';

describe('adminOrganisations API', () => {
    it('TC-AP10: searchOrganisations puts page/limit/sort_by in the query and the filters in the body', async () => {
        let url: URL | null = null;
        let body: unknown;
        server.use(http.post('*/organisations/searches', async ({ request }) => {
            url = new URL(request.url);
            body = await request.json();
            return HttpResponse.json({ search_info: { total: 0, page: 1, limit: 25 }, organisations: [] });
        }));

        const filters = [{ field: 'organisation_name', operator: 'LIKE', value: '%lov%' }];
        await searchOrganisations({ page: 1, limit: 25, sort_by: 'desc(user_count)', filters });

        expect(url!.pathname).toBe('/organisations/searches');
        expect(url!.searchParams.get('limit')).toBe('25');
        expect(url!.searchParams.get('sort_by')).toBe('desc(user_count)');
        expect(body).toEqual(filters);
    });

    it('TC-AP11: updateOrganisation PATCHes only the fields given, null removing the EDMO id', async () => {
        let body: unknown;
        server.use(http.patch('*/organisations/:id', async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({});
        }));

        await updateOrganisation(4, { organisation_edmo_id: null });
        expect(body).toEqual({ organisation_edmo_id: null });
    });

    it('TC-AP12: mergeOrganisations POSTs the merged ids to the target', async () => {
        let path = '';
        let body: unknown;
        server.use(http.post('*/organisations/:id/merge', async ({ request }) => {
            path = new URL(request.url).pathname;
            body = await request.json();
            return HttpResponse.json({});
        }));

        await mergeOrganisations(2, [5, 7]);
        expect(path).toBe('/organisations/2/merge');
        expect(body).toEqual({ organisation_ids: [5, 7] });
    });

    it('TC-AP13: searchEdmoOrganisations encodes the name', async () => {
        let name: string | null = null;
        server.use(http.get('*/organisations/edmo', ({ request }) => {
            name = new URL(request.url).searchParams.get('name');
            return HttpResponse.json([{ edmo_id: 4962, name: 'Sorbonne University' }]);
        }));

        expect(await searchEdmoOrganisations('LOV & co')).toEqual([{ edmo_id: 4962, name: 'Sorbonne University' }]);
        expect(name).toBe('LOV & co');
    });

    it('TC-AP17: searchRorOrganisations encodes the name', async () => {
        let name: string | null = null;
        server.use(http.get('*/organisations/ror', ({ request }) => {
            name = new URL(request.url).searchParams.get('name');
            return HttpResponse.json([{ ror_id: '05r5y6641', name: 'Laboratoire d’Océanographie de Villefranche' }]);
        }));

        expect(await searchRorOrganisations('https://ror.org/05r5y6641')).toEqual([{ ror_id: '05r5y6641', name: 'Laboratoire d’Océanographie de Villefranche' }]);
        expect(name).toBe('https://ror.org/05r5y6641');
    });
});
