import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "@/shared/api/http";
import { getSampleQcGraphs, setSampleVisualQc, type SampleData, type SampleQcGraphs } from "../api/projects.api";

/**
 * Samples per page of the batch QC validation. The graphs of a page are computed when it is shown
 * (one sample per request, 10-20 s each for a UVP5 sample on the server), so a long selection is
 * reviewed page by page instead of waiting for every sample at once.
 */
export const QC_VALIDATION_PAGE_SIZE = 100;

/** A sample of the batch: its id (for the API) and its name (shown). */
export interface QcBatchSample {
    sample_id: number;
    sample_name: string;
}

/** QC graphs of one sample of the batch. Absent from the map = not requested yet. */
export type QcBatchSampleState =
    | { status: "loading" }
    | { status: "done"; graphs: SampleQcGraphs }
    /** The graphs could not be computed: the sample can't be validated from this screen. */
    | { status: "error"; message: string };

export const isQcBatchSampleSettled = (state: QcBatchSampleState | undefined): boolean =>
    state !== undefined && state.status !== "loading";

/** The samples a batch validation is offered for: every one not validated yet. */
export const isQcPending = (sample: Pick<SampleData, "visual_qc_status_label">): boolean =>
    sample.visual_qc_status_label !== "VALIDATED";

function chunk<T>(items: T[], size: number): T[][] {
    const pages: T[][] = [];
    for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
    return pages;
}

// The API sits behind a reverse proxy that answers 502/504 in its place when a request runs too long.
const describeGraphsError = (error: unknown): string => {
    if (error instanceof ApiError && (error.status === 502 || error.status === 504)) {
        return "The server took too long to compute the graphs. Retry in a moment.";
    }
    const message = error instanceof Error ? error.message : "";
    if (/cannot get sample qc graphs/i.test(message)) {
        return "The graphs could not be computed from the project source folder: the raw particle data of this sample is most likely missing or unreadable.";
    }
    if (/unknown instrument model/i.test(message)) {
        return "The instrument model of this project is not supported by the QC graphs (UVP5 and UVP6 only).";
    }
    return message || "The graphs could not be loaded.";
};

/** Outcome of VALIDATE: the samples marked VALIDATED and the ones the server refused. */
export interface QcBatchValidationResult {
    validated: QcBatchSample[];
    failed: { sample: QcBatchSample; message: string }[];
}

/**
 * Visual QC of imported samples "à la chaîne": the QC graphs of a selection of samples, reviewed
 * page by page like the pre-import review, then every remaining sample marked VALIDATED at once.
 *
 * The graphs come from `GET /samples/:id/qc-graphs`, one sample per request and one request at a
 * time (the page on screen first, then the next one so it is ready). The validation is one
 * `PATCH /samples/:id/visual-qc` per sample, one after the other; a refused sample does not stop
 * the others.
 */
export const useQcBatchValidation = (projectId: number) => {
    const [isOpen, setIsOpen] = useState(false);
    const [samples, setSamples] = useState<QcBatchSample[]>([]);
    /** Keyed by sample name (unique in a project). */
    const [graphs, setGraphs] = useState<Record<string, QcBatchSampleState>>({});
    const [pageIndex, setPageIndex] = useState(0);
    const [reviewedNames, setReviewedNames] = useState<ReadonlySet<string>>(new Set());
    const [isValidating, setIsValidating] = useState(false);
    const [validatedCount, setValidatedCount] = useState(0);

    const pages = chunk(samples, QC_VALIDATION_PAGE_SIZE);
    const pageCount = pages.length;
    const page = Math.min(pageIndex, Math.max(pageCount - 1, 0));
    const pageSamples = pages[page] ?? [];

    // Id of the graphs request in flight for the current review; a response whose id no longer
    // matches (the review was closed or restarted meanwhile) is dropped.
    const inFlight = useRef<number | null>(null);
    const requestCounter = useRef(0);

    useEffect(() => {
        if (!isOpen || inFlight.current !== null) return;
        const wanted = [...(pages[page] ?? []), ...(pages[page + 1] ?? [])];
        const next = wanted.find((sample) => !(sample.sample_name in graphs));
        if (next === undefined) return;

        const requestId = ++requestCounter.current;
        inFlight.current = requestId;
        setGraphs((prev) => ({ ...prev, [next.sample_name]: { status: "loading" } }));

        getSampleQcGraphs(projectId, next.sample_id)
            .then(
                (result): QcBatchSampleState => ({ status: "done", graphs: result }),
                (error): QcBatchSampleState => {
                    console.error(`Failed to load the QC graphs of ${next.sample_name}`, error);
                    return { status: "error", message: describeGraphsError(error) };
                },
            )
            .then((state) => {
                if (inFlight.current !== requestId) return;
                inFlight.current = null;
                setGraphs((prev) => ({ ...prev, [next.sample_name]: state }));
            });
    }, [isOpen, pages, page, graphs, projectId]);

    // Only the pages around the one on screen keep their graphs (one point per image each), so a
    // review of hundreds of samples doesn't pile them all up in memory; errors are kept.
    useEffect(() => {
        const kept = new Set([...(pages[page - 1] ?? []), ...(pages[page] ?? []), ...(pages[page + 1] ?? [])].map((s) => s.sample_name));
        setGraphs((prev) => {
            const evicted = Object.keys(prev).filter((name) => prev[name].status === "done" && !kept.has(name));
            if (evicted.length === 0) return prev;
            const next = { ...prev };
            evicted.forEach((name) => { delete next[name]; });
            return next;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on a page move or a removal only, not on every response
    }, [page, samples]);

    /** Start a new review of `toReview` (nothing happens for an empty list). */
    const open = (toReview: QcBatchSample[]) => {
        if (toReview.length === 0) return;
        inFlight.current = null;
        setSamples(toReview);
        setGraphs({});
        setPageIndex(0);
        setReviewedNames(new Set());
        setValidatedCount(0);
        setIsOpen(true);
    };

    const close = () => {
        if (isValidating) return;
        inFlight.current = null;
        setIsOpen(false);
        setSamples([]);
        setGraphs({});
    };

    const setPage = (next: number) => setPageIndex(Math.max(0, next));

    const markReviewed = useCallback((names: string[]) => {
        setReviewedNames((prev) => {
            if (names.every((name) => prev.has(name))) return prev;
            const next = new Set(prev);
            names.forEach((name) => next.add(name));
            return next;
        });
    }, []);

    /** RETRY on a sample whose graphs could not be computed: it is fetched (and reviewed) again. */
    const retrySample = (sampleName: string) => {
        setGraphs((prev) => {
            if (prev[sampleName]?.status !== "error") return prev;
            const next = { ...prev };
            delete next[sampleName];
            return next;
        });
        setReviewedNames((prev) => {
            if (!prev.has(sampleName)) return prev;
            const next = new Set(prev);
            next.delete(sampleName);
            return next;
        });
    };

    /** REMOVE FROM VALIDATION: the sample stays as it is. Emptying the list closes the review. */
    const removeSample = (sampleName: string) => {
        const remaining = samples.filter((sample) => sample.sample_name !== sampleName);
        setSamples(remaining);
        setGraphs((prev) => {
            if (!(sampleName in prev) || prev[sampleName].status === "loading") return prev;
            const next = { ...prev };
            delete next[sampleName];
            return next;
        });
        if (remaining.length === 0) close();
    };

    /** VALIDATE: every remaining sample marked VALIDATED, one request each. Closes the review. */
    const validateAll = async (): Promise<QcBatchValidationResult> => {
        const toValidate = samples;
        const result: QcBatchValidationResult = { validated: [], failed: [] };
        setIsValidating(true);
        setValidatedCount(0);
        try {
            for (const sample of toValidate) {
                try {
                    await setSampleVisualQc(projectId, sample.sample_id, "VALIDATED");
                    result.validated.push(sample);
                } catch (error) {
                    console.error(`Failed to validate the QC of ${sample.sample_name}`, error);
                    result.failed.push({ sample, message: error instanceof Error ? error.message : "unknown error" });
                }
                setValidatedCount((count) => count + 1);
            }
        } finally {
            setIsValidating(false);
            inFlight.current = null;
            setIsOpen(false);
            setSamples([]);
            setGraphs({});
        }
        return result;
    };

    return {
        isOpen,
        samples,
        graphs,
        page,
        pageCount,
        pageSamples,
        setPage,
        reviewedNames,
        markReviewed,
        retrySample,
        removeSample,
        isValidating,
        validatedCount,
        open,
        close,
        validateAll,
    };
};

export type QcBatchValidation = ReturnType<typeof useQcBatchValidation>;
