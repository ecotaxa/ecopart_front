import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Routes, Route } from 'react-router-dom';
import { http, HttpResponse } from 'msw';

import ProjectDetailsPage from '@/features/projects/pages/ProjectDetailsPage';
import { renderWithRouter } from '@/test/utils';
import { loginAsRole } from '@/test/helpers/auth.helpers';
import { makeProjectFixture } from '@/test/helpers/project.fixtures';
import { server } from '@/test/msw/server';

describe('ProjectDetailsPage (Accessibility)', () => {

    beforeEach(() => {
        // A member: METADATA is followed by the DATA and IMPORT tabs.
        const project = makeProjectFixture({ ...loginAsRole('member') });

        // Prevent API errors during render
        server.use(
            http.post('*/projects/searches', () => HttpResponse.json({ search_info: { total: 1, page: 1, limit: 1 }, projects: [project] })),
            http.get('*/users', () => HttpResponse.json({ users: [] })),
            http.get('*/ecotaxa_instances', () => HttpResponse.json([])),
            http.get('*/users/*/ecotaxa_account', () => HttpResponse.json({ ecotaxa_accounts: [] }))
        );
    });

    // TC-I7: Keyboard Navigation (Tabs)
    it('TC-I7: should allow navigating the tabs via keyboard', async () => {
        const user = userEvent.setup({ delay: null });

        renderWithRouter(
            <Routes>
                <Route path="/projects/:id/:tabName?" element={<ProjectDetailsPage />} />
            </Routes>,
            { route: '/projects/101' }
        );

        // Wait for page to load
        await screen.findByRole('heading', { name: 'Test Project' });

        // 1. Focus the Export button, the last of the header, just before the tabs
        const exportBtn = screen.getByRole('button', { name: 'EXPORT' });
        exportBtn.focus();
        expect(exportBtn).toHaveFocus();

        // 2. Tab into the Tabs list. 
        // According to W3C ARIA standards, tabbing into a tablist focuses the *active* tab.
        await user.tab();
        // The project opens on STATS.
        const activeTab = screen.getByRole('tab', { name: /STATS/i });
        expect(activeTab).toHaveFocus();

        // 3. Arrow Keys to navigate tabs.
        // MUI Tabs implement the standard W3C keyboard interaction model for tablists:
        // You use Left/Right arrows to move focus between tabs, NOT the Tab key.
        await user.keyboard('{ArrowRight}');
        expect(screen.getByRole('tab', { name: /METADATA/i })).toHaveFocus();

        await user.keyboard('{ArrowRight}');
        const dataTab = screen.getByRole('tab', { name: /^DATA$/i });
        expect(dataTab).toHaveFocus();

        await user.keyboard('{ArrowRight}');
        expect(screen.getByRole('tab', { name: /^QC$/i })).toHaveFocus();
    }, 15000);

});