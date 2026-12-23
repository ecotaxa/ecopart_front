import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { ProjectSecurityTab } from '../components/ProjectSecurityTab';
import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';
import { loginAsUser } from '@/test/helpers/auth.helpers';

const mockSecurityData = {
    project_id: 101,
    privacy_duration: 6,
    visible_duration: 12,
    public_duration: 48,
    data_license: 'CC0-1.0',
    managers: [{ user_id: 1, first_name: 'John', last_name: 'Doe' }],
    members: [{ user_id: 2, first_name: 'Jane', last_name: 'Smith' }],
    contact: { user_id: 1, first_name: 'John', last_name: 'Doe' }
};

describe('ProjectSecurityTab (Functional)', () => {

    beforeEach(() => {
        loginAsUser();
        vi.clearAllMocks();

        server.use(
            http.post('*/projects/searches', () => {
                return HttpResponse.json({
                    search_info: { total: 1, page: 1, limit: 1 },
                    projects: [mockSecurityData]
                });
            }),
            // Mock the active users list for the dropdown
            http.post('*/users/searches', () => HttpResponse.json({
                users: [
                    { user_id: 1, first_name: 'John', last_name: 'Doe', email: 'j@d.com' },
                    { user_id: 2, first_name: 'Jane', last_name: 'Smith', email: 'j@s.com' }
                ]
            }))
        );
    });

    // TC-K1: Initial Data Loading
    it('TC-K1: should load and display privacy and privileges data correctly', async () => {
        renderWithRouter(<ProjectSecurityTab projectId={101} />);

        // Check Privacy inputs (Months)
        expect(await screen.findByDisplayValue('6')).toBeInTheDocument(); // Private
        expect(screen.getByDisplayValue('12')).toBeInTheDocument(); // Visible
        expect(screen.getByDisplayValue('48')).toBeInTheDocument(); // Public

        // Check Privileges rows
        // We expect to find John Doe and Jane Smith in the form
        // Using getAllByRole because MUI Select renders the value inside a combobox
        const selects = screen.getAllByRole('combobox');
        expect(selects.length).toBeGreaterThanOrEqual(2);

        // Since John is contact in our mock, one radio should be checked
        const radios = screen.getAllByRole('radio');
        const checkedRadios = radios.filter(r => (r as HTMLInputElement).checked);
        expect(checkedRadios.length).toBe(1);
    });

    // TC-K2: Validation (No Contact)
    it('TC-K2: should block submission if no contact is selected', async () => {
        const user = userEvent.setup();

        // Mock a project with NO contact
        const noContactData = { ...mockSecurityData, contact: null };
        server.use(
            http.post('*/projects/searches', () => {
                return HttpResponse.json({
                    search_info: { total: 1 },
                    projects: [noContactData]
                });
            })
        );

        renderWithRouter(<ProjectSecurityTab projectId={101} />);

        await screen.findByDisplayValue('6'); // Wait for load

        const saveButton = screen.getByRole('button', { name: /^SAVE$/i });
        await user.click(saveButton);

        // Expect custom frontend validation message
        // The message shows twice: the warning snackbar and the inline helper under the
        // privileges table. Assert on the snackbar (the ARIA alert).
        expect(await screen.findByRole('alert')).toHaveTextContent('A contact is required.');
    });

    // TC-K3: Update Success
    it('TC-K3: should successfully save updated security settings', async () => {
        const user = userEvent.setup();

        server.use(
            http.patch('*/projects/101', () => {
                return HttpResponse.json({}, { status: 200 });
            })
        );

        renderWithRouter(<ProjectSecurityTab projectId={101} />);

        const delayInput = await screen.findByDisplayValue('6');
        await user.clear(delayInput);
        await user.type(delayInput, '12');

        const saveButton = screen.getByRole('button', { name: /^SAVE$/i });
        await user.click(saveButton);

        expect(await screen.findByText('Security settings updated successfully!')).toBeInTheDocument();
    });


    // TC-K4: the timeline shows the status computed by the backend, not always "Private"
    it('TC-K4: highlights the current privacy status on the timeline', async () => {
        renderWithRouter(<ProjectSecurityTab projectId={101} privacyStatus="public" />);

        await screen.findByDisplayValue('6');
        const current = screen.getByText('Public').closest('[aria-current="step"]');
        expect(current).not.toBeNull();
        expect(screen.getAllByText(/^(Private|Visible|Public|Open)$/).map((step) => step.textContent)).toEqual([
            'Private', 'Visible', 'Public', 'Open',
        ]);
        expect(screen.getByText(/counted in months from the acquisition date of the project's oldest sample/i)).toBeInTheDocument();
    });

    // TC-K6: the dates of the four statuses, as on the STATS tab, following the delays being typed
    it('TC-K6: shows the date of each status from the oldest sample, or that there is no sample yet', async () => {
        const user = userEvent.setup();
        const { unmount } = renderWithRouter(<ProjectSecurityTab projectId={101} oldestSampleDate="2019-10-12T15:15:16Z" />);
        const privateDelay = await screen.findByDisplayValue('6');
        const dateUnder = (label: string) => screen.getByText(`${label} :`).nextElementSibling?.textContent;
        // Delays 6, 12 and 48 months chained from 2019-10-12
        expect(dateUnder('Oldest sample')).toBe('2019-10-12');
        expect(dateUnder('Visibility date')).toBe('2020-04-12');
        expect(dateUnder('Public date')).toBe('2021-04-12');
        expect(dateUnder('Open date')).toBe('2025-04-12');

        await user.clear(privateDelay);
        await user.type(privateDelay, '12');
        expect(dateUnder('Visibility date')).toBe('2020-10-12');
        expect(dateUnder('Public date')).toBe('2021-10-12');
        expect(dateUnder('Open date')).toBe('2025-10-12');
        unmount();

        renderWithRouter(<ProjectSecurityTab projectId={101} oldestSampleDate={null} />);
        await screen.findByDisplayValue('6');
        expect(screen.getByText('No sample yet: the delays have not started.')).toBeInTheDocument();
    });

    // TC-K5: a failed load must not leave an editable form of defaults (saving it would wipe the real data)
    it('TC-K5: shows an error instead of the form when the project cannot be loaded', async () => {
        server.use(
            http.post('*/projects/searches', () =>
                HttpResponse.json({ errors: ['Internal error'] }, { status: 500 })),
        );

        renderWithRouter(<ProjectSecurityTab projectId={101} />);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^SAVE$/i })).not.toBeInTheDocument();
    });

    // TC-K7: the data license is chosen next to the delays and saved with them
    it('TC-K7: shows the project data license and saves the one picked', async () => {
        const user = userEvent.setup();
        let body: Record<string, unknown> | null = null;
        server.use(
            http.patch('*/projects/101', async ({ request }) => {
                body = (await request.json()) as Record<string, unknown>;
                return HttpResponse.json({}, { status: 200 });
            })
        );

        renderWithRouter(<ProjectSecurityTab projectId={101} />);

        const select = await screen.findByRole('combobox', { name: /Data license/i });
        expect(select).toHaveTextContent('CC0 1.0');
        expect(screen.getByRole('link', { name: 'Read the CC0 1.0 license' })).toHaveAttribute('href', 'https://creativecommons.org/publicdomain/zero/1.0/');

        await user.click(select);
        await user.click(await screen.findByRole('option', { name: /^CC BY-NC 4\.0/ }));
        await user.click(screen.getByRole('button', { name: /^SAVE$/i }));

        expect(await screen.findByText('Security settings updated successfully!')).toBeInTheDocument();
        expect(body).toMatchObject({ data_license: 'CC-BY-NC-4.0', privacy_duration: 6 });
    });
});
