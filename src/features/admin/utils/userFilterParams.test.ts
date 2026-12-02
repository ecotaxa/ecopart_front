import { describe, it, expect } from 'vitest';

import { parseOrganisationsParam, parseUserIdsParam } from './userFilterParams';

describe('userFilterParams', () => {
    it('TC-AP15: parses the user ids, dropping the invalid ones and the duplicates', () => {
        expect(parseUserIdsParam('3, 1,x,-2,3')).toEqual([3, 1]);
        expect(parseUserIdsParam(null)).toEqual([]);
    });

    it('TC-AP16: parses the organisation names of a JSON array, names with commas included', () => {
        expect(parseOrganisationsParam('["LOV, SU","IMEV","LOV, SU",""," ",3]')).toEqual(['LOV, SU', 'IMEV']);
        expect(parseOrganisationsParam('LOV')).toEqual([]);
        expect(parseOrganisationsParam('{"a":1}')).toEqual([]);
        expect(parseOrganisationsParam(null)).toEqual([]);
    });
});
