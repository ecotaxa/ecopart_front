import { http } from "@/shared/api/http";
import type { SearchFilter } from "@/shared/types/api";

/** EDMO, the European Directory of Marine Organisations: the page of an organisation. */
export const EDMO_REPORT_URL = "https://edmo.seadatanet.org/report/";

/** The backend returns at most this many EDMO matches, taken in no particular order by EDMO. */
export const EDMO_MAX_RESULTS = 200;

/** An organisation of the referential (admin view), with its number of active users. */
export interface AdminOrganisation {
    organisation_id: number;
    organisation_name: string;
    organisation_edmo_id: number | null;
    organisation_creation_utc_date_time: string;
    user_count: number;
}

/** An organisation found in EDMO. */
export interface EdmoOrganisation {
    edmo_id: number;
    name: string;
}

export interface OrganisationSearchParams {
    page: number;
    limit: number;
    sort_by?: string;
    filters?: SearchFilter[];
}

export interface OrganisationSearchResponse {
    search_info: { total: number; page: number; limit: number; pages?: number; total_on_page?: number };
    organisations: AdminOrganisation[];
}

/**
 * Paginated organisation search (admins only).
 * Route: POST /organisations/searches — pagination and sort in the query, filters in the body.
 */
export async function searchOrganisations(params: OrganisationSearchParams): Promise<OrganisationSearchResponse> {
    const query = new URLSearchParams({ page: String(params.page), limit: String(params.limit) });
    if (params.sort_by) query.set("sort_by", params.sort_by);
    return http<OrganisationSearchResponse>(`/organisations/searches?${query.toString()}`, {
        method: "POST",
        body: JSON.stringify(params.filters ?? []),
    });
}

/**
 * Rename an organisation (its users follow) and/or set its EDMO id (null removes it).
 * Route: PATCH /organisations/:id
 */
export async function updateOrganisation(
    organisationId: number,
    update: { organisation_name?: string; organisation_edmo_id?: number | null },
): Promise<AdminOrganisation> {
    return http<AdminOrganisation>(`/organisations/${organisationId}`, {
        method: "PATCH",
        body: JSON.stringify(update),
    });
}

/**
 * Merge organisations into the target: their users move to it, they are deleted.
 * Route: POST /organisations/:id/merge
 */
export async function mergeOrganisations(targetId: number, mergedIds: number[]): Promise<AdminOrganisation> {
    return http<AdminOrganisation>(`/organisations/${targetId}/merge`, {
        method: "POST",
        body: JSON.stringify({ organisation_ids: mergedIds }),
    });
}

/**
 * Delete an organisation without users.
 * Route: DELETE /organisations/:id
 */
export async function deleteOrganisation(organisationId: number): Promise<void> {
    return http<void>(`/organisations/${organisationId}`, { method: "DELETE" });
}

/**
 * EDMO organisations whose name contains `name` (at least 3 characters), or the one with the
 * EDMO id typed. At most EDMO_MAX_RESULTS; the backend answers 502 when EDMO cannot be reached.
 * Route: GET /organisations/edmo?name=
 */
export async function searchEdmoOrganisations(name: string): Promise<EdmoOrganisation[]> {
    return http<EdmoOrganisation[]>(`/organisations/edmo?${new URLSearchParams({ name }).toString()}`);
}
