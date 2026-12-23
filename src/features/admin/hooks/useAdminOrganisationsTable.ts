import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useServerTable } from "@/shared/hooks/useServerTable";
import type { ServerFields } from "@/shared/hooks/useServerGridModels";
import type { SearchFilter } from "@/shared/types/api";
import { REFERENCE_QUERY_KEYS } from "@/shared/api/referenceData.hooks";
import { type AdminOrganisation, deleteOrganisation, searchOrganisations } from "../api/adminOrganisations.api";

/** What the organisation search can sort and filter on, per column of the ORGANISATIONS grid. */
const ORGANISATION_FIELDS: ServerFields = {
    organisation_id: { sort: "organisation_id", filter: "organisation_id", type: "number" },
    organisation_name: { sort: "organisation_name", filter: "organisation_name" },
    organisation_edmo_id: { sort: "organisation_edmo_id", filter: "organisation_edmo_id", type: "number" },
    organisation_ror_id: { sort: "organisation_ror_id", filter: "organisation_ror_id" },
    user_count: { sort: "user_count", filter: "user_count", type: "number" },
    organisation_creation_utc_date_time: { sort: "organisation_creation_utc_date_time" },
    organisation_modification_utc_date_time: { sort: "organisation_modification_utc_date_time" },
};

/** React Query key of the admin organisation lists; invalidate it to refresh them. */
export const ADMIN_ORGANISATIONS_QUERY_KEY = ["admin", "organisations"] as const;

const NO_EXTRA_FILTERS: SearchFilter[] = [];
/** The organisations with neither EDMO nor ROR id: the ones left to identify. */
const UNIDENTIFIED_FILTERS: SearchFilter[] = [
    { field: "organisation_edmo_id", operator: "=", value: "null" },
    { field: "organisation_ror_id", operator: "=", value: "null" },
];

/**
 * Hook backing the admin ORGANISATIONS tab: server-side pagination, sort and
 * search against POST /organisations/searches, checkbox selection, and the bulk
 * DELETE of organisations without users. Renaming, the EDMO and ROR ids and merging go
 * through dialogs that call `refreshAfterChange` once done.
 */
export const useAdminOrganisationsTable = (unidentifiedOnly = false) => {
    const queryClient = useQueryClient();
    const extraFilters = useMemo(() => (unidentifiedOnly ? UNIDENTIFIED_FILTERS : NO_EXTRA_FILTERS), [unidentifiedOnly]);

    const table = useServerTable<AdminOrganisation>({
        queryKey: [...ADMIN_ORGANISATIONS_QUERY_KEY],
        fetchPage: async ({ page, limit, filters, sort_by }) => {
            const response = await searchOrganisations({ page, limit, filters, sort_by });
            return { rows: response.organisations ?? [], total: response.search_info?.total ?? 0 };
        },
        defaultAttribute: "organisation_name",
        numericAttributes: ["organisation_id", "organisation_edmo_id"],
        extraFilters,
        serverFields: ORGANISATION_FIELDS,
        defaultSort: "asc(organisation_name)",
    });

    const { runBulkAction, selectedIds, refetch } = table;

    /**
     * After a rename, an EDMO or ROR id or a merge: the grid, the user lists (their
     * organisation) and the organisation names offered in the forms change.
     */
    const refreshAfterChange = useCallback(async () => {
        await Promise.all([
            refetch(),
            queryClient.invalidateQueries({ queryKey: REFERENCE_QUERY_KEYS.organisations }),
            queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        ]);
    }, [refetch, queryClient]);

    /** Delete the selected organisations; the backend refuses the ones that still have users. */
    const handleDeleteOrganisations = useCallback(async () => {
        await runBulkAction({
            action: (organisationId) => deleteOrganisation(organisationId),
            confirm: {
                title: "Delete organisations",
                message: `${selectedIds.length} organisation(s) will be deleted. An organisation that still has users cannot be deleted: merge it into another one instead.`,
                confirmLabel: "Delete",
            },
            successMessage: "Organisation(s) deleted.",
            failureMessage: "Some organisations were not deleted: they still have users, merge them instead.",
        });
        await queryClient.invalidateQueries({ queryKey: REFERENCE_QUERY_KEYS.organisations });
    }, [runBulkAction, selectedIds.length, queryClient]);

    return { ...table, handleDeleteOrganisations, refreshAfterChange };
};
