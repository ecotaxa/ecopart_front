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
});
