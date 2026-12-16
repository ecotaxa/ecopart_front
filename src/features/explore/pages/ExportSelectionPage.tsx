import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, LinearProgress, RadioGroup, Snackbar, Stack, Typography } from "@mui/material";
import Grid from "@mui/material/Grid";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";

import { useAuthStore } from "@/features/auth";
import { TASKS_QUERY_KEY } from "@/features/projects/hooks/useTasksTable";
import { ApiError, isGatewayFailure } from "@/shared/api/http";
import SectionCard from "@/shared/components/SectionCard";
import { APP_BAR_HEIGHT, pageBackButtonSx, pageHeaderSx } from "@/shared/layout/pageLayout";
import AppPageContainer from "@/shared/layout/AppPageContainer";
import { extractErrorMessage } from "@/shared/utils/errorMessage";
import {
    exploreQueryKeys,
    fetchExploreExportSelection,
    fetchExploreProjects,
    fetchExploreSelection,
    toExploreRequest,
} from "../api/explore.api";
import { startArchiveExport, startBinnedExport } from "../api/export.api";
import ArchiveExportOptions from "../components/ArchiveExportOptions";
import BinnedExportOptions from "../components/BinnedExportOptions";
import { ProductChoice, StepTitle } from "../components/ExportOptionBlocks";
import ExportSelectionRecap from "../components/ExportSelectionRecap";
import ExportSummaryCard from "../components/ExportSummaryCard";
import ExportTaskCard from "../components/ExportTaskCard";
import { modeOf } from "../utils/exploreFilters";
import {
    PRODUCT_LABELS,
    defaultArchiveOptions,
    defaultBinnedOptions,
    describeArchiveExport,
    describeBinnedExport,
    readExploreSelection,
    readExportPageOrigin,
    readStartedExport,
    samplesWord,
    saveStartedExport,
    toArchiveRequest,
    toBinnedRequest,
    type ArchiveOptions,
    type BinnedOptions,
    type ExportProduct,
    type SavedExploreSelection,
    type StartedExport,
} from "../utils/exportSelection";

/** The exportable tab of Explore, which gets its criteria back. */
const EXPLORE_PATH = "/explore/exportable";

// As on the Explore page, whose cached answers are reused.
const SELECTION_STALE_MS = 30_000;
const PROJECTS_STALE_MS = 5 * 60_000;

// The links inside the messages of the page (the "task started" notification, the launch error).
const MESSAGE_LINK_STYLE = { color: "inherit", textDecoration: "underline" };

/**
 * ExportSelectionPage — export the selection made in Explore data (route
 * `/explore/export`, logged-in users).
 *
 * The "Export selection" button of Explore hands its applied criteria over
 * (`saveExploreSelection`), and so does the EXPORT button of a project page, with
 * the project as only criterion; the page asks the backend which of the matching
 * samples each export accepts, lets the user pick a product and its options, and
 * starts the export task, followed here until its archive can be downloaded.
 * Opened without a selection (a bookmark, another browser tab), it sends back to
 * Explore.
 */
export default function ExportSelectionPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const [saved] = useState(readExploreSelection);
    // Opened from a project page: the back button returns there, "Modify selection" still opens Explore.
    const origin = readExportPageOrigin(location.state);
    const backToExplore = () => navigate(EXPLORE_PATH, { state: { restoreSelection: true } });
    const back = origin ? () => navigate(origin.path) : backToExplore;

    return (
        <AppPageContainer>
            <Button startIcon={<ArrowBackIcon />} onClick={back} sx={{ ...pageBackButtonSx, fontWeight: "bold" }}>
                {origin ? origin.label : "Back to Explore data · Exportable selection"}
            </Button>
            <Stack sx={pageHeaderSx}>
                <Typography variant="h4" component="h1">Export selection</Typography>
            </Stack>

            {saved ? (
                <ExportSelection saved={saved} onModify={backToExplore} />
            ) : (
                <Alert
                    severity="info"
                    variant="outlined"
                    action={<Button color="inherit" size="small" onClick={() => navigate(EXPLORE_PATH)}>Go to Explore data</Button>}
                >
                    There is no selection to export. Choose your samples in Explore data, then click <strong>Export selection</strong>.
                </Alert>
            )}
        </AppPageContainer>
    );
}

function ExportSelection({ saved, onModify }: { saved: SavedExploreSelection; onModify: () => void }) {
    const queryClient = useQueryClient();
    const user = useAuthStore((s) => s.user);
    const viewer = user?.user_id ?? null;
    const request = useMemo(() => toExploreRequest(saved.filters), [saved.filters]);

    const exportQuery = useQuery({
        queryKey: exploreQueryKeys.exportSelection(request, viewer),
        queryFn: () => fetchExploreExportSelection(request),
        staleTime: SELECTION_STALE_MS,
    });
    // The figures of the exportable selection, as on the tab the user comes from.
    const selectionQuery = useQuery({
        queryKey: exploreQueryKeys.selection(request, viewer),
        queryFn: () => fetchExploreSelection(request),
        staleTime: SELECTION_STALE_MS,
    });
    const projectsQuery = useQuery({
        queryKey: exploreQueryKeys.projects,
        queryFn: fetchExploreProjects,
        staleTime: PROJECTS_STALE_MS,
    });

    const [product, setProduct] = useState<ExportProduct>("binned");
    const [binnedOptions, setBinnedOptions] = useState<BinnedOptions>(() => defaultBinnedOptions(saved.aggregation));
    const [archiveOptions, setArchiveOptions] = useState<ArchiveOptions>(() => defaultArchiveOptions(saved.filters));
    const [started, setStarted] = useState<StartedExport | null>(readStartedExport);
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<ReactNode>(null);
    // The task whose start is announced: kept once the notification is closed, so that its text stays while it fades out.
    const [snackbar, setSnackbar] = useState<{ open: boolean; taskId: number | null }>({ open: false, taskId: null });
    const closeSnackbar = () => setSnackbar((previous) => ({ ...previous, open: false }));

    const selection = exportQuery.data;
    const nbBinned = selection?.binned.sample_ids.length ?? 0;
    const nbArchive = selection?.archive.sample_ids.length ?? 0;
    // The archive recovery is only for the projects the user belongs to: without any, the binned export stays.
    const activeProduct: ExportProduct = product === "archive" && nbArchive === 0 ? "binned" : product;
    const subset = selection?.[activeProduct];

    const archiveLimit = nbArchive === 0
        ? " Only for the projects you are a member or manager of: no sample of your selection."
        : nbArchive < nbBinned
            ? ` Limited to the projects you are a member or manager of: ${samplesWord(nbArchive)} of ${nbBinned}.`
            : "";

    const start = async () => {
        if (!subset || subset.sample_ids.length === 0) return;
        setStarting(true);
        setStartError(null);
        try {
            const task = activeProduct === "binned"
                ? await startBinnedExport(toBinnedRequest(subset, binnedOptions))
                : await startArchiveExport(toArchiveRequest(subset, archiveOptions));
            const next: StartedExport = {
                task_id: task.task_id,
                description: activeProduct === "binned"
                    ? describeBinnedExport(subset, binnedOptions)
                    : describeArchiveExport(subset, archiveOptions),
            };
            setStarted(next);
            saveStartedExport(next);
            setSnackbar({ open: true, taskId: task.task_id });
            void queryClient.invalidateQueries({ queryKey: [...TASKS_QUERY_KEY] });
        } catch (error) {
            // No answer of the API itself: the reverse proxy gave up first, or the connection was lost.
            // The task may exist all the same, and a second click would start the export twice.
            if (isGatewayFailure(error) || error instanceof TypeError) {
                setStartError(
                    <>
                        {error instanceof ApiError
                            ? `The server took too long to answer (HTTP ${error.status}).`
                            : "The server could not be reached, or its answer was lost."}
                        {" "}The export may have started anyway: check the <Link to="/tasks" style={MESSAGE_LINK_STYLE}>Tasks page</Link> before starting it again.
                    </>,
                );
                void queryClient.invalidateQueries({ queryKey: [...TASKS_QUERY_KEY] });
            } else {
                setStartError(extractErrorMessage(error, "The export could not be started. Try again, or reduce the selection."));
            }
        } finally {
            setStarting(false);
        }
    };

    return (
        <>
            <Grid container spacing={4}>
                <Grid size={{ xs: 12, md: 8 }}>
                    <Stack spacing={3}>
                        <ExportSelectionRecap
                            saved={saved}
                            projects={projectsQuery.data ?? []}
                            selection={selection}
                            summary={selectionQuery.data?.exportable.summary ?? null}
                            mode={modeOf(saved.filters.sample_types)}
                            requester={user ? { first_name: user.first_name, last_name: user.last_name } : null}
                            onModify={onModify}
                        />

                        {exportQuery.isPending && <LinearProgress aria-label="Loading the exportable samples" />}
                        {exportQuery.isError && (
                            <Alert severity="error" variant="outlined">
                                {extractErrorMessage(exportQuery.error, "The exportable samples could not be read. Reload the page to try again.")}
                            </Alert>
                        )}
                        {selection && nbBinned === 0 && (
                            <Alert severity="warning" variant="outlined">
                                No sample of this selection can be exported. Modify the selection, or request access to its projects.
                            </Alert>
                        )}

                        {selection && subset && nbBinned > 0 && (
                            <>
                                <SectionCard>
                                    <StepTitle step={1} title="Export product">
                                        One archive per export, built by a task. The sample and project metadata tables are always included.
                                    </StepTitle>
                                    <RadioGroup
                                        aria-label="Export product"
                                        value={activeProduct}
                                        onChange={(_event, value) => setProduct(value as ExportProduct)}
                                        sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 2 }}
                                    >
                                        <ProductChoice
                                            value="binned"
                                            selected={activeProduct === "binned"}
                                            label={PRODUCT_LABELS.binned}
                                            tag="Classic"
                                            description="Particle size spectra per depth or time bin: concentration, biovolume and mean grey per size class, with the imaged volume of each bin."
                                            note="Computed by EcoPart: depth offset and descent filter applied."
                                        />
                                        <ProductChoice
                                            value="archive"
                                            selected={activeProduct === "archive"}
                                            disabled={nbArchive === 0}
                                            label={PRODUCT_LABELS.archive}
                                            description="The files of each sample exactly as they were imported: particle data, vignettes, instrument configuration, CTD, plus the EcoTaxa classification."
                                            note={`Raw pressures, no descent filter. For re-processing with your own tools.${archiveLimit}`}
                                        />
                                    </RadioGroup>
                                    <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                                        To archive a whole project source folder (raw, meta and config), use the BACKUP tab of the project.
                                    </Typography>
                                </SectionCard>

                                <SectionCard>
                                    <StepTitle step={2} title="Options" detail={PRODUCT_LABELS[activeProduct]} />
                                    {activeProduct === "binned" ? (
                                        <BinnedExportOptions
                                            options={binnedOptions}
                                            onChange={(patch) => setBinnedOptions((previous) => ({ ...previous, ...patch }))}
                                            subset={subset}
                                        />
                                    ) : (
                                        <ArchiveExportOptions
                                            options={archiveOptions}
                                            onChange={(patch) => setArchiveOptions((previous) => ({ ...previous, ...patch }))}
                                            subset={subset}
                                        />
                                    )}
                                </SectionCard>

                                <SectionCard>
                                    <Box sx={{ mb: -2.5 }}>
                                        <StepTitle step={3} title="Delivery">
                                            The export runs as a task. The archive stays attached to the task: download it from here
                                            or from the Tasks page once it is done.
                                        </StepTitle>
                                    </Box>
                                </SectionCard>
                            </>
                        )}
                    </Stack>
                </Grid>

                <Grid size={{ xs: 12, md: 4 }}>
                    <Stack spacing={3} sx={{ position: { md: "sticky" }, top: { md: APP_BAR_HEIGHT + 24 } }}>
                        {started && <ExportTaskCard key={started.task_id} taskId={started.task_id} description={started.description} />}
                        {startError && (
                            <Alert severity="error" variant="outlined" onClose={() => setStartError(null)}>{startError}</Alert>
                        )}
                        {subset && nbBinned > 0 && (
                            <ExportSummaryCard
                                product={activeProduct}
                                subset={subset}
                                binnedOptions={binnedOptions}
                                archiveOptions={archiveOptions}
                                starting={starting}
                                onStart={start}
                            />
                        )}
                    </Stack>
                </Grid>
            </Grid>

            <Snackbar open={snackbar.open} autoHideDuration={6000} onClose={closeSnackbar} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
                <Alert onClose={closeSnackbar} severity="success" variant="filled" sx={{ width: "100%" }}>
                    Export task <Link to={`/tasks/${snackbar.taskId}`} style={{ ...MESSAGE_LINK_STYLE, fontWeight: "bold" }}>#{snackbar.taskId}</Link> started successfully!
                    You can check its progress here or on the <Link to="/tasks" style={MESSAGE_LINK_STYLE}>Tasks page</Link>.
                </Alert>
            </Snackbar>
        </>
    );
}
