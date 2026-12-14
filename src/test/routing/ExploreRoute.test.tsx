import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryRouter, type RouteObject } from 'react-router-dom';

vi.mock('@/features/explore/components/ExploreMap', () => ({
    default: () => <div data-testid="explore-map" />,
}));

import { router } from '@/app/router';
import { createTestQueryClient } from '@/test/utils';
import { loginAsUser, logoutUser } from '@/test/helpers/auth.helpers';

/** The routes of the application, on a memory router. */
function renderRoute(route: string) {
    const memoryRouter = createMemoryRouter(router.routes as RouteObject[], { initialEntries: [route] });
    render(
        <QueryClientProvider client={createTestQueryClient()}>
            <RouterProvider router={memoryRouter} />
        </QueryClientProvider>,
    );
    return memoryRouter;
}

describe('Explore route (Routing)', () => {
    beforeEach(() => {
        logoutUser();
    });

    it.each(['/explore', '/explore/graphs', '/explore/exportable'])('opens %s to an anonymous visitor', async (route) => {
        const memoryRouter = renderRoute(route);

        expect(await screen.findByRole('heading', { name: 'Explore data' })).toBeInTheDocument();
        expect(memoryRouter.state.location.pathname).toBe(route);
    });

    it('sends an anonymous visitor of the export page to the login page: exporting needs an account', async () => {
        const memoryRouter = renderRoute('/explore/export');

        await waitFor(() => expect(memoryRouter.state.location.pathname).toBe('/login'));
    });

    it('opens the export page, not an Explore tab, to a logged-in user', async () => {
        window.sessionStorage.clear();
        loginAsUser();
        const memoryRouter = renderRoute('/explore/export');

        expect(await screen.findByRole('heading', { name: 'Export selection' })).toBeInTheDocument();
        expect(screen.getByText(/There is no selection to export/)).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Explore data' })).not.toBeInTheDocument();
        expect(memoryRouter.state.location.pathname).toBe('/explore/export');
    });

    it('still sends an anonymous visitor of the projects to the login page', async () => {
        const memoryRouter = renderRoute('/projects');

        await waitFor(() => expect(memoryRouter.state.location.pathname).toBe('/login'));
    });
});
