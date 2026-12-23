import { http } from "@/shared/api/http";
import type { SearchFilter } from "@/shared/types/api";

/** EDMO, the European Directory of Marine Organisations: the page of an organisation. */
export const EDMO_REPORT_URL = "https://edmo.seadatanet.org/report/";

/** The backend returns at most this many EDMO matches, taken in no particular order by EDMO. */
export const EDMO_MAX_RESULTS = 200;

/** ROR, the Research Organization Registry: the page of an organisation is this URL followed by its id. */
export const ROR_URL = "https://ror.org/";

/** ROR answers its 20 best matches: more of the name narrows them. */
export const ROR_MAX_RESULTS = 20;

/** An organisation of the referential (admin view), with its number of active users. */
export interface AdminOrganisation {
    organisation_id: number;
    organisation_name: string;
    organisation_edmo_id: number | null;
    /** ROR id, e.g. "05r5y6641", for an organisation that is not in EDMO. */
    organisation_ror_id: string | null;
    organisation_creation_utc_date_time: string;
    /** Last change or merge; null when none is known. */
    organisation_modification_utc_date_time?: string | null;
    user_count: number;
}

/** An organisation found in EDMO. */
export interface EdmoOrganisation {
    edmo_id: number;
    name: string;
}

/** An organisation found in ROR. */
export interface RorOrganisation {
    ror_id: string;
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
 * Rename an organisation (its users follow) and/or set its EDMO id and/or its ROR id (null removes them).
 * Route: PATCH /organisations/:id
 */
export async function updateOrganisation(
    organisationId: number,
    update: { organisation_name?: string; organisation_edmo_id?: number | null; organisation_ror_id?: string | null },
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

/**
 * Active ROR organisations matching `name` (at least 3 characters; ROR's search on names, acronyms and
 * aliases), or the one with the ROR id or URL typed. The backend answers 502 when ROR cannot be reached.
 * Route: GET /organisations/ror?name=
 */
export async function searchRorOrganisations(name: string): Promise<RorOrganisation[]> {
    return http<RorOrganisation[]>(`/organisations/ror?${new URLSearchParams({ name }).toString()}`);
}
