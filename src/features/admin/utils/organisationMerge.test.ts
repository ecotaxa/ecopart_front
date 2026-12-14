import { describe, it, expect } from 'vitest';

import { defaultMergeTarget } from './organisationMerge';
import type { AdminOrganisation } from '../api/adminOrganisations.api';

const organisation = (organisation_id: number, user_count: number, organisation_edmo_id: number | null = null, organisation_ror_id: string | null = null): AdminOrganisation => ({
    organisation_id, organisation_name: `O${organisation_id}`, organisation_edmo_id, organisation_ror_id, user_count,
    organisation_creation_utc_date_time: '2026-11-30T00:00:00.000Z',
});

describe('defaultMergeTarget', () => {
    it('TC-AP14: keeps the organisation with an EDMO id, else with a ROR id, else the most used, else the lowest id', () => {
        expect(defaultMergeTarget([organisation(1, 9), organisation(2, 1, 4962)])?.organisation_id).toBe(2);
        expect(defaultMergeTarget([organisation(1, 9, null, '05r5y6641'), organisation(2, 1, 4962)])?.organisation_id).toBe(2);
        expect(defaultMergeTarget([organisation(1, 9), organisation(2, 1, null, '05r5y6641')])?.organisation_id).toBe(2);
        expect(defaultMergeTarget([organisation(1, 2), organisation(2, 5)])?.organisation_id).toBe(2);
        expect(defaultMergeTarget([organisation(3, 2), organisation(2, 2)])?.organisation_id).toBe(2);
        expect(defaultMergeTarget([])).toBeUndefined();
    });
});
