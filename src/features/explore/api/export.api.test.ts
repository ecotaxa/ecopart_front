import { describe, it, expect } from 'vitest';
import { http, HttpResponse } from 'msw';

import { server } from '@/test/msw/server';
import { ApiError } from '@/shared/api/http';
import { startArchiveExport, startBinnedExport, type ArchiveExportRequest, type BinnedExportRequest } from './export.api';

const task = {
    task_id: 77,
    task_type_id: 4,
    task_type: 'EXPORT',
    task_status_id: 1,
    task_status: 'PENDING',
    task_owner_id: 1,
    task_owner: 'John Doe',
    task_creation_utc_date_time: '2026-12-14T09:31:00.000Z',
};

/** Answers the task on `path` and records the bodies received. */
const capture = (path: string): unknown[] => {
    const bodies: unknown[] = [];
    server.use(http.post(`*${path}`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(task);
    }));
    return bodies;
};

describe('export API', () => {
    it('POSTs the samples and the options of a binned export, and returns its task', async () => {
        const bodies = capture('/exports/binned');
        const request: BinnedExportRequest = {
            sample_ids: [101, 102], bin_mode: 'auto', bin_size_m: 5, bin_size_h: 1, size_classes: 'detailed', format: 'tsv',
        };

        await expect(startBinnedExport(request)).resolves.toEqual(task);
        expect(bodies).toEqual([request]);
    });

    it('POSTs the samples and the components of an archive recovery, and returns its task', async () => {
        const bodies = capture('/exports/archive');
        const request: ArchiveExportRequest = {
            sample_ids: [101], export_types: ['metadata', 'lpm'], ecotaxa_exclude_not_living: false, format: 'tsv',
        };

        await expect(startArchiveExport(request)).resolves.toEqual(task);
        expect(bodies).toEqual([request]);
    });

    it('surfaces the backend message of a refused export', async () => {
        server.use(http.post('*/exports/archive', () => HttpResponse.json({ errors: ['Not allowed on project 2'] }, { status: 403 })));

        const error = await startArchiveExport({
            sample_ids: [201], export_types: ['metadata'], ecotaxa_exclude_not_living: false, format: 'tsv',
        }).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({ status: 403, message: 'Not allowed on project 2' });
    });
});
