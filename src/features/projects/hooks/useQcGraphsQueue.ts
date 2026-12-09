import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
    QC_LOOK_AHEAD_LIMIT,
    chunkQcPages,
    nextQcSampleToFetch,
    qcPageOfSample,
    type QcPageSize,
    type QcSampleState,
} from "../utils/qcReview";

export interface QcGraphsQueueOptions {
    /** Graphs are asked for only while the review is shown. */
    active: boolean;
    /** The graphs of one sample, or the state explaining why there are none. */
    fetchGraphs: (sampleName: string) => Promise<QcSampleState>;
    /** Samples computed ahead of the operator and not reviewed yet, beyond which the look-ahead pauses. */
    lookAheadLimit?: number;
}

/**
 * The QC graphs of a list of samples, reviewed page by page: shared by the pre-import review and the
 * QC tab of a project.
 *
 * One request at a time, one sample per request: a request never gets near the proxy timeout, a broken
 * sample only fails its own card, and the cards fill in as they arrive. While `active`, the samples on
 * screen are always asked for; the look-ahead beyond them pauses at `lookAheadLimit` samples not
 * reviewed yet and resumes as the operator reviews them. Every answer is kept for the whole review,
 * whatever the page on screen: the operator may go back several pages, and a UVP5 sample takes 11 to
 * 17 s to compute again.
 */
export const useQcGraphsQueue = ({ active, fetchGraphs, lookAheadLimit = QC_LOOK_AHEAD_LIMIT }: QcGraphsQueueOptions) => {
    // The samples of the review, every page together.
    const [names, setNames] = useState<string[]>([]);
    // State of each sample's graphs; a name absent from the map has not been asked for yet.
    const [samples, setSamples] = useState<Record<string, QcSampleState>>({});
    // Page on screen (0-based; clamped below when the list gets shorter).
    const [pageIndex, setPageIndex] = useState(0);
    const [pageSize, setPageSizeState] = useState<QcPageSize>("all");
    // Samples whose cards are in or near the visible area, in list order, as the list reports them.
    // A long page (or "all") is fetched from what the operator looks at, not from its top.
    const [visibleNames, setVisibleNamesState] = useState<string[]>([]);
    // Samples whose graphs (or error) the operator has scrolled past.
    const [reviewedNames, setReviewedNames] = useState<ReadonlySet<string>>(new Set());

    const pages = useMemo(() => chunkQcPages(names, pageSize), [names, pageSize]);
    const pageCount = pages.length;
    const page = Math.min(pageIndex, Math.max(pageCount - 1, 0));
    const pageNames = useMemo(() => pages[page] ?? [], [pages, page]);

    // Id of the request in flight for the current review: a response whose id no longer matches (the
    // review was restarted meanwhile) is dropped.
    const inFlight = useRef<number | null>(null);
    const requestCounter = useRef(0);
    const fetchRef = useRef(fetchGraphs);
    useLayoutEffect(() => { fetchRef.current = fetchGraphs; });

    useEffect(() => {
        if (!active || inFlight.current !== null) return;
        // The visible names may still describe the previous page right after a page change: only
        // the ones on the page shown count, otherwise the page shown is fetched from its top.
        const pageShown = new Set(pageNames);
        const visibleOnPage = visibleNames.filter((name) => pageShown.has(name));
        const onScreen = visibleOnPage.length > 0 ? visibleOnPage : pageNames;
        const next = nextQcSampleToFetch(names, samples, onScreen, reviewedNames, lookAheadLimit);
        if (next === undefined) return;

        const requestId = ++requestCounter.current;
        inFlight.current = requestId;
        // The request goes out here: its card says so ("Computing" rather than "Waiting for its turn"),
        // and the next run of this effect skips the name.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSamples((prev) => ({ ...prev, [next]: { status: "loading" } }));

        fetchRef.current(next)
            .catch((error: unknown): QcSampleState => ({
                status: "error",
                message: error instanceof Error && error.message ? error.message : "The graphs could not be loaded.",
            }))
            .then((state) => {
                if (inFlight.current !== requestId) return;
                inFlight.current = null;
                setSamples((prev) => ({ ...prev, [next]: state }));
            });
    }, [active, names, samples, pageNames, visibleNames, reviewedNames, lookAheadLimit]);

    /** A new review of `nextNames`: any answer still on its way for the previous one is dropped. */
    const start = useCallback((nextNames: string[], nextPageSize: QcPageSize) => {
        inFlight.current = null;
        setNames(nextNames);
        setSamples({});
        setPageIndex(0);
        setPageSizeState(nextPageSize);
        setVisibleNamesState([]);
        setReviewedNames(new Set());
    }, []);

    /** Another list over the same samples (a new filter): their graphs and reviewed marks are kept. */
    const showNames = useCallback((nextNames: string[]) => {
        setNames(nextNames);
        setPageIndex(0);
        setVisibleNamesState([]);
    }, []);

    const setPage = (next: number) => setPageIndex(Math.max(0, next));

    // A new page size shows the page holding the sample the operator is looking at, so that the
    // change does not throw them elsewhere in the list.
    const setPageSize = (size: QcPageSize) => {
        const pageShown = new Set(pageNames);
        const lookedAt = visibleNames.find((name) => pageShown.has(name)) ?? pageNames[0];
        setPageSizeState(size);
        setPageIndex(qcPageOfSample(lookedAt === undefined ? 0 : names.indexOf(lookedAt), size));
    };

    // Called by the list on every scroll: the same names keep the same array, or each call would
    // re-render the list, which reports them again.
    const setVisibleNames = useCallback((next: string[]) => {
        setVisibleNamesState((prev) =>
            prev.length === next.length && prev.every((name, i) => name === next[i]) ? prev : next);
    }, []);

    // The list reports the samples of the page on screen once they have been scrolled through.
    const markReviewed = useCallback((reviewed: string[]) => {
        setReviewedNames((prev) => {
            if (reviewed.every((name) => prev.has(name))) return prev;
            const next = new Set(prev);
            reviewed.forEach((name) => next.add(name));
            return next;
        });
    }, []);

    // RETRY on a sample whose graphs could not be computed: forget its state, it is fetched again.
    const retry = (sampleName: string) => {
        setSamples((prev) => {
            if (prev[sampleName]?.status !== "error") return prev;
            const next = { ...prev };
            delete next[sampleName];
            return next;
        });
        // Seen as an error, not as graphs: the new result has to be reviewed again.
        setReviewedNames((prev) => {
            if (!prev.has(sampleName)) return prev;
            const next = new Set(prev);
            next.delete(sampleName);
            return next;
        });
    };

    /** Drops a sample from the review (its graphs too) and returns the samples left. */
    const remove = (sampleName: string): string[] => {
        const remaining = names.filter((name) => name !== sampleName);
        setNames(remaining);
        setSamples((prev) => {
            if (!(sampleName in prev) || prev[sampleName].status === "loading") return prev;
            const next = { ...prev };
            delete next[sampleName];
            return next;
        });
        return remaining;
    };

    return {
        names, samples, page, pageCount, pageNames, pageSize, reviewedNames,
        start, showNames, setPage, setPageSize, setVisibleNames, markReviewed, retry, remove,
    };
};

export type QcGraphsQueue = ReturnType<typeof useQcGraphsQueue>;
