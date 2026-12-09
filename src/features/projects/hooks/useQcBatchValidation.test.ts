import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/projects.api', () => ({
    getSampleQcGraphs: vi.fn(),
    setSampleVisualQc: vi.fn(),
}));

import { getSampleQcGraphs, setSampleVisualQc, type SampleData, type SampleQcGraphs } from '../api/projects.api';
import { QC_VALIDATION_PAGE_SIZE, isQcPending, useQcBatchValidation, type QcBatchSample } from './useQcBatchValidation';

const graphsOf = (sample_name: string): SampleQcGraphs => ({ sample_name } as SampleQcGraphs);
const sample = (id: number): QcBatchSample => ({ sample_id: id, sample_name: `S-${id}` });

describe('hooks/useQcBatchValidation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getSampleQcGraphs).mockImplementation(async (_projectId, sampleId) => graphsOf(`S-${sampleId}`));
        vi.mocked(setSampleVisualQc).mockResolvedValue({} as SampleData);
    });

    // TC-P23: one graphs request at a time, the page on screen first then the next one, never beyond.
    it('TC-P23: loads the graphs one sample at a time, the page on screen then the next one', async () => {
        let inFlight = 0;
        let maxInFlight = 0;
        vi.mocked(getSampleQcGraphs).mockImplementation(async (_projectId, sampleId) => {
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            await Promise.resolve();
            inFlight -= 1;
            return graphsOf(`S-${sampleId}`);
        });
        const samples = Array.from({ length: QC_VALIDATION_PAGE_SIZE * 2 + 3 }, (_, i) => sample(i + 1));
        const { result } = renderHook(() => useQcBatchValidation(77));

        act(() => result.current.open(samples));

        expect(result.current.pageCount).toBe(3);
        expect(result.current.pageSamples).toHaveLength(QC_VALIDATION_PAGE_SIZE);
        await waitFor(() => expect(getSampleQcGraphs).toHaveBeenCalledTimes(QC_VALIDATION_PAGE_SIZE * 2));
        await waitFor(() => expect(result.current.graphs['S-1']).toEqual({ status: 'done', graphs: graphsOf('S-1') }));
        expect(maxInFlight).toBe(1);
        expect(getSampleQcGraphs).toHaveBeenNthCalledWith(1, 77, 1);
        // The third page is only prepared once the operator moves on.
        expect(getSampleQcGraphs).not.toHaveBeenCalledWith(77, QC_VALIDATION_PAGE_SIZE * 2 + 1);

        act(() => result.current.setPage(1));
        await waitFor(() => expect(getSampleQcGraphs).toHaveBeenCalledWith(77, QC_VALIDATION_PAGE_SIZE * 2 + 3));
    });

    // TC-P24: a sample whose graphs failed is shown as an error; RETRY fetches it again and it must be reviewed again.
    it('TC-P24: RETRY fetches the graphs of a failed sample again and un-reviews it', async () => {
        vi.mocked(getSampleQcGraphs).mockRejectedValueOnce(new Error('Cannot get sample QC graphs'));
        const { result } = renderHook(() => useQcBatchValidation(77));

        act(() => result.current.open([sample(1)]));
        await waitFor(() => expect(result.current.graphs['S-1']?.status).toBe('error'));
        act(() => result.current.markReviewed(['S-1']));
        expect(result.current.reviewedNames.has('S-1')).toBe(true);

        act(() => result.current.retrySample('S-1'));
        expect(result.current.reviewedNames.has('S-1')).toBe(false);
        await waitFor(() => expect(result.current.graphs['S-1']?.status).toBe('done'));
        expect(getSampleQcGraphs).toHaveBeenCalledTimes(2);
    });

    // TC-P25: removing a sample takes it out of the validation; removing the last one closes the review.
    it('TC-P25: REMOVE FROM VALIDATION drops the sample, and closes the review once empty', async () => {
        const { result } = renderHook(() => useQcBatchValidation(77));

        act(() => result.current.open([sample(1), sample(2)]));
        await waitFor(() => expect(result.current.graphs['S-2']?.status).toBe('done'));

        act(() => result.current.removeSample('S-1'));
        expect(result.current.samples.map((s) => s.sample_name)).toEqual(['S-2']);
        expect(result.current.isOpen).toBe(true);

        act(() => result.current.removeSample('S-2'));
        expect(result.current.isOpen).toBe(false);
    });

    // TC-P26: VALIDATE marks every sample VALIDATED, one request each; a refused one does not stop the others.
    it('TC-P26: validates every remaining sample, reports the refused ones and closes', async () => {
        vi.mocked(setSampleVisualQc)
            .mockResolvedValueOnce({} as SampleData)
            .mockRejectedValueOnce(new Error('Logged user cannot validate samples in this project'))
            .mockResolvedValueOnce({} as SampleData);
        const { result } = renderHook(() => useQcBatchValidation(77));

        act(() => result.current.open([sample(1), sample(2), sample(3)]));
        let outcome: Awaited<ReturnType<typeof result.current.validateAll>> | undefined;
        await act(async () => { outcome = await result.current.validateAll(); });

        expect(setSampleVisualQc).toHaveBeenCalledTimes(3);
        expect(setSampleVisualQc).toHaveBeenNthCalledWith(1, 77, 1, 'VALIDATED');
        expect(setSampleVisualQc).toHaveBeenNthCalledWith(3, 77, 3, 'VALIDATED');
        expect(outcome?.validated.map((s) => s.sample_id)).toEqual([1, 3]);
        expect(outcome?.failed).toEqual([{ sample: sample(2), message: 'Logged user cannot validate samples in this project' }]);
        expect(result.current.isOpen).toBe(false);
        expect(result.current.isValidating).toBe(false);
    });

    it('TC-P26b: only the samples not validated yet are offered for validation', () => {
        expect(isQcPending({ visual_qc_status_label: 'PENDING' })).toBe(true);
        expect(isQcPending({ visual_qc_status_label: 'REJECTED' })).toBe(true);
        expect(isQcPending({ visual_qc_status_label: 'VALIDATED' })).toBe(false);
    });
});
