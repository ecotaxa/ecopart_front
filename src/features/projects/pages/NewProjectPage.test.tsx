import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Routes, Route } from 'react-router-dom';
import { http, HttpResponse } from 'msw';

import NewProjectPage from './NewProjectPage';
import ProjectDetailsPage from './ProjectDetailsPage';
import { renderWithRouter } from '@/test/utils';
import { server } from '@/test/msw/server';
import { loginAsUser } from '@/test/helpers/auth.helpers';

// Helper to fill the massive form
async function fillValidProjectForm(user: UserEvent) {
    // 1. Root Folder
    await user.type(screen.getByLabelText(/Root folder path/i), '/data/my_new_project');

    // 2. Instrument
    // MUI Selects (combobox) need to be clicked, then the option selected
    await waitFor(() => {
        expect(screen.getByLabelText(/Instrument \*/i)).toBeEnabled();
    });
    await user.click(screen.getByLabelText(/Instrument \*/i));
    await user.click(await screen.findByRole('option', { name: 'UVP5HD' }));
    await user.type(screen.getByLabelText(/Instrument serial number/i), 'sn123');

    // 3. Metadata
    await user.type(screen.getByLabelText(/Project title/i), 'Test Project Title');
    await user.type(screen.getByLabelText(/Project acronym/i), 'TPT');

    // Ship is an autocomplete (multiple)
    const shipInput = screen.getByLabelText(/Ship/i);
    await user.type(shipInput, 'tara');
    // Wait for the portal dropdown to render the option
    await user.click(await screen.findByRole('option', { name: 'tara' }));

    // 4. Cruise and Description
    await user.type(screen.getByLabelText(/Cruise/i), 'tara_2026');
    await user.type(screen.getByLabelText(/Project description/i), 'A description of the project');

    // 5. People
    await user.type(screen.getByLabelText(/Data owner name/i), 'Owner Name');
    await user.type(screen.getByLabelText(/Data owner email/i), 'owner@test.com');
    await user.type(screen.getByLabelText(/Chief scientist name/i), 'Scientist Name');
    await user.type(screen.getByLabelText(/Chief scientist email/i), 'scientist@test.com');
    await user.type(screen.getByLabelText(/Operator name/i), 'Operator Name');
    await user.type(screen.getByLabelText(/Operator email/i), 'op@test.com');
}

describe('NewProjectPage (Functional)', () => {

    beforeEach(() => {
        loginAsUser();
        vi.clearAllMocks();

        // Essential Mocks for the page to load without errors
        server.use(
            // Mock active users for privileges dropdown
            http.post('*/users/searches*', () => {
                return HttpResponse.json({
                    // Must match the currentUser ID (1)
                    users: [{ user_id: 1, first_name: 'John', last_name: 'Doe', email: 'john@doe.com' }]
                });
            }),
            // Mock ecotaxa instances
            http.get('*/ecotaxa_instances', () => {
                return HttpResponse.json([{
                    ecotaxa_instance_id: 1, ecotaxa_instance_name: "FR", ecotaxa_instance_description: "Desc", ecotaxa_instance_url: "url"
                }]);
            }),
            // Mock ecotaxa accounts for the user
            http.get('*/users/*/ecotaxa_account', () => {
                return HttpResponse.json({ ecotaxa_accounts: [] });
            }),
            // Prevent network passthrough when tests navigate to ProjectDetails import tab.
            http.get('*/projects/*/samples/can_be_imported', () => HttpResponse.json([])),
            http.get('*/projects/*/ecotaxa_samples/can_be_imported', () => HttpResponse.json([])),
            http.get('*/projects/*/ctd_samples/can_be_imported', () => HttpResponse.json([]))
        );
    });

    // TC-H1: Initial Render & Auto-fill
    it('TC-H1: should render the form and auto-fill the current user in privileges', async () => {
        renderWithRouter(<NewProjectPage />);

        expect(await screen.findByRole('heading', { name: /^New project$/i })).toBeInTheDocument();

        // Verify Privileges Auto-fill
        // The component automatically adds the logged-in user (John Doe, ID 1) as a Manager.
        const privilegesSection = screen.getByText('Privileges').closest('.MuiBox-root')!;

        // The user list comes from an async API call (GET /users).
        // Therefore, we must use 'await findByText' instead of 'getByText'.
        // Also, MUI Selects display their current value text directly in the DOM.
        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/John Doe/i)).toBeInTheDocument();

        // Check that the Manager toggle is pressed
        const managerToggle = within(privilegesSection as HTMLElement).getByRole('button', { name: /Manager/i });
        expect(managerToggle).toHaveAttribute('aria-pressed', 'true');
    }, 10000);

    // TC-H1b: Privileges section explains the EcoTaxa annotation / export policy.
    it('TC-H1b: shows the EcoTaxa annotation & export permissions note in Privileges', async () => {
        renderWithRouter(<NewProjectPage />);

        await screen.findByRole('heading', { name: /^New project$/i });

        expect(
            await screen.findByText(/Annotation permissions in EcoTaxa must be configured directly in EcoTaxa/i),
        ).toBeInTheDocument();
    }, 10000);

    // TC-H2: Validation (Empty Submit)
    it('TC-H2: should prevent submission and show error if mandatory fields are empty', async () => {
        const user = userEvent.setup({ delay: null });
        renderWithRouter(<NewProjectPage />);

        await screen.findByRole('heading', { name: /^New project$/i });

        const createButton = screen.getByRole('button', { name: /^CREATE$/i });
        await user.click(createButton);

        // Expect the snackbar to show the first validation error
        const alerts = await screen.findAllByText(/Root folder path is required/i);
        expect(alerts.length).toBeGreaterThan(0);
    }, 20000);

    // TC-H3: Successful Project Creation
    // Increased timeout to 35 seconds (35000) for this heavy form-filling test
    it('TC-H3: should submit successfully and redirect to the project stats tab', async () => {
        // Disable delay in userEvent to type faster during tests
        const user = userEvent.setup({ delay: null });

        const createdProjectId = 999;

        server.use(
            http.post('*/projects', () => {
                return HttpResponse.json({ project_id: createdProjectId }, { status: 201 });
            }),
            http.post('*/projects/searches', async ({ request }) => {
                const body = await request.json();
                const filters = Array.isArray(body) ? body : [];
                const projectIdFilter = filters.find((filter: { field?: string; value?: unknown }) => filter.field === 'project_id');

                if (projectIdFilter?.value === createdProjectId) {
                    return HttpResponse.json({
                        search_info: { total: 1, page: 1, limit: 1 },
                        projects: [{
                            project_id: createdProjectId,
                            project_title: 'Test Project Title',
                            project_acronym: 'TPT',
                            instrument_model: 'UVP5HD',
                            root_folder_path: '/data/my_new_project',
                            privacy_duration: 2,
                            visible_duration: 24,
                            public_duration: 36,
                            // The logged-in creator manages the new project, so its IMPORT DATA action is offered.
                            managers: [{ user_id: 1 }],
                            members: [],
                            contact: null
                        }]
                    });
                }

                return HttpResponse.json({ search_info: { total: 0, page: 1, limit: 1 }, projects: [] });
            })
        );

        renderWithRouter(
            <Routes>
                <Route path="/new-project" element={<NewProjectPage />} />
                <Route path="/projects/:id/:tabName?" element={<ProjectDetailsPage />} />
            </Routes>,
            { route: '/new-project' }
        );

        await screen.findByRole('heading', { name: /^New project$/i });

        // Fill all mandatory fields
        await fillValidProjectForm(user);

        // Click Submit
        const createButton = screen.getByRole('button', { name: /^CREATE$/i });
        await user.click(createButton);

        // Verify Success Toast
        expect(await screen.findByText(/Project successfully created/i)).toBeInTheDocument();

        // Verify Redirection using a tab that only exists on the details page
        await waitFor(() => {
            expect(screen.getByRole('tab', { name: /STATS/i })).toBeInTheDocument();
        }, { timeout: 4000 });

        // The new project opens on STATS, which offers its first import.
        expect(screen.getByRole('tab', { name: /STATS/i })).toHaveAttribute('aria-selected', 'true');
        expect(await screen.findByRole('button', { name: /IMPORT DATA/i })).toBeInTheDocument();
    }, 90000);

    // TC-H4: Error Handling (API Failure)
    // Increased timeout to 120000 ms (120 seconds) for this heavy form-filling test
    it('TC-H4: should handle backend creation errors gracefully', async () => {
        const user = userEvent.setup({ delay: null });

        server.use(
            http.post('*/projects', () => {
                // Match the response structure expected by our HTTP client / extractErrorMessage
                return HttpResponse.json({ message: "Failed to insert into database" }, { status: 500 });
            })
        );

        renderWithRouter(<NewProjectPage />);

        await screen.findByRole('heading', { name: /^New project$/i });
        await fillValidProjectForm(user);

        const createButton = screen.getByRole('button', { name: /^CREATE$/i });
        await user.click(createButton);

        // The exact error message should appear in the alert
        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText(/Failed to insert into database/i)).toBeInTheDocument();
    }, 120000);

    // TC-H5: Complex Sections Interaction
    it('TC-H5: should allow interacting with EcoTaxa and Privileges dynamic sections', async () => {
        const user = userEvent.setup({ delay: null });

        // We need to ensure MSW provides valid data for the dropdowns
        server.use(
            http.post('*/users/searches*', () => {
                return HttpResponse.json({
                    users: [
                        { user_id: 1, first_name: 'John', last_name: 'Doe', email: 'john@doe.com' },
                        { user_id: 2, first_name: 'Jane', last_name: 'Smith', email: 'jane@smith.com' } // Second user needed for the dropdown
                    ]
                });
            }),
            http.get('*/ecotaxa_instances', () => {
                return HttpResponse.json([{
                    ecotaxa_instance_id: 1, ecotaxa_instance_name: "FR", ecotaxa_instance_description: "Desc", ecotaxa_instance_url: "url"
                }]);
            })
        );

        renderWithRouter(<NewProjectPage />);
        await screen.findByRole('heading', { name: /^New project$/i });

        // --- 1. Interact with Privileges Section ---

        const privilegesSection = screen.getByText('Privileges').closest('.MuiBox-root')!;

        // Wait for the first auto-filled user to be present
        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/John Doe/i)).toBeInTheDocument();

        // Click "Add user"
        const addUserButton = within(privilegesSection as HTMLElement).getByRole('button', { name: /Add user/i });
        await user.click(addUserButton);

        // Select the second row's autocomplete and search instantly by typing.
        const userComboboxes = within(privilegesSection as HTMLElement).getAllByRole('combobox', { name: /Select user/i });
        const newUserSelect = userComboboxes[1];
        await user.click(newUserSelect);
        await user.type(newUserSelect, 'Jane');

        // Select 'Jane Smith'
        const janeOption = await screen.findByRole('option', { name: /Jane Smith/i });
        await user.click(janeOption);

        // Verify Jane is selected in the combobox
        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/Jane Smith/i)).toBeInTheDocument();
    }, 60000);


    // TC-H9: linking an existing EcoTaxa project and creating a new one exclude each other
    it('TC-H9: picking an EcoTaxa project turns the creation of a new EcoTaxa project off', async () => {
        const user = userEvent.setup({ delay: null });
        server.use(
            http.get('*/users/*/ecotaxa_account/7/projects', () => HttpResponse.json([
                { ecotaxa_project_id: 16188, ecotaxa_project_title: 'Tara UVP6', ecotaxa_project_instrument: 'UVP6', ecotaxa_project_object_count: 1200, ecotaxa_project_validated_pct: 40, already_linked: false },
                { ecotaxa_project_id: 900, ecotaxa_project_title: 'Old cruise', ecotaxa_project_instrument: 'UVP6', ecotaxa_project_object_count: null, ecotaxa_project_validated_pct: null, already_linked: true },
            ])),
            http.get('*/users/*/ecotaxa_account', () => HttpResponse.json({
                ecotaxa_accounts: [{
                    ecotaxa_account_id: 7,
                    ecotaxa_account_ecotaxa_id: 70,
                    ecotaxa_user_name: 'John Doe',
                    ecotaxa_user_login: 'john@doe.com',
                    ecotaxa_expiration_date: '2099-01-01T00:00:00.000Z',
                    ecotaxa_account_instance_id: 1,
                    ecotaxa_account_instance_name: 'FR',
                }],
            })),
        );

        renderWithRouter(<NewProjectPage />);

        const createSwitch = await screen.findByRole('switch', { name: /Create a new EcoTaxa project/i });
        expect(createSwitch).toBeChecked();
        // The first linked account is picked once loaded, which enables the project picker.
        const projectInput = screen.getByRole('combobox', { name: /^EcoTaxa project/i });
        await waitFor(() => expect(projectInput).toBeEnabled());

        await user.click(projectInput);
        // A project already linked to an EcoPart project is listed but cannot be picked.
        expect(await screen.findByRole('option', { name: /Old cruise/i })).toHaveAttribute('aria-disabled', 'true');
        await user.click(screen.getByRole('option', { name: /Tara UVP6/i }));
        expect(projectInput).toHaveValue('Tara UVP6 (#16188)');
        expect(createSwitch).not.toBeChecked();

        // Turning the creation back on clears the picked project.
        await user.click(createSwitch);
        expect(createSwitch).toBeChecked();
        expect(projectInput).toHaveValue('');
    }, 30000);

    // TC-H6: Load Metadata Failure Resilience
    it('TC-H6: should preserve entered values and show error when metadata loading fails', async () => {
        const user = userEvent.setup({ delay: null });

        server.use(
            http.get('*/file_system/import_folder_metadata*', () => {
                return HttpResponse.json({ message: 'Invalid folder path' }, { status: 500 });
            })
        );

        renderWithRouter(<NewProjectPage />);

        await screen.findByRole('heading', { name: /^New project$/i });

        const rootPathInput = screen.getByLabelText(/Root folder path/i);
        const acronymInput = screen.getByLabelText(/Project acronym/i);

        await user.type(rootPathInput, '/invalid/folder/path');
        await user.type(acronymInput, 'MANUAL');

        await user.click(screen.getByRole('button', { name: /Load metadata/i }));

        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText(/Failed to load metadata/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/Project acronym/i)).toHaveValue('MANUAL');
        expect(screen.getByLabelText(/Root folder path/i)).toHaveValue('/invalid/folder/path');
    }, 60000);

    it('TC-H7: should append existing metadata people to privileges as members on Load metadata', async () => {
        const user = userEvent.setup({ delay: null });

        server.use(
            http.post('*/users/searches*', () => {
                return HttpResponse.json({
                    users: [
                        { user_id: 1, first_name: 'John', last_name: 'Doe', email: 'john@doe.com' },
                        { user_id: 2, first_name: 'Jane', last_name: 'Smith', email: 'jane@smith.com' },
                        { user_id: 3, first_name: 'Alex', last_name: 'Ray', email: 'alex@ray.com' },
                    ]
                });
            }),
            http.get('*/file_system/import_folder_metadata*', () => {
                return HttpResponse.json({
                    project_acronym: 'TST',
                    project_description: 'description',
                    cruise: 'test_cruise',
                    ship: 'tara',
                    serial_number: 'sn001',
                    instrument_model: 'UVP5HD',
                    data_owner: { name: 'Jane Smith', email: 'jane@smith.com', ecopart_user_id: 2 },
                    operator: { name: 'Alex Ray', email: 'alex@ray.com', ecopart_user_id: 3 },
                    chief_scientist: { name: 'Ghost User', email: 'ghost@none.com', ecopart_user_id: 999 },
                });
            })
        );

        renderWithRouter(<NewProjectPage />);
        await screen.findByRole('heading', { name: /^New project$/i });

        await user.type(screen.getByLabelText(/Root folder path/i), '/data/UVP5_sn001_TST');
        await user.click(screen.getByRole('button', { name: /Load metadata/i }));

        const privilegesSection = screen.getByText('Privileges').closest('.MuiBox-root')!;

        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/John Doe \(john@doe.com\)/i)).toBeInTheDocument();
        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/Jane Smith \(jane@smith.com\)/i)).toBeInTheDocument();
        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/Alex Ray \(alex@ray.com\)/i)).toBeInTheDocument();
        expect(within(privilegesSection as HTMLElement).queryByText(/Ghost User/i)).not.toBeInTheDocument();
    }, 25000);

    it('TC-H8: should wait for active users before appending metadata privileges', async () => {
        const user = userEvent.setup({ delay: null });
        let releaseUsers!: () => void;

        const usersLoaded = new Promise<void>((resolve) => {
            releaseUsers = () => resolve();
        });

        server.use(
            http.post('*/users/searches*', async () => {
                await usersLoaded;
                return HttpResponse.json({
                    users: [
                        { user_id: 1, first_name: 'John', last_name: 'Doe', email: 'john@doe.com' },
                        { user_id: 2, first_name: 'Jane', last_name: 'Smith', email: 'jane@smith.com' },
                        { user_id: 3, first_name: 'Alex', last_name: 'Ray', email: 'alex@ray.com' },
                    ]
                });
            }),
            http.get('*/file_system/import_folder_metadata*', () => {
                return HttpResponse.json({
                    project_acronym: 'TST',
                    project_description: 'description',
                    cruise: 'test_cruise',
                    ship: 'tara',
                    serial_number: 'sn001',
                    instrument_model: 'UVP5HD',
                    data_owner: { name: 'Jane Smith', email: 'jane@smith.com', ecopart_user_id: 2 },
                    operator: { name: 'Alex Ray', email: 'alex@ray.com', ecopart_user_id: 3 },
                    chief_scientist: { name: 'Ghost User', email: 'ghost@none.com', ecopart_user_id: 999 },
                });
            })
        );

        renderWithRouter(<NewProjectPage />);
        await screen.findByRole('heading', { name: /^New project$/i });

        await user.type(screen.getByLabelText(/Root folder path/i), '/data/UVP5_sn001_TST');
        await user.click(screen.getByRole('button', { name: /Load metadata/i }));

        const privilegesSection = screen.getByText('Privileges').closest('.MuiBox-root')!;

        expect(within(privilegesSection as HTMLElement).queryByDisplayValue(/Jane Smith \(jane@smith.com\)/i)).not.toBeInTheDocument();
        expect(within(privilegesSection as HTMLElement).queryByDisplayValue(/Alex Ray \(alex@ray.com\)/i)).not.toBeInTheDocument();

        releaseUsers();

        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/Jane Smith \(jane@smith.com\)/i)).toBeInTheDocument();
        expect(await within(privilegesSection as HTMLElement).findByDisplayValue(/Alex Ray \(alex@ray.com\)/i)).toBeInTheDocument();
        expect(within(privilegesSection as HTMLElement).queryByText(/Ghost User/i)).not.toBeInTheDocument();
    }, 30000);

    // TC-H8b: Loading State During Submission
    it('TC-H8b: should show loader and disable CREATE button during project submission', async () => {
        const user = userEvent.setup({ delay: null });

        let resolveProjectCreation!: () => void;
        const projectCreationInProgress = new Promise<void>((resolve) => {
            resolveProjectCreation = () => resolve();
        });

        const createdProjectId = 999;

        server.use(
            http.post('*/projects', async () => {
                // Simulate a slow API call
                await projectCreationInProgress;
                return HttpResponse.json({ project_id: createdProjectId }, { status: 201 });
            }),
            http.post('*/projects/searches', async ({ request }) => {
                const body = await request.json();
                const filters = Array.isArray(body) ? body : [];
                const projectIdFilter = filters.find((filter: { field?: string; value?: unknown }) => filter.field === 'project_id');

                if (projectIdFilter?.value === createdProjectId) {
                    return HttpResponse.json({
                        search_info: { total: 1, page: 1, limit: 1 },
                        projects: [{
                            project_id: createdProjectId,
                            project_title: 'Test Project Title',
                            project_acronym: 'TPT',
                            instrument_model: 'UVP5HD',
                            root_folder_path: '/data/my_new_project',
                            privacy_duration: 2,
                            visible_duration: 24,
                            public_duration: 36,
                            managers: [],
                            members: [],
                            contact: null
                        }]
                    });
                }

                return HttpResponse.json({ search_info: { total: 0, page: 1, limit: 1 }, projects: [] });
            })
        );

        renderWithRouter(
            <Routes>
                <Route path="/new-project" element={<NewProjectPage />} />
                <Route path="/projects/:id/:tabName?" element={<ProjectDetailsPage />} />
            </Routes>,
            { route: '/new-project' }
        );

        await screen.findByRole('heading', { name: /^New project$/i });

        // Fill all mandatory fields
        await fillValidProjectForm(user);

        // Click Submit
        const createButton = screen.getByRole('button', { name: /^CREATE$/i });
        await user.click(createButton);

        // Wait a bit for the async submission to start
        await waitFor(() => {
            expect(createButton).toBeDisabled();
        });

        // Verify the loader is displayed
        expect(screen.getByRole('progressbar')).toBeInTheDocument();

        // Resolve the project creation to complete the submission
        resolveProjectCreation();

        // Verify Success Toast and Redirection
        expect(await screen.findByText(/Project successfully created/i)).toBeInTheDocument();
    }, 90000);


});