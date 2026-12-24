import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';

// Mock the router before importing the hook to prevent 'useNavigate() may be used only in the context of a <Router>' error
vi.mock('react-router-dom', () => ({
    useNavigate: () => vi.fn(),
}));

// Mock the auth store to provide a predictable user
vi.mock('@/features/auth/store/auth.store', () => ({
    useAuthStore: () => ({ user_id: 1, first_name: 'Admin' })
}));

import { useNewProjectForm } from './useNewProjectForm';

/** Every required field filled in, so only the rule under test can block the submit. */
const fillValidValues = (updateField: ReturnType<typeof useNewProjectForm>['updateField']) => {
    updateField('rootFolderPath', 'valid');
    updateField('instrument', { model: 'A', serialNumber: 'B' });
    updateField('metadata', { title: 'T', acronym: 'A', cruise: 'C', description: 'D', ship: ['S'] });
    updateField('people', {
        dataOwnerName: 'N',
        dataOwnerEmail: 'owner@test.com',
        chiefScientistName: 'N',
        chiefScientistEmail: 'chief@test.com',
        operatorName: 'N',
        operatorEmail: 'operator@test.com'
    });
    updateField('privileges', [{ userId: "1", role: "Manager", contact: true }]);
};

describe('useNewProjectForm Hook (Unit)', () => {

    beforeEach(() => {
        vi.clearAllMocks();
        server.resetHandlers();
        server.use(
            http.post('*/users/searches*', () => {
                return HttpResponse.json({
                    search_info: { total: 0, page: 1, limit: 100 },
                    users: []
                });
            })
        );
    });

    // TC-L1: Initial State
    it('TC-L1: should initialize with correct default privacy values', () => {
        const { result } = renderHook(() => useNewProjectForm());

        expect(result.current.values.privacy.privateMonths).toBe(2);
        expect(result.current.values.privacy.visibleMonths).toBe(24);
        expect(result.current.values.privacy.publicMonths).toBe(36);
        expect(result.current.values.importSettings.enableDescentFilter).toBe(true);
        expect(result.current.values.importSettings.filteredProject).toBe(false);
        expect(result.current.values.importSettings.timeDurationCheck).toBe(true);
        expect(result.current.values.importSettings.ctdCheck).toBe(true);
        expect(result.current.values.ecoTaxa.createNewProject).toBe(true);
    });

    // TC-L2: updateField logic
    it('TC-L2: should correctly merge nested state updates and clear related errors', () => {
        const { result } = renderHook(() => useNewProjectForm());

        // We wrap state mutations in `act()` when testing hooks directly
        act(() => {
            // Force an initial error
            result.current.updateField('metadata', { title: '' }); // We assume validation ran and set an error, but let's just update the field
        });

        act(() => {
            result.current.updateField('metadata', { title: 'New Title' });
        });

        // The title should be updated
        expect(result.current.values.metadata.title).toBe('New Title');
        // The acronym should NOT have been overwritten (it should remain empty string)
        expect(result.current.values.metadata.acronym).toBe('');
    });

    // TC-L3: handleLoadMetadata
    it('TC-L3: should parse valid folder paths and set metadata', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('rootFolderPath', '/my/server/UVP5_sn123_mission_2026');
        });

        await act(async () => {
            await result.current.handleLoadMetadata();
        });

        expect(result.current.values.instrument.model).toBe('UVP5HD'); // Because "UVP5" maps to "UVP5HD"
        expect(result.current.values.instrument.serialNumber).toBe('sn123');
        expect(result.current.values.metadata.acronym).toBe('mission_2026');
        expect(result.current.snackbar.severity).toBe('success');
    });

    it('TC-L3.0: should normalize relative server paths before loading metadata', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        server.use(
            http.get('*/file_system/import_folder_metadata*', ({ request }) => {
                const url = new URL(request.url);

                expect(url.searchParams.get('folder_path')).toBe('remote/ftp_plankton/Ecotaxa_Data_to_import/uvp6_sn000241lp_20240404_h');

                return HttpResponse.json({
                    project_acronym: 'UVP6',
                    project_description: '',
                    cruise: '',
                    ship: '',
                    serial_number: 'sn000241lp',
                    instrument_model: 'UVP6',
                });
            })
        );

        act(() => {
            result.current.updateField('rootFolderPath', 'remote/ftp_plankton/Ecotaxa_Data_to_import/uvp6_sn000241lp_20240404_h');
        });

        await act(async () => {
            await result.current.handleLoadMetadata();
        });

        expect(result.current.snackbar.severity).toBe('success');
    });

    it('TC-L3.1: should show error if folder path format is invalid', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('rootFolderPath', '/invalid_format');
        });

        await act(async () => {
            await result.current.handleLoadMetadata();
        });

        expect(result.current.snackbar.severity).toBe('error');
        expect(result.current.values.instrument.model).toBe('');
    });

    it('TC-L3.2: should preserve existing values when metadata loading fails', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('instrument', { model: 'IFCB', serialNumber: 'sn777' });
            result.current.updateField('metadata', { title: 'Existing Title', acronym: 'EXI' });
            result.current.updateField('rootFolderPath', '/invalid_format');
        });

        await act(async () => {
            await result.current.handleLoadMetadata();
        });

        expect(result.current.snackbar.severity).toBe('error');
        expect(result.current.values.instrument.model).toBe('IFCB');
        expect(result.current.values.instrument.serialNumber).toBe('sn777');
        expect(result.current.values.metadata.title).toBe('Existing Title');
        expect(result.current.values.metadata.acronym).toBe('EXI');
    });

    // TC-L4: Validation Logic (Triggering internal errors)
    it('TC-L4: should generate correct internal error state on invalid submit', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        // We try to submit an empty form
        await act(async () => {
            await result.current.handleSubmit();
        });

        // The hook's internal errors object should be populated
        expect(result.current.errors.rootFolderPath).toBe("Root folder path is required.");
        expect(result.current.errors.instrumentModel).toBe("Instrument model is required.");
        expect(result.current.errors.privilegesManager).toBe("At least one user must be a manager.");
        expect(result.current.errors.privilegesContact).toBe("A contact is required.");
    });

    it('TC-L4.1: should validate delays are at least 1 month', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            // Bypass the UI parser and inject an invalid value directly
            result.current.updateField('privacy', { privateMonths: 0, visibleMonths: -5 });
        });

        await act(async () => {
            await result.current.handleSubmit();
        });

        expect(result.current.errors.privateMonths).toBe("Delay must be at least 1 month.");
        expect(result.current.errors.visibleMonths).toBe("Delay must be at least 1 month.");
    });

    // TC-L5: API Error Mapping
    it('TC-L5: should map backend error messages to the correct fields', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        // Mock a backend error containing specific keywords
        server.use(
            http.post('*/projects', () => {
                return HttpResponse.json({ message: "Invalid manager assigned" }, { status: 400 });
            })
        );

        // Fill form minimally to pass frontend validation
        act(() => {
            result.current.updateField('rootFolderPath', 'valid');
            result.current.updateField('instrument', { model: 'A', serialNumber: 'B' });
            result.current.updateField('metadata', { title: 'T', acronym: 'A', cruise: 'C', description: 'D', ship: ['S'] });
            result.current.updateField('people', {
                dataOwnerName: 'N',
                dataOwnerEmail: 'owner@test.com',
                chiefScientistName: 'N',
                chiefScientistEmail: 'chief@test.com',
                operatorName: 'N',
                operatorEmail: 'operator@test.com'
            });
            // Provide valid privileges
            result.current.updateField('privileges', [
                { userId: "1", role: "Manager", contact: true }
            ]);
        });

        await act(async () => {
            await result.current.handleSubmit();
        });

        // The hook should catch the 400 error, extract the message, and map it to `privilegesManager`
        expect(result.current.errors.privilegesManager).toBe("Invalid manager assigned");
        expect(result.current.snackbar.severity).toBe('error');
    });

    // TC-L11: a typed EcoTaxa project ID must be a valid one
    it('TC-L11: should refuse an invalid EcoTaxa project ID when linking an existing EcoTaxa project', async () => {
        let created = false;
        server.use(
            http.post('*/projects', () => {
                created = true;
                return HttpResponse.json({ project_id: 5 });
            })
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            fillValidValues(result.current.updateField);
            result.current.updateField('ecoTaxa', { instance: '1', account: '7', createNewProject: false, project: '16188abc' });
        });
        await act(async () => {
            await result.current.handleSubmit();
        });
        expect(result.current.errors.ecoTaxaProject).toBe('The EcoTaxa project ID must be a positive whole number.');
        expect(created).toBe(false);
    });

    // TC-L11b: the EcoTaxa link is optional: no new EcoTaxa project and none picked = no link,
    // even with the account preselected
    it('TC-L11b: should create the project without any EcoTaxa field when no EcoTaxa project is picked or created', async () => {
        let body: Record<string, unknown> | null = null;
        server.use(
            http.post('*/projects', async ({ request }) => {
                body = (await request.json()) as Record<string, unknown>;
                return HttpResponse.json({ project_id: 5 });
            })
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            fillValidValues(result.current.updateField);
            result.current.updateField('ecoTaxa', { instance: '1', account: '7', createNewProject: false, project: '' });
        });
        await act(async () => {
            await result.current.handleSubmit();
        });

        expect(result.current.errors.ecoTaxaProject).toBeUndefined();
        expect(body).not.toBeNull();
        for (const field of ['ecotaxa_project_id', 'ecotaxa_instance_id', 'ecotaxa_account_id', 'new_ecotaxa_project']) {
            expect(body).not.toHaveProperty(field);
        }
    });

    // TC-L12: the typed EcoTaxa project is linked, no new EcoTaxa project is asked for
    it('TC-L12: should send the typed EcoTaxa project ID instead of asking for a new EcoTaxa project', async () => {
        let body: Record<string, unknown> | null = null;
        server.use(
            http.post('*/projects', async ({ request }) => {
                body = (await request.json()) as Record<string, unknown>;
                return HttpResponse.json({ project_id: 5 });
            })
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            fillValidValues(result.current.updateField);
            result.current.updateField('ecoTaxa', { instance: '1', account: '7', createNewProject: false, project: '16188' });
        });
        await act(async () => {
            await result.current.handleSubmit();
        });

        expect(result.current.errors.ecoTaxaProject).toBeUndefined();
        expect(body).toMatchObject({ ecotaxa_project_id: 16188, ecotaxa_instance_id: 1, ecotaxa_account_id: 7 });
        expect(body).not.toHaveProperty('new_ecotaxa_project');
    });

    // TC-L13: the depth offset follows the instrument until the user sets one
    it('TC-L13: should propose 1.2 m for a UVP5 and no project offset otherwise, until the user sets one', () => {
        const { result } = renderHook(() => useNewProjectForm());
        expect(result.current.values.importSettings.overrideDepthOffset).toBeNull();

        act(() => result.current.updateField('instrument', { model: 'UVP5HD' }));
        expect(result.current.values.importSettings.overrideDepthOffset).toBe(1.2);

        act(() => result.current.updateField('instrument', { model: 'UVP6LP' }));
        expect(result.current.values.importSettings.overrideDepthOffset).toBeNull();

        act(() => result.current.updateField('importSettings', { overrideDepthOffset: 0.5 }));
        act(() => result.current.updateField('instrument', { model: 'UVP5Z' }));
        expect(result.current.values.importSettings.overrideDepthOffset).toBe(0.5);

        // A serial number change alone never touches the offset.
        act(() => result.current.updateField('importSettings', { overrideDepthOffset: null }));
        act(() => result.current.updateField('instrument', { serialNumber: 'sn2' }));
        expect(result.current.values.importSettings.overrideDepthOffset).toBeNull();
    });

    // TC-L14: an empty offset is sent as null, the backend then applies each sample's own offset
    it('TC-L14: should send a null override_depth_offset when the field is empty', async () => {
        let body: Record<string, unknown> | null = null;
        server.use(
            http.post('*/projects', async ({ request }) => {
                body = (await request.json()) as Record<string, unknown>;
                return HttpResponse.json({ project_id: 5 });
            })
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => fillValidValues(result.current.updateField));
        await act(async () => {
            await result.current.handleSubmit();
        });

        expect(body).toMatchObject({ override_depth_offset: null });
    });

    // TC-L15: a new project's data are CC BY 4.0 unless another license is picked
    it('TC-L15: should send CC BY 4.0 as data license by default, or the license picked', async () => {
        const bodies: Record<string, unknown>[] = [];
        server.use(
            http.post('*/projects', async ({ request }) => {
                bodies.push((await request.json()) as Record<string, unknown>);
                return HttpResponse.json({ project_id: 5 });
            })
        );
        const first = renderHook(() => useNewProjectForm());
        expect(first.result.current.values.privacy.license).toBe('CC-BY-4.0');
        act(() => fillValidValues(first.result.current.updateField));
        await act(async () => {
            await first.result.current.handleSubmit();
        });

        const second = renderHook(() => useNewProjectForm());
        act(() => {
            fillValidValues(second.result.current.updateField);
            second.result.current.updateField('privacy', { license: 'CC0-1.0' });
        });
        await act(async () => {
            await second.result.current.handleSubmit();
        });

        expect(bodies.map((body) => body.data_license)).toEqual(['CC-BY-4.0', 'CC0-1.0']);
    });

    // TC-L6: The title loaded from the import folder becomes a locked prefix.
    it('TC-L6: should lock the loaded title as a non-erasable prefix after loading metadata', async () => {
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('rootFolderPath', '/my/server/UVP5_sn123_mission_2026');
        });

        await act(async () => {
            await result.current.handleLoadMetadata();
        });

        // The folder name is both applied as the title and remembered as the locked prefix.
        expect(result.current.lockedTitlePrefix).toBe('UVP5_sn123_mission_2026');
        expect(result.current.values.metadata.title).toBe('UVP5_sn123_mission_2026');
    });

    // TC-L7: a typed email is looked up (debounced) in the EcoPart accounts.
    it('TC-L7: should resolve a typed people email to an EcoPart account id', async () => {
        server.use(
            http.post('*/users/searches*', () =>
                HttpResponse.json({
                    search_info: { total: 1, page: 1, limit: 1 },
                    users: [{ user_id: 7, first_name: 'Jane', last_name: 'Smith', email: 'jane@smith.com' }],
                }),
            ),
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('people', { dataOwnerEmail: 'Jane@Smith.com', dataOwnerId: undefined });
            result.current.updateField('people', { operatorEmail: 'nobody@none.com', operatorId: undefined });
        });

        // Unresolved until the (debounced) lookup answers.
        expect(result.current.values.people.dataOwnerId).toBeUndefined();

        await waitFor(() => expect(result.current.values.people.dataOwnerId).toBe(7));
        // No account behind the operator email → explicitly "not registered".
        expect(result.current.values.people.operatorId).toBeNull();
        expect(result.current.checkingPeople).toEqual({ dataOwner: false, chiefScientist: false, operator: false });
    });

    // TC-L8: a miss from the import-folder metadata is re-checked by the front
    // (the backend lookup is case-sensitive), a hit is kept as is.
    it('TC-L8: should re-check people the folder metadata could not resolve', async () => {
        server.use(
            http.get('*/file_system/import_folder_metadata*', () =>
                HttpResponse.json({
                    data_owner: { name: 'Jane Smith', email: 'Jane@Smith.com', ecopart_user_id: null },
                    operator: { name: 'Alex Ray', email: 'alex@ray.com', ecopart_user_id: 3 },
                }),
            ),
            http.post('*/users/searches*', () =>
                HttpResponse.json({
                    search_info: { total: 1, page: 1, limit: 1 },
                    users: [{ user_id: 7, first_name: 'Jane', last_name: 'Smith', email: 'jane@smith.com' }],
                }),
            ),
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('rootFolderPath', '/my/server/UVP5_sn123_mission_2026');
        });
        await act(async () => {
            await result.current.handleLoadMetadata();
        });

        // The backend id is trusted; the miss is resolved by the front lookup.
        expect(result.current.values.people.operatorId).toBe(3);
        await waitFor(() => expect(result.current.values.people.dataOwnerId).toBe(7));
    });

    // TC-L9: the "checking" flag is per person, so a malformed email — which is
    // never looked up — must not spin while another person's lookup runs.
    it('TC-L9: should only report the person whose email is actually being looked up', async () => {
        let releaseLookup: () => void = () => { };
        const lookupBlocked = new Promise<void>((resolve) => { releaseLookup = resolve; });
        server.use(
            http.post('*/users/searches*', async () => {
                await lookupBlocked;
                return HttpResponse.json({ search_info: { total: 0, page: 1, limit: 1 }, users: [] });
            }),
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('people', {
                dataOwnerEmail: 'jane@smith.com', dataOwnerId: undefined,
                chiefScientistEmail: 'not-an-email', chiefScientistId: undefined,
            });
        });

        await waitFor(() => expect(result.current.checkingPeople.dataOwner).toBe(true));
        expect(result.current.checkingPeople.chiefScientist).toBe(false);
        expect(result.current.checkingPeople.operator).toBe(false);

        await act(async () => { releaseLookup(); });
        await waitFor(() => expect(result.current.checkingPeople.dataOwner).toBe(false));
    });

    // TC-L10: clearing the email mid-lookup must not leave a spinner behind.
    it('TC-L10: should stop reporting a lookup once its email is cleared', async () => {
        server.use(
            http.post('*/users/searches*', async () => {
                await new Promise(() => { }); // never resolves: the lookup stays in flight
                return HttpResponse.json({ search_info: { total: 0, page: 1, limit: 1 }, users: [] });
            }),
        );
        const { result } = renderHook(() => useNewProjectForm());

        act(() => {
            result.current.updateField('people', { dataOwnerEmail: 'jane@smith.com', dataOwnerId: undefined });
        });
        await waitFor(() => expect(result.current.checkingPeople.dataOwner).toBe(true));

        act(() => {
            result.current.updateField('people', { dataOwnerEmail: '', dataOwnerId: undefined });
        });

        expect(result.current.checkingPeople).toEqual({ dataOwner: false, chiefScientist: false, operator: false });
    });

});