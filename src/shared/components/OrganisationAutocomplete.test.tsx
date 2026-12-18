import { describe, it, expect, beforeEach } from 'vitest';
import { useState } from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { OrganisationAutocomplete } from './OrganisationAutocomplete';
import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';

function Harness() {
    const [organisation, setOrganisation] = useState('');
    return (
        <>
            <OrganisationAutocomplete label="Organisation" value={organisation} onChange={setOrganisation} />
            <input aria-label="other field" />
        </>
    );
}

const listedOptions = async () =>
    within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent);

describe('OrganisationAutocomplete', () => {
    beforeEach(() => {
        server.use(
            http.get('*/organisations', () => HttpResponse.json(['CNRS', 'IMEV', 'Sorbonne Université'])),
        );
    });

    it('TC-ORG1: the list stays filtered on the typed text after leaving the field and coming back', async () => {
        const user = userEvent.setup();
        renderWithRouter(<Harness />);
        const input = screen.getByRole('combobox', { name: /Organisation/i });

        await user.type(input, 'sorb');
        expect(await listedOptions()).toEqual(['Sorbonne Université']);

        await user.click(screen.getByLabelText('other field'));
        await user.click(input);

        expect(input).toHaveValue('sorb');
        expect(await listedOptions()).toEqual(['Sorbonne Université']);
    });

    it('TC-ORG2: picking a suggestion fills the field with it', async () => {
        const user = userEvent.setup();
        renderWithRouter(<Harness />);
        const input = screen.getByRole('combobox', { name: /Organisation/i });

        await user.type(input, 'im');
        await user.click(await screen.findByRole('option', { name: 'IMEV' }));

        expect(input).toHaveValue('IMEV');
    });

    it('TC-ORG3: no known organisation contains the text: ROR is searched and its name can be picked', async () => {
        const searched: string[] = [];
        server.use(http.get('*/users/organisations/ror', ({ request }) => {
            searched.push(new URL(request.url).searchParams.get('name') ?? '');
            return HttpResponse.json([
                { ror_id: '05r5y6641', name: 'Laboratoire d’Océanographie de Villefranche', country_name: 'France', city: 'Villefranche-sur-Mer' },
                { ror_id: '05jpad840', name: 'Institut de la Mer de Villefranche', country_name: 'France', city: 'Villefranche-sur-Mer' },
            ]);
        }));
        const user = userEvent.setup();
        renderWithRouter(<Harness />);
        const input = screen.getByRole('combobox', { name: /Organisation/i });

        await user.type(input, 'villefranche');

        expect(await screen.findByText('Found in ROR')).toBeInTheDocument();
        expect(await listedOptions()).toEqual(['Laboratoire d’Océanographie de Villefranche, France', 'Institut de la Mer de Villefranche, France']);
        // Once, for the text typed when the typing paused.
        expect(searched).toEqual(['villefranche']);

        // The field takes the name only, not the country shown after it.
        await user.click(screen.getByRole('option', { name: 'Institut de la Mer de Villefranche, France' }));
        expect(input).toHaveValue('Institut de la Mer de Villefranche');
    });

    it('TC-ORG4: a known organisation contains the text: ROR is not searched', async () => {
        let rorCalls = 0;
        server.use(http.get('*/users/organisations/ror', () => {
            rorCalls++;
            return HttpResponse.json([]);
        }));
        const user = userEvent.setup();
        renderWithRouter(<Harness />);
        const input = screen.getByRole('combobox', { name: /Organisation/i });

        await user.type(input, 'sorbonne');
        expect(await listedOptions()).toEqual(['Sorbonne Université']);
        await new Promise((resolve) => setTimeout(resolve, 600));

        expect(rorCalls).toBe(0);
        expect(screen.queryByText('Found in ROR')).not.toBeInTheDocument();
    });

    it('TC-ORG5: ROR organisations of the same name are told apart by their country, then their city, then their ROR id', async () => {
        server.use(http.get('*/users/organisations/ror', () => HttpResponse.json([
            { ror_id: '018yw5541', name: 'Institute of Oceanology', country_name: 'China', city: 'Qingdao' },
            { ror_id: '058sshm54', name: 'Institute of Oceanology', country_name: 'Bulgaria', city: 'Varna' },
            { ror_id: '0abcdef12', name: "St Mary's Hospital", country_name: 'United Kingdom', city: 'London' },
            { ror_id: '0bcdefa23', name: "ST MARY'S HOSPITAL", country_name: 'United Kingdom', city: 'Manchester' },
            { ror_id: '05rteaz10', name: 'Razi Hospital', country_name: 'Iran', city: 'Tehran' },
            { ror_id: '050vkgz80', name: 'Razi Hospital', country_name: 'Iran', city: 'Tehran' },
            { ror_id: '0cdefab34', name: 'Somewhere Institute', country_name: null, city: null },
        ])));
        const user = userEvent.setup();
        renderWithRouter(<Harness />);
        const input = screen.getByRole('combobox', { name: /Organisation/i });

        await user.type(input, 'institute');

        expect(await listedOptions()).toEqual([
            'Institute of Oceanology, China',
            'Institute of Oceanology, Bulgaria',
            "St Mary's Hospital, London, United Kingdom",
            "ST MARY'S HOSPITAL, Manchester, United Kingdom",
            'Razi Hospital, Tehran, Iran, ROR 05rteaz10',
            'Razi Hospital, Tehran, Iran, ROR 050vkgz80',
            'Somewhere Institute',
        ]);

        await user.click(screen.getByRole('option', { name: 'Institute of Oceanology, China' }));
        expect(input).toHaveValue('Institute of Oceanology');
    });
});
