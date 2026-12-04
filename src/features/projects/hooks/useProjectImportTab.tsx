import React from "react";
import { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { AlertColor } from "@mui/material";
import type { GridRowSelectionModel } from "@mui/x-data-grid";

import { ApiError } from "@/shared/api/http";
import { extractErrorMessage } from "@/shared/utils/errorMessage";
import { TASKS_QUERY_KEY } from "./useTasksTable";

import {
    getProjectById,
    getImportableRawSamples,
    getImportableEcoTaxaSamples,
    getImportableCtdSamples,
    type ImportableRawSample,
    type ImportableEcoTaxaSample,
    type ImportableCtdSample,
    importRawSamples,
    importEcoTaxaSamples,
    importProjectCtdSamples,
    previewSamplesQcGraphs,
    type SampleQcGraphs,
    type TaskLaunchResponse,
} from "../api/projects.api";

// The preview endpoint rejects the whole batch when any name is not importable, with a message like
// "Samples not importable: a (reason), b (reason)". Extract those names (restricted to the ones we
// actually requested, so an unexpected message shape can't inject arbitrary entries).
const parseNotImportableSamples = (error: unknown, requested: string[]): string[] => {
    const message = error instanceof Error ? error.message : String(error);
    const match = /not importable:\s*(.+)/i.exec(message);
    if (!match) return [];
    const listed = match[1].split(",").map((s) => s.replace(/\s*\([^)]*\)\s*$/, "").trim()).filter(Boolean);
    return requested.filter((name) => listed.includes(name));
};

// The preview endpoint answers with short server-side strings that mean nothing to an operator —
// "Cannot preview sample QC graphs" in particular is its catch-all for ANY unexpected read failure.
// Turn the ones we know into something actionable; anything else is surfaced as-is.
const describeQcPreviewError = (error: unknown): string => {
    const message = error instanceof Error ? error.message : "";

    // Catch-all 500. In practice it means the raw particle data could not be read from the source
    // folder — the sample folder exists (so it is listed as importable) but its particle archive is
    // missing or unreadable, which is exactly what the graphs are computed from.
    if (/cannot preview sample qc graphs/i.test(message)) {
        return "The graphs could not be computed from the project source folder. The raw particle data is most likely missing or unreadable — check that each sample folder holds its particle archive (UVP6: ecodata/<sample>/<sample>_Particule.zip, UVP5: work/<sample>).";
    }
    if (/folder does not exist at path/i.test(message)) {
        return `The project source folder cannot be reached (${message}).`;
    }
    if (/unknown instrument model/i.test(message)) {
        return "The instrument model of this project is not supported by the QC preview (UVP5 and UVP6 only).";
    }
    if (/user cannot be used|cannot access this project/i.test(message)) {
        return "You are not allowed to preview the QC graphs of this project.";
    }
    if (/cannot find project/i.test(message)) {
        return "The project could not be found on the server.";
    }
    if (/session expired/i.test(message)) {
        return "Your session expired — sign in again to load the graphs.";
    }
    // The preview reads each sample's raw data from the source folder, one after the other (a UVP5
    // sample takes 10-20 s): a large selection can outlast the gateway in front of the API.
    if (isGatewayFailure(error)) {
        return "The server took too long to compute the graphs. Preview fewer samples at a time.";
    }
    return message || "The graphs could not be loaded.";
};

/** Page size of the pre-import QC review when `VITE_QC_PAGE_SIZE` is unset or not a positive integer. */
export const DEFAULT_QC_PAGE_SIZE = 100;

/**
 * Samples shown per page of the pre-import QC review: `VITE_QC_PAGE_SIZE` (.env, read at build time),
 * {@link DEFAULT_QC_PAGE_SIZE} otherwise. The graphs of a long import list can't be computed in one
 * request (11–17 s per UVP5 sample on the server, so a big batch outlives the reverse proxy timeout
 * and the whole review used to fail): they are fetched one sample per request, page by page, while
 * the list of samples to import stays one list shared by every page.
 */
export const getQcPageSize = (): number => {
    const configured = Number(import.meta.env.VITE_QC_PAGE_SIZE);
    return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_QC_PAGE_SIZE;
};

/** QC preview of one sample of the working set. Absent from the map = not requested yet. */
export type QcSampleState =
    | { status: "loading" }
    | { status: "done"; graphs: SampleQcGraphs }
    /** The graphs could not be computed (read failure, timeout…): importable, but only as pending. */
    | { status: "error"; message: string }
    /** The server refused the name as not importable: it must be removed before importing. */
    | { status: "notImportable" };

export const isQcSampleSettled = (state: QcSampleState | undefined): boolean =>
    state !== undefined && state.status !== "loading";

export const chunkQcPages = (names: string[]): string[][] => {
    const pageSize = getQcPageSize();
    const pages: string[][] = [];
    for (let i = 0; i < names.length; i += pageSize) pages.push(names.slice(i, i + pageSize));
    return pages;
};

// The API is reached through a reverse proxy on the servers, which gives up on a request that runs
// longer than its read timeout and answers 504 (nginx) or 502 (Apache) in place of the API.
const isGatewayFailure = (error: unknown): boolean =>
    error instanceof ApiError && (error.status === 502 || error.status === 504);

// The importable lists are computed from the project source folder. The first listing of a large
// project reads every sample archive (minutes for a hundred samples); the server finishes it even
// after the gateway gave up and remembers the counts it read, so a retry soon answers at once.
const describeListingError = (error: unknown): string => {
    if (isGatewayFailure(error)) {
        return `The server took too long to list the samples (HTTP ${(error as ApiError).status}). The first listing of a large project reads every sample archive and goes on in the background: retry in a minute or two.`;
    }
    return extractErrorMessage(error, "The samples could not be listed: the server could not be reached.");
};

type ImportList = "raw" | "ecoTaxa" | "ctd";

export const useProjectImportTab = (projectId: number) => {
    const queryClient = useQueryClient();
    // Every import queues a background task: tell the task grids (any page) to refresh.
    const refreshTaskLists = () => queryClient.invalidateQueries({ queryKey: [...TASKS_QUERY_KEY] });

    // --- 1. LOCAL STATE ---

    const [rootFolderPath, setRootFolderPath] = useState<string>("Loading...");

    // Raw (UVP) Samples State
    const [rawSamples, setRawSamples] = useState<ImportableRawSample[]>([]);
    const [loadingRaw, setLoadingRaw] = useState(false);
    // Why the last listing failed, shown in place of the grid with a RETRY: an empty grid would
    // read as "nothing to import".
    const [rawError, setRawError] = useState<string | null>(null);

    const [selectedRawSamples, setSelectedRawSamples] = useState<GridRowSelectionModel>({
        type: "include",
        ids: new Set(),
    });

    // EcoTaxa Samples State
    const [ecoTaxaSamples, setEcoTaxaSamples] = useState<ImportableEcoTaxaSample[]>([]);
    const [loadingEcoTaxa, setLoadingEcoTaxa] = useState(false);
    const [ecoTaxaError, setEcoTaxaError] = useState<string | null>(null);
    const [selectedEcoTaxaSamples, setSelectedEcoTaxaSamples] = useState<GridRowSelectionModel>({
        type: "include",
        ids: new Set(),
    });

    // CTD Samples State
    const [ctdSamples, setCtdSamples] = useState<ImportableCtdSample[]>([]);
    const [loadingCtd, setLoadingCtd] = useState(false);
    const [ctdError, setCtdError] = useState<string | null>(null);
    const [selectedCtdSamples, setSelectedCtdSamples] = useState<GridRowSelectionModel>({
        type: "include",
        ids: new Set(),
    });

    // Track whether the project has an EcoTaxa project linked
    // `null` until the project has loaded, so the "No EcoTaxa project linked"
    // warning never flashes for a linked project while its data is still coming.
    const [hasEcoTaxaProject, setHasEcoTaxaProject] = useState<boolean | null>(null);

    // Backup Options State 
    const [enableAutoBackup, setEnableAutoBackup] = useState(true);
    const [skipAlreadyImported, setSkipAlreadyImported] = useState(true);

    const [isImporting, setIsImporting] = useState(false);

    // QC Modal State
    const [isQcModalOpen, setIsQcModalOpen] = useState(false);
    const [importAllUvpFlag, setImportAllUvpFlag] = useState(false);
    // Working set for the pre-import QC review: the names that will actually be imported (drives the
    // subtitle count and the import call). One list for every page of the review.
    const [qcSampleNames, setQcSampleNames] = useState<string[]>([]);
    // Preview state of each sample, filled page by page as the operator goes through the review.
    const [qcSamples, setQcSamples] = useState<Record<string, QcSampleState>>({});
    // Page of the review on screen (0-based; clamped below when removals shorten the list).
    const [qcPageIndex, setQcPageIndex] = useState(0);
    // Samples whose graphs (or error) the operator has scrolled past: the import waits for all of them.
    const [qcReviewedNames, setQcReviewedNames] = useState<ReadonlySet<string>>(new Set());

    // Notifications
    const [snackbar, setSnackbar] = useState<{ open: boolean; message: React.ReactNode; severity: AlertColor }>({
        open: false, message: "", severity: "info",
    });

    // --- 2. LIFECYCLE & DATA FETCHING ---

    // The project the tab shows now (null once it is left): an answer for another project, or one
    // arriving after the tab was left, is dropped.
    const shownProjectId = useRef<number | null>(null);

    // The last request of each list. The listing after an import is not awaited, so a second import
    // can start another one of the same list: only the last answer is shown, and only it ends the
    // loading, whatever order the answers arrive in.
    const lastListRequest = useRef<Record<ImportList, number>>({ raw: 0, ecoTaxa: 0, ctd: 0 });

    // Loads one importable list. Each list settles on its own so one failing endpoint doesn't blank
    // the others, and its failure is kept to be explained in place of the grid.
    const loadList = useCallback(async <T,>(
        list: ImportList,
        id: number,
        fetchList: (projectId: number) => Promise<T[]>,
        setItems: (items: T[]) => void,
        setLoading: (loading: boolean) => void,
        setError: (error: string | null) => void,
    ) => {
        const request = ++lastListRequest.current[list];
        const isLastRequest = () => shownProjectId.current === id && lastListRequest.current[list] === request;
        setLoading(true);
        setError(null);
        try {
            const items = await fetchList(id);
            if (!isLastRequest()) return;
            setItems(items || []);
        } catch (error) {
            if (!isLastRequest()) return;
            console.error("Failed to list importable samples", error);
            setItems([]);
            setError(describeListingError(error));
        } finally {
            if (isLastRequest()) setLoading(false);
        }
    }, []);

    const loadRawSamples = useCallback((id: number) =>
        loadList("raw", id, getImportableRawSamples, setRawSamples, setLoadingRaw, setRawError), [loadList]);
    const loadEcoTaxaSamples = useCallback((id: number) =>
        loadList("ecoTaxa", id, getImportableEcoTaxaSamples, setEcoTaxaSamples, setLoadingEcoTaxa, setEcoTaxaError), [loadList]);
    const loadCtdSamples = useCallback((id: number) =>
        loadList("ctd", id, getImportableCtdSamples, setCtdSamples, setLoadingCtd, setCtdError), [loadList]);

    useEffect(() => {
        shownProjectId.current = projectId;

        getProjectById(projectId)
            .then((project) => {
                if (shownProjectId.current !== projectId) return;
                setRootFolderPath(project.root_folder_path || "No path defined");
                // Use ecotaxa_project_id to determine link status, not ecotaxa_project_name
                // (name can be null even if project is linked)
                setHasEcoTaxaProject(project.ecotaxa_project_id != null);
            })
            .catch((error) => {
                if (shownProjectId.current !== projectId) return;
                console.error("Failed to initialize import tab:", error);
                setRootFolderPath("Error loading data");
                setHasEcoTaxaProject(false);
            });
        void loadRawSamples(projectId);
        void loadEcoTaxaSamples(projectId);
        void loadCtdSamples(projectId);

        return () => { shownProjectId.current = null; };
    }, [projectId, loadRawSamples, loadEcoTaxaSamples, loadCtdSamples]);

    // --- QC review pages ---
    const qcPages = chunkQcPages(qcSampleNames);
    const qcPageCount = qcPages.length;
    const qcPage = Math.min(qcPageIndex, Math.max(qcPageCount - 1, 0));
    const qcPageNames = qcPages[qcPage] ?? [];

    // One preview request at a time, one sample per request: a request never gets near the proxy
    // timeout, a broken sample only fails its own card, and the cards fill in as they arrive.
    // `qcInFlight` holds the id of the request in flight for the current review: a response whose id
    // no longer matches (the review was restarted meanwhile) is dropped.
    const qcInFlight = useRef<number | null>(null);
    const qcRequestCounter = useRef(0);

    useEffect(() => {
        if (!isQcModalOpen || qcInFlight.current !== null) return;
        // The page on screen first, then the next one so it is ready when the operator gets there.
        const wanted = [...(qcPages[qcPage] ?? []), ...(qcPages[qcPage + 1] ?? [])];
        const next = wanted.find((name) => !(name in qcSamples));
        if (next === undefined) return;

        const requestId = ++qcRequestCounter.current;
        qcInFlight.current = requestId;
        setQcSamples((prev) => ({ ...prev, [next]: { status: "loading" } }));

        previewSamplesQcGraphs(projectId, [next])
            .then(
                (previews): QcSampleState => {
                    const graphs = (previews || []).find((p) => p.sample_name === next);
                    return graphs
                        ? { status: "done", graphs }
                        : { status: "error", message: "The server returned no graphs for this sample." };
                },
                (error): QcSampleState => {
                    if (parseNotImportableSamples(error, [next]).length > 0) return { status: "notImportable" };
                    console.error(`Failed to load the QC preview of ${next}`, error);
                    return { status: "error", message: describeQcPreviewError(error) };
                },
            )
            .then((state) => {
                if (qcInFlight.current !== requestId) return;
                qcInFlight.current = null;
                setQcSamples((prev) => ({ ...prev, [next]: state }));
            });
    }, [isQcModalOpen, qcPages, qcPage, qcSamples, projectId]);

    // The graphs of a sample weigh one point per image: only the pages around the one on screen keep
    // theirs, so a review of hundreds of samples doesn't pile them all up in memory. A sample dropped
    // here is fetched again if its page is shown again; errors and "not importable" (light, and they
    // decide what can be imported) are kept.
    useEffect(() => {
        const kept = new Set([...(qcPages[qcPage - 1] ?? []), ...(qcPages[qcPage] ?? []), ...(qcPages[qcPage + 1] ?? [])]);
        setQcSamples((prev) => {
            const evicted = Object.keys(prev).filter((name) => prev[name].status === "done" && !kept.has(name));
            if (evicted.length === 0) return prev;
            const next = { ...prev };
            evicted.forEach((name) => { delete next[name]; });
            return next;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on a page move or a removal only, not on every response
    }, [qcPage, qcSampleNames]);

    // --- 3. ACTIONS ---

    const showSnackbar = (message: React.ReactNode, severity: AlertColor = "info") => setSnackbar({ open: true, message, severity });
    const closeSnackbar = () => setSnackbar(prev => ({ ...prev, open: false }));

    const getSelectionCount = (selectionModel: GridRowSelectionModel, totalRows: number): number => {
        return selectionModel.type === "exclude"
            ? Math.max(totalRows - selectionModel.ids.size, 0)
            : selectionModel.ids.size;
    };

    const getSelectedSampleNames = (
        selectionModel: GridRowSelectionModel,
        allSampleNames: string[],
    ): string[] => {
        if (selectionModel.type === "exclude") {
            const excluded = new Set(Array.from(selectionModel.ids).map(String));
            return allSampleNames.filter((name) => !excluded.has(name));
        }

        return Array.from(selectionModel.ids).map(String);
    };

    /**
     * Maps EcoTaxa sample_id (numeric) to sample_name (string).
     * EcoTaxa samples have sample_id as row ID, but the API expects sample_name.
     */
    const getSelectedEcoTaxaSampleNames = (
        selectionModel: GridRowSelectionModel,
    ): string[] => {
        if (selectionModel.type === "exclude") {
            const excluded = new Set(Array.from(selectionModel.ids).map(Number));
            return ecoTaxaSamples
                .filter((sample) => !excluded.has(sample.sample_id))
                .map((sample) => sample.sample_name);
        }

        const selectedIds = new Set(Array.from(selectionModel.ids).map(Number));
        return ecoTaxaSamples
            .filter((sample) => selectedIds.has(sample.sample_id))
            .map((sample) => sample.sample_name);
    };

    const getSelectedCtdSampleNames = (
        selectionModel: GridRowSelectionModel,
    ): string[] => {
        if (selectionModel.type === "exclude") {
            const excluded = new Set(Array.from(selectionModel.ids).map(String));
            return ctdSamples
                .filter((sample) => !excluded.has(sample.sample_name))
                .map((sample) => sample.sample_name);
        }

        return Array.from(selectionModel.ids).map(String);
    };

    const handlePreImportRawSamples = (importAll: boolean = false) => {
        // A sample that failed the level-1 QC can't be selected in the grid, and the
        // backend refuses the whole import when one is sent: IMPORT ALL skips them too.
        const allRawSampleNames = rawSamples.filter((s) => s.qc_lvl1 !== false).map((s) => s.sample_name);
        const names = importAll
            ? allRawSampleNames
            : getSelectedSampleNames(selectedRawSamples, allRawSampleNames);

        if (names.length === 0) return showSnackbar("No samples to import.", "warning");

        // A new review: any response still on its way for the previous one is dropped, and the
        // graphs are fetched page by page from the first one (see the effect above).
        qcInFlight.current = null;
        setImportAllUvpFlag(importAll);
        setQcSampleNames(names);
        setQcSamples({});
        setQcPageIndex(0);
        setQcReviewedNames(new Set());
        setIsQcModalOpen(true);
    };

    const setQcPage = (page: number) => setQcPageIndex(Math.max(0, page));

    // The dialog reports the samples of the page on screen once they have been scrolled through.
    const markQcSamplesReviewed = useCallback((names: string[]) => {
        setQcReviewedNames((prev) => {
            if (names.every((name) => prev.has(name))) return prev;
            const next = new Set(prev);
            names.forEach((name) => next.add(name));
            return next;
        });
    }, []);

    // RETRY on a sample whose graphs could not be computed: forget its state, it is fetched again.
    const retryQcSample = (sampleName: string) => {
        setQcSamples((prev) => {
            if (prev[sampleName]?.status !== "error") return prev;
            const next = { ...prev };
            delete next[sampleName];
            return next;
        });
        // Seen as an error, not as graphs: the new result has to be reviewed again.
        setQcReviewedNames((prev) => {
            if (!prev.has(sampleName)) return prev;
            const next = new Set(prev);
            next.delete(sampleName);
            return next;
        });
    };

    // "REMOVE FROM IMPORT": drop a sample from the working set (import list, graphs and error entries).
    // Emptying the set closes the modal — there is nothing left to import.
    const removeQcSample = (sampleName: string) => {
        const remaining = qcSampleNames.filter((name) => name !== sampleName);
        setQcSampleNames(remaining);
        setQcSamples((prev) => {
            if (!(sampleName in prev) || prev[sampleName].status === "loading") return prev;
            const next = { ...prev };
            delete next[sampleName];
            return next;
        });
        if (remaining.length === 0) {
            setIsQcModalOpen(false);
            showSnackbar("All samples removed — nothing to import.", "info");
        }
    };

    /**
     * Commit the reviewed import. `markValidated` maps to the two footer actions: IMPORT & VALIDATE
     * sends every remaining sample as `validated_samples` (marked VALIDATED at import), while
     * IMPORT & PENDING sends none (they default to PENDING).
     */
    const confirmAndExecuteRawImport = async (markValidated: boolean = false) => {
        setIsQcModalOpen(false);
        setIsImporting(true);

        const samplesToImport = qcSampleNames;

        try {
            const response = await importRawSamples(projectId, {
                samples: samplesToImport,
                validated_samples: markValidated ? samplesToImport : [],
                backup_project: enableAutoBackup,
                backup_project_skip_already_imported: skipAlreadyImported
            });

            // Resolve task_id from different possible response shapes
            const resolvedTaskId: number | undefined =
                response?.task_id ??
                (typeof response?.task_import_samples === 'object'
                    ? (response.task_import_samples as TaskLaunchResponse)?.task_id
                    : undefined);

            if (resolvedTaskId) {
                showSnackbar(
                    <>Import task <Link to={`/projects/${projectId}/tasks/${resolvedTaskId}`} style={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>#{resolvedTaskId}</Link> queued. Check its progress in the <Link to={`/projects/${projectId}/tasks`} style={{ color: "inherit", textDecoration: "underline" }}>TASKS tab</Link>.</>,
                    "success"
                );
            } else if (response?.task_import_samples) {
                const count = typeof response.task_import_samples === 'number' ? response.task_import_samples : '?';
                showSnackbar(
                    <>Import task queued ({count} samples). Check the <Link to={`/projects/${projectId}/tasks`} style={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>TASKS tab</Link>.</>,
                    "success"
                );
            } else {
                showSnackbar(
                    <>Raw samples import completed. Check the <Link to={`/projects/${projectId}/tasks`} style={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>TASKS tab</Link>.</>,
                    "success"
                );
            }

            setSelectedRawSamples({ type: "include", ids: new Set() });

            // Ask tasks list to refresh (some imports create tasks asynchronously)
            void refreshTaskLists();

            // Not awaited: the import is queued whatever the listing does, and a listing that fails
            // (a gateway timeout on a large project) is explained in place of the grid, not as a
            // failed import.
            void loadRawSamples(projectId);
        } catch (error) {
            console.error(error);
            showSnackbar(extractErrorMessage(error, "Failed to import raw samples."), "error");
        } finally {
            setIsImporting(false);
        }
    };

    const handleImportEcoTaxaSamples = async (importAll: boolean = false) => {
        if (!hasEcoTaxaProject) return showSnackbar("No EcoTaxa project linked.", "error");

        const samplesToImport = importAll
            ? ecoTaxaSamples.map((s) => s.sample_name)
            : getSelectedEcoTaxaSampleNames(selectedEcoTaxaSamples);

        if (samplesToImport.length === 0) return showSnackbar("No samples to import.", "warning");

        setIsImporting(true);
        try {
            await importEcoTaxaSamples(projectId, {
                samples: samplesToImport,
                backup_project: enableAutoBackup,
                backup_project_skip_already_imported: skipAlreadyImported
            });

            showSnackbar(
                <>EcoTaxa samples import completed successfully. Check the <Link to={`/projects/${projectId}/tasks`} style={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>TASKS tab</Link>.</>,
                "success"
            );

            setSelectedEcoTaxaSamples({ type: "include", ids: new Set() });

            // Ask tasks list to refresh in case backend created an async task
            void refreshTaskLists();

            void loadEcoTaxaSamples(projectId);
        } catch (error) {
            console.error(error);
            showSnackbar(extractErrorMessage(error, "Failed to import EcoTaxa samples."), "error");
        } finally {
            setIsImporting(false);
        }
    };

    const handleImportCtdSamples = async (importAll: boolean = false) => {
        const samplesToImport = importAll
            ? ctdSamples.map((sample) => sample.sample_name)
            : getSelectedCtdSampleNames(selectedCtdSamples);

        if (samplesToImport.length === 0) return showSnackbar("No CTD samples to import.", "warning");

        setIsImporting(true);
        try {
            const response = await importProjectCtdSamples(projectId, { samples: samplesToImport });

            if (response?.task_id) {
                showSnackbar(
                    <>CTD import task <Link to={`/projects/${projectId}/tasks/${response.task_id}`} style={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>#{response.task_id}</Link> started. Check its progress in the TASKS tab.</>,
                    "success"
                );
            } else {
                showSnackbar(
                    <>CTD samples import completed. Check the <Link to={`/projects/${projectId}/tasks`} style={{ color: "inherit", fontWeight: "bold", textDecoration: "underline" }}>TASKS tab</Link>.</>,
                    "success"
                );
            }

            setSelectedCtdSamples({ type: "include", ids: new Set() });

            void refreshTaskLists();

            void loadCtdSamples(projectId);
        } catch (error) {
            console.error(error);
            showSnackbar(extractErrorMessage(error, "Failed to import CTD samples."), "error");
        } finally {
            setIsImporting(false);
        }
    };

    return {
        rootFolderPath,
        rawSamples, loadingRaw, rawError, selectedRawSamples, setSelectedRawSamples,
        rawSelectionCount: getSelectionCount(selectedRawSamples, rawSamples.length),
        retryRawSamples: () => void loadRawSamples(projectId),

        ecoTaxaSamples, loadingEcoTaxa, ecoTaxaError, selectedEcoTaxaSamples, setSelectedEcoTaxaSamples,
        ecoTaxaSelectionCount: getSelectionCount(selectedEcoTaxaSamples, ecoTaxaSamples.length),
        retryEcoTaxaSamples: () => void loadEcoTaxaSamples(projectId),

        ctdSamples, loadingCtd, ctdError, selectedCtdSamples, setSelectedCtdSamples,
        ctdSelectionCount: getSelectionCount(selectedCtdSamples, ctdSamples.length),
        retryCtdSamples: () => void loadCtdSamples(projectId),

        hasEcoTaxaProject,

        enableAutoBackup, setEnableAutoBackup,
        skipAlreadyImported, setSkipAlreadyImported,
        isImporting,

        isQcModalOpen, setIsQcModalOpen, importAllUvpFlag,
        qcSampleNames, qcSamples, qcPage, qcPageCount, qcPageNames, setQcPage,
        qcReviewedNames, markQcSamplesReviewed, retryQcSample, removeQcSample,

        handlePreImportRawSamples, confirmAndExecuteRawImport, handleImportEcoTaxaSamples, handleImportCtdSamples,
        snackbar, closeSnackbar
    };
};