import type { AdminOrganisation } from "../api/adminOrganisations.api";

/**
 * The organisation kept by default: the one with an EDMO id, else the one with a ROR id, else the one
 * with the most users.
 */
export function defaultMergeTarget(organisations: AdminOrganisation[]): AdminOrganisation | undefined {
    return [...organisations].sort((a, b) =>
        Number(b.organisation_edmo_id !== null) - Number(a.organisation_edmo_id !== null)
        || Number(b.organisation_ror_id !== null) - Number(a.organisation_ror_id !== null)
        || b.user_count - a.user_count
        || a.organisation_id - b.organisation_id)[0];
}
