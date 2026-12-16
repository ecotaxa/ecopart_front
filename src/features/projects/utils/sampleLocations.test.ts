import { describe, expect, it } from 'vitest';

import { theme } from '@/theme';
import { buildSampleMapLocations } from './sampleLocations';

describe('buildSampleMapLocations', () => {
    it('marks the metadata position with a teal pin and the CTD one with a dark cross, as on the project map', () => {
        const [metadata, ctd] = buildSampleMapLocations({ latitude: 43.7, longitude: 7.3, ctd_latitude: 43.8, ctd_longitude: 7.4 });

        expect(metadata).toMatchObject({ id: 'metadata', latitude: 43.7, longitude: 7.3, color: theme.palette.primary.main });
        expect(metadata.shape).toBeUndefined(); // the LocationMap default: a pin
        expect(ctd).toMatchObject({ id: 'ctd', latitude: 43.8, longitude: 7.4, color: theme.palette.text.primary, shape: 'cross' });
    });

    it('leaves out a position without coordinates', () => {
        expect(buildSampleMapLocations({ latitude: 43.7, longitude: 7.3, ctd_latitude: null, ctd_longitude: null }).map((l) => l.id))
            .toEqual(['metadata']);
        expect(buildSampleMapLocations({ latitude: null, longitude: null, ctd_latitude: 43.8, ctd_longitude: 7.4 }).map((l) => l.id))
            .toEqual(['ctd']);
    });
});
