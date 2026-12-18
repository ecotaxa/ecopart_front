import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuthStore } from "@/features/auth";
import { isNotFound } from "@/shared/api/http";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { extractErrorMessage } from "@/shared/utils/errorMessage";
import {
    RANDOM_IMAGE_COUNT,
    exploreQueryKeys,
    fetchExploreEcoTaxa,
    fetchExploreEcoTaxaGraphs,
    fetchExploreGraphs,
    fetchExploreImages,
    fetchExploreMap,
    fetchExploreProjects,
    fetchExploreSelection,
    toExploreRequest,
    type ExploreGraphsRequest,
} from "../api/explore.api";
import {
    SAMPLE_TYPES_OF_MODE,
    type ExploreAggregation,
    type ExploreEcoTaxaGraphs,
    type ExploreEcoTaxaResponse,
    type ExploreEcoTaxaSummary,
    type ExploreFilters,
    type ExploreGraphs,
    type ExploreImage,
    type ExploreMapSample,
    type ExploreProjectOption,
    type ExploreSampleType,
    type ExploreSelection,
    type ExploreSelectionPart,
    type ExploreSelectionResponse,
    type ExploreSizeClasses,
    type ExploreTab,
} from "../types/explore.types";

export interface ExploreDataOptions {
    /** Bin sizes of the graphs. */
    aggregation: ExploreAggregation;
    /** The tab on screen: the graphs are only requested on the graphs tab, the images (once asked for) on the two others. */
    tab: ExploreTab;
    /** Particle histogram of the graphs of each sample type (reduced when absent). */
    sizeClasses?: Record<ExploreSampleType, ExploreSizeClasses>;
    /** EcoTaxa graphs: each category also counts the objects of its children. */
    sumChildTaxa: boolean;
    /** EcoTaxa graphs: the predicted objects count too (validated ones only otherwise). */
    includePredicted: boolean;
}

export interface ExploreData {
    /** Choices of the project filter: every project of the application. */
    projectOptions: ExploreProjectOption[];
    /** Samples on the map: all of them until a selection is applied, then the selection. */
    mapSamples: ExploreMapSample[];
    /** Stats and graphs tabs: every sample of the selection, private ones included. */
    all: ExploreSelection;
    /**
     * Curves of the "Selected data graphs" tab per sample type, over every sample of the
     * selection the user may see (null for a type the page does not search).
     */
    graphs: Record<ExploreSampleType, ExploreGraphs | null>;
    /** The curves of a sample type are being computed (a first load, or new filters or bin). */
    graphsComputing: Record<ExploreSampleType, boolean>;
    /** Concentrations per EcoTaxa category of the depth profiles (null when they are not on screen). */
    ecotaxaGraphs: ExploreEcoTaxaGraphs | null;
    /** The EcoTaxa concentrations are being computed (not counting the calls that complete a partial answer). */
    ecotaxaGraphsComputing: boolean;
    /** Exportable selection tab: only the samples the user may export. */
    exportable: ExploreSelection;
    /**
     * Samples the Classification state filter leaves out until the backend has read their EcoTaxa
     * statistics (0 when complete): the selection is asked again meanwhile.
     */
    classificationPending: number;
    images: ExploreImage[];
    /** The images were asked for the selection on screen: they cost EcoTaxa calls, so none is drawn before. */
    imagesRequested: boolean;
    /** Asks for the images of the selection on screen; a new selection needs asking again. */
    loadImages: () => void;
    refreshImages: () => void;
    /** Images are being drawn (a first load, or the refresh button). */
    imagesLoading: boolean;
    /** A request is in flight. */
    loading: boolean;
    /** The backend serves the explore data (its project list arrived). */
    available: boolean;
    /** The backend has no explore service (404) or cannot be reached: false while the first answer is awaited. */
    unavailable: boolean;
    /** Message of the first failed request. */
    error: string | null;
}

const PROJECTS_STALE_MS = 5 * 60 * 1000;
/** Switching tabs or filters back and forth reuses the answers instead of asking again. */
const SELECTION_STALE_MS = 30_000;
/** The bin sliders report every step: the graphs are requested once the slider rests. */
const AGGREGATION_DEBOUNCE_MS = 400;
/** A partial EcoTaxa part is asked again this often, until the backend has read every sample from EcoTaxa. */
export const ECOTAXA_POLL_MS = 5000;

const EMPTY_SELECTION: ExploreSelection = { summary: null, projects: [] };
const REDUCED_SIZE_CLASSES: Record<ExploreSampleType, ExploreSizeClasses> = { depth: "reduced", time: "reduced" };
const NO_PROJECTS: ExploreProjectOption[] = [];
const NO_SAMPLES: ExploreMapSample[] = [];
const NO_IMAGES: ExploreImage[] = [];
const NO_ECOTAXA: ExploreEcoTaxaSummary = {
    categories: [],
    classification: { fully_validated: 0, fully_predicted: 0, partially_validated: 0, partially_predicted: 0 },
    nb_samples_with_stats: 0,
    partial: false,
    nb_samples_pending: 0,
};

/**
 * The curves of one sample type, on its own axis. Each type has its own query, so
 * moving the bin of one type leaves the curves of the other alone.
 */
function useGraphsQuery(request: ExploreGraphsRequest, viewer: number | null, enabled: boolean) {
    return useQuery({
        queryKey: exploreQueryKeys.graphs(request, viewer),
        queryFn: () => fetchExploreGraphs(request),
        enabled,
        staleTime: SELECTION_STALE_MS,
        placeholderData: keepPreviousData,
    });
}

/** An older backend without the explore routes, or no backend at all. */
const isServiceMissing = (error: unknown) => isNotFound(error) || error instanceof TypeError;

const isPendingGraphs = (graphs: ExploreEcoTaxaGraphs | undefined) => (graphs?.nb_samples_pending ?? 0) > 0;

const classificationPendingOf = (selection: ExploreSelectionResponse | undefined) => selection?.classification_pending ?? 0;

const isPartial = (ecotaxa: ExploreEcoTaxaResponse | undefined) =>
    ecotaxa !== undefined && (ecotaxa.all.partial || ecotaxa.exportable.partial);

function withEcoTaxa(part: ExploreSelectionPart, ecotaxa: ExploreEcoTaxaSummary): ExploreSelection {
    return {
        projects: part.projects,
        summary: part.summary && {
            ...part.summary,
            ecotaxa_categories: ecotaxa.categories,
            classification: ecotaxa.classification,
            ecotaxa_partial: ecotaxa.partial,
            ecotaxa_pending: ecotaxa.nb_samples_pending,
        },
    };
}

/**
 * Data of the Explore page for the applied filters (`null` before the first
 * "Apply filters": the map then shows every sample of the application, and the
 * tabs stay empty). The sample types of the filters are sent as the `mode` of
 * the requests; the graphs are asked per sample type, each on its own axis.
 *
 * The selection shows as soon as `/explore/selection` answers; its EcoTaxa part
 * (`/explore/ecotaxa`, which calls EcoTaxa) is merged in when it arrives. New
 * filters keep the previous answers on screen until theirs arrive.
 *
 * While the backend still reads the EcoTaxa statistics of some samples (a partial
 * answer), the EcoTaxa part is asked again every `ECOTAXA_POLL_MS`, its figures
 * staying on screen, until it is complete. The EcoTaxa concentrations of the depth
 * profiles are asked the same way while the backend reads the objects of some samples.
 *
 * While the Classification state filter leaves out samples whose EcoTaxa statistics are still
 * being read, the selection is asked again every `ECOTAXA_POLL_MS`, and the map, the EcoTaxa part
 * and the graphs follow each answer (not the images, each call draws new ones).
 */
export function useExploreData(
    filters: ExploreFilters | null,
    { aggregation, tab, sizeClasses = REDUCED_SIZE_CLASSES, sumChildTaxa, includePredicted }: ExploreDataOptions,
): ExploreData {
    const viewer = useAuthStore((s) => s.user?.user_id ?? null);
    const bins = useDebounce(aggregation, AGGREGATION_DEBOUNCE_MS);

    const projectsQuery = useQuery({
        queryKey: exploreQueryKeys.projects,
        queryFn: fetchExploreProjects,
        staleTime: PROJECTS_STALE_MS,
    });
    const unavailable = projectsQuery.isError && isServiceMissing(projectsQuery.error);
    const applied = filters !== null && !unavailable;
    const graphsEnabled = applied && tab === "graphs";
    const request = toExploreRequest(filters);
    const depthGraphsEnabled = graphsEnabled && SAMPLE_TYPES_OF_MODE[request.mode].includes("depth");
    const timeGraphsEnabled = graphsEnabled && SAMPLE_TYPES_OF_MODE[request.mode].includes("time");
    const imagesRequest = { ...request, count: RANDOM_IMAGE_COUNT };
    const imagesKey = JSON.stringify(imagesRequest);
    const [imagesAskedFor, setImagesAskedFor] = useState<string | null>(null);
    const imagesRequested = applied && imagesAskedFor === imagesKey;
    const imagesEnabled = imagesRequested && tab !== "graphs";

    const mapQuery = useQuery({
        queryKey: exploreQueryKeys.map(request, viewer),
        queryFn: () => fetchExploreMap(request),
        enabled: !unavailable,
        staleTime: SELECTION_STALE_MS,
        placeholderData: keepPreviousData,
    });
    const selectionQuery = useQuery({
        queryKey: exploreQueryKeys.selection(request, viewer),
        queryFn: () => fetchExploreSelection(request),
        enabled: applied,
        staleTime: SELECTION_STALE_MS,
        placeholderData: keepPreviousData,
        refetchInterval: (query) => (classificationPendingOf(query.state.data) > 0 ? ECOTAXA_POLL_MS : false),
    });
    const classificationPending = applied && !selectionQuery.isPlaceholderData ? classificationPendingOf(selectionQuery.data) : 0;

    // A new answer for a selection that was waiting for EcoTaxa: what is drawn from it is asked
    // again, the last answer included (the one that completes it).
    const queryClient = useQueryClient();
    const selectionKey = JSON.stringify(request);
    const waitingFor = useRef<string | null>(null);
    useEffect(() => {
        if (!applied || selectionQuery.isPlaceholderData || selectionQuery.data === undefined) return;
        if (waitingFor.current === selectionKey) {
            void queryClient.invalidateQueries({
                queryKey: exploreQueryKeys.root,
                predicate: (query) => ["map", "ecotaxa", "graphs", "ecotaxaGraphs"].includes(String(query.queryKey[1])),
            });
        }
        waitingFor.current = classificationPendingOf(selectionQuery.data) > 0 ? selectionKey : null;
    }, [applied, queryClient, selectionKey, selectionQuery.data, selectionQuery.dataUpdatedAt, selectionQuery.isPlaceholderData]);
    const ecotaxaQuery = useQuery({
        queryKey: exploreQueryKeys.ecotaxa(request, viewer),
        queryFn: () => fetchExploreEcoTaxa(request),
        enabled: applied,
        staleTime: SELECTION_STALE_MS,
        placeholderData: keepPreviousData,
        refetchInterval: (query) => (isPartial(query.state.data) ? ECOTAXA_POLL_MS : false),
    });
    const depthGraphsQuery = useGraphsQuery(
        { mode: "depth", filters: request.filters, pressure_bin: bins.pressure_bin, size_classes: sizeClasses.depth }, viewer, depthGraphsEnabled,
    );
    const timeGraphsQuery = useGraphsQuery(
        { mode: "time", filters: request.filters, time_bin: bins.time_bin, size_classes: sizeClasses.time }, viewer, timeGraphsEnabled,
    );
    const ecotaxaGraphsRequest = { mode: "depth" as const, filters: request.filters, include_predicted: includePredicted, sum_child_taxa: sumChildTaxa };
    const ecotaxaGraphsQuery = useQuery({
        queryKey: exploreQueryKeys.ecotaxaGraphs(ecotaxaGraphsRequest, viewer),
        queryFn: () => fetchExploreEcoTaxaGraphs(ecotaxaGraphsRequest),
        enabled: depthGraphsEnabled,
        staleTime: SELECTION_STALE_MS,
        placeholderData: keepPreviousData,
        refetchInterval: (query) => (isPendingGraphs(query.state.data) ? ECOTAXA_POLL_MS : false),
    });
    const imagesQuery = useQuery({
        queryKey: exploreQueryKeys.images(imagesRequest),
        queryFn: () => fetchExploreImages(imagesRequest),
        enabled: imagesEnabled,
        staleTime: SELECTION_STALE_MS,
        placeholderData: keepPreviousData,
    });

    const selection = applied ? selectionQuery.data : undefined;
    // The EcoTaxa part only goes with the selection it was computed for: while the
    // selection of new filters is shown and its EcoTaxa part loads, it stays empty.
    const ecotaxa = applied && ecotaxaQuery.isPlaceholderData === selectionQuery.isPlaceholderData
        ? ecotaxaQuery.data
        : undefined;
    const all = useMemo(
        () => (selection ? withEcoTaxa(selection.all, ecotaxa?.all ?? NO_ECOTAXA) : EMPTY_SELECTION),
        [selection, ecotaxa],
    );
    const exportable = useMemo(
        () => (selection ? withEcoTaxa(selection.exportable, ecotaxa?.exportable ?? NO_ECOTAXA) : EMPTY_SELECTION),
        [selection, ecotaxa],
    );

    const loadImages = () => setImagesAskedFor(imagesKey);
    const { refetch: refetchImages } = imagesQuery;
    const refreshImages = useCallback(() => {
        void refetchImages();
    }, [refetchImages]);

    // Asking again what a selection waiting for EcoTaxa shows is no load: the page says it is completing.
    const polled = (query: { isPlaceholderData: boolean }) => classificationPending > 0 && !query.isPlaceholderData;
    const fetching = (query: { isFetching: boolean; isPlaceholderData: boolean }) => query.isFetching && !polled(query);

    // Asking again for a partial EcoTaxa part is no load: the summary says its figures are completing.
    const ecotaxaLoading = fetching(ecotaxaQuery) && (ecotaxaQuery.isPlaceholderData || !isPartial(ecotaxaQuery.data));

    const ecotaxaGraphsComputing = depthGraphsEnabled && ecotaxaGraphsQuery.isFetching
        && (ecotaxaGraphsQuery.isPlaceholderData || !isPendingGraphs(ecotaxaGraphsQuery.data));

    // Every request fails the same way without the service: the page says so once.
    const failure = unavailable ? null : [
        projectsQuery.error,
        mapQuery.error,
        applied ? selectionQuery.error : null,
        applied ? ecotaxaQuery.error : null,
        depthGraphsEnabled ? depthGraphsQuery.error : null,
        // An older backend without the EcoTaxa concentrations: the card stays empty, no error.
        depthGraphsEnabled && !isNotFound(ecotaxaGraphsQuery.error) ? ecotaxaGraphsQuery.error : null,
        timeGraphsEnabled ? timeGraphsQuery.error : null,
        imagesEnabled ? imagesQuery.error : null,
    ].find((error) => error != null);

    return {
        projectOptions: projectsQuery.data ?? NO_PROJECTS,
        mapSamples: unavailable ? NO_SAMPLES : mapQuery.data ?? NO_SAMPLES,
        all,
        graphs: {
            depth: depthGraphsEnabled ? depthGraphsQuery.data ?? null : null,
            time: timeGraphsEnabled ? timeGraphsQuery.data ?? null : null,
        },
        graphsComputing: {
            depth: depthGraphsEnabled && fetching(depthGraphsQuery),
            time: timeGraphsEnabled && fetching(timeGraphsQuery),
        },
        ecotaxaGraphs: depthGraphsEnabled ? ecotaxaGraphsQuery.data ?? null : null,
        ecotaxaGraphsComputing,
        exportable,
        classificationPending,
        images: imagesEnabled ? imagesQuery.data ?? NO_IMAGES : NO_IMAGES,
        imagesRequested,
        loadImages,
        refreshImages,
        imagesLoading: imagesEnabled && imagesQuery.isFetching,
        loading: ecotaxaLoading || ecotaxaGraphsComputing
            || [projectsQuery, imagesQuery].some((query) => query.isFetching)
            || [mapQuery, selectionQuery, depthGraphsQuery, timeGraphsQuery].some(fetching),
        available: projectsQuery.isSuccess,
        unavailable,
        error: failure ? extractErrorMessage(failure, "The explore data could not be loaded.") : null,
    };
}
