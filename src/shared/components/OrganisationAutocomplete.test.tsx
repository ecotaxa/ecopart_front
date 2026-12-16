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
                { ror_id: '05r5y6641', name: 'Laboratoire d’Océanographie de Villefranche' },
                { ror_id: '05jpad840', name: 'Institut de la Mer de Villefranche' },
            ]);
        }));
        const user = userEvent.setup();
        renderWithRouter(<Harness />);
        const input = screen.getByRole('combobox', { name: /Organisation/i });

        await user.type(input, 'villefranche');

        expect(await screen.findByText('Found in ROR')).toBeInTheDocument();
        expect(await listedOptions()).toEqual(['Laboratoire d’Océanographie de Villefranche', 'Institut de la Mer de Villefranche']);
        // Once, for the text typed when the typing paused.
        expect(searched).toEqual(['villefranche']);

        await user.click(screen.getByRole('option', { name: 'Institut de la Mer de Villefranche' }));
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
});
