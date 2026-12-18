import { useCallback, useMemo, useState, type ReactElement } from "react";
import { useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from "react-router-dom";
import {
    Alert, Box, Button, Divider, LinearProgress, Stack, Tab, Tabs, Tooltip, Typography,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import InsertChartIcon from "@mui/icons-material/InsertChart";
import ViewModuleIcon from "@mui/icons-material/ViewModule";
import FileDownloadIcon from "@mui/icons-material/FileDownload";

import { useAuthStore } from "@/features/auth";
import SectionCard from "@/shared/components/SectionCard";
import { pageHeaderSx, pageTabsSx } from "@/shared/layout/pageLayout";
import AppPageContainer from "@/shared/layout/AppPageContainer";
import ExploreFiltersPanel from "../components/ExploreFiltersPanel";
import ExploreMap from "../components/ExploreMap";
import SelectionCounters from "../components/SelectionCounters";
import SelectionProjectsTable from "../components/SelectionProjectsTable";
import SelectionSamplesSection from "../components/SelectionSamplesSection";
import SelectionGraphs from "../components/SelectionGraphs";
import EcoTaxaSummary from "../components/EcoTaxaSummary";
import RandomImages from "../components/RandomImages";
import { useExploreData } from "../hooks/useExploreData";
import { samplePopup } from "../utils/samplePopup";
import {
    SAMPLE_TYPES_OF_MODE,
    type ExploreAggregation,
    type ExploreFilters,
    type ExploreMode,
    type ExploreSampleType,
    type ExploreSizeClasses,
    type ExploreTab,
    type GeoBounds,
} from "../types/explore.types";
import {
    DEFAULT_AGGREGATION,
    EMPTY_BOUNDS_DRAFT,
    boundsError,
    createEmptyDraft,
    dateRangeError,
    modeOf,
    parseProjectIds,
    privacyStatusesError,
    sampleTypesError,
    toBounds,
    toBoundsDraft,
    toFilters,
    type ExploreFiltersDraft,
} from "../utils/exploreFilters";
import {
    clearExploreSelection,
    readExploreSelection,
    saveExploreSelection,
    type SavedExploreSelection,
} from "../utils/exportSelection";

const REDUCED_SIZE_CLASSES: Record<ExploreSampleType, ExploreSizeClasses> = { depth: "reduced", time: "reduced" };

const MAP_HEIGHT = 420;
/** A wide screen gets a taller map, so every latitude fits without zooming far out. */
const MAP_MAX_HEIGHT = 640;

/** Title of each block of graphs when the page shows both sample types. */
const GRAPHS_TITLE_OF_TYPE: Record<ExploreSampleType, string> = {
    depth: "Selected data graphs: depth profiles",
    time: "Selected data graphs: time series",
};

const TABS: { slug: ExploreTab; label: string; icon: ReactElement }[] = [
    { slug: "stats", label: "Selected data stats", icon: <InsertChartIcon /> },
    { slug: "graphs", label: "Selected data graphs", icon: <ViewModuleIcon /> },
    { slug: "exportable", label: "Exportable selection", icon: <FileDownloadIcon /> },
];

/**
 * ExplorePage — browse the particle data of every project (route
 * `/explore/:tabName?`).
 *
 * The criteria of the left panel are applied together with "Apply filters", and
 * then drive the map and the three tabs. The sample type criterion searches
 * depth profiles, time series or both; the graphs are drawn per sample type,
 * each on its own axis (two blocks when both are searched). Stats and graphs
 * cover every matching sample, private ones included; the exportable selection
 * only what the user may export. Before any filter is applied the map shows
 * every project.
 *
 * The page is public: an anonymous visitor gets the three tabs with the rights of
 * a user without any privilege (no contact e-mail), the exportable one showing
 * what a login would let them export. Only the export itself needs an account.
 *
 * "Export selection" hands the applied criteria over to the Export selection page
 * (`/explore/export`). Coming back from it, by its buttons or by the browser Back
 * button, applies them again: the page state is not in the URL.
 *
 * The project pages open it on their projects (`?projects=12,15`): that project
 * filter is applied from the start.
 */
export default function ExplorePage() {
    const { tabName } = useParams<{ tabName?: string }>();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const location = useLocation();
    const navigationType = useNavigationType();
    const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

    const tab: ExploreTab = TABS.find((t) => t.slug === tabName)?.slug ?? "stats";

    // The selection handed over to the export page, when the user comes back from it. A link
    // from a project page (`?projects=`) wins, and so does any other way into the page.
    const [restored] = useState<SavedExploreSelection | null>(() => {
        if (searchParams.get("projects")) return null;
        const asked = (location.state as { restoreSelection?: boolean } | null)?.restoreSelection === true;
        return asked || navigationType === "POP" ? readExploreSelection() : null;
    });

    const [draft, setDraft] = useState<ExploreFiltersDraft>(() => (restored
        ? { ...restored.filters, bounds: restored.filters.bounds ? toBoundsDraft(restored.filters.bounds) : EMPTY_BOUNDS_DRAFT }
        : { ...createEmptyDraft(), project_ids: parseProjectIds(searchParams.get("projects")) }));
    const [applied, setApplied] = useState<ExploreFilters | null>(
        () => (restored || draft.project_ids.length > 0 ? toFilters(draft) : null),
    );
    const [aggregation, setAggregation] = useState<ExploreAggregation>(restored?.aggregation ?? DEFAULT_AGGREGATION);
    // Counts the applied selections: the map frames the samples of a new one, and keeps
    // its view when the filters are cleared.
    const [fitRequest, setFitRequest] = useState(restored ? 1 : 0);
    const [drawing, setDrawing] = useState(false);
    const [sumChildTaxa, setSumChildTaxa] = useState(true);
    const [includePredicted, setIncludePredicted] = useState(false);
    const [sizeClasses, setSizeClasses] = useState<Record<ExploreSampleType, ExploreSizeClasses>>(
        restored?.size_classes ?? REDUCED_SIZE_CLASSES,
    );

    const data = useExploreData(applied, { aggregation, tab, sumChildTaxa, includePredicted, sizeClasses });
    // The sample types of the applied selection: both before any filter.
    const sampleType: ExploreMode = applied ? modeOf(applied.sample_types) : "all";

    const draftBoundsError = boundsError(draft.bounds);
    const draftDateError = dateRangeError(draft.date_from, draft.date_to);
    const draftSampleTypesError = sampleTypesError(draft.sample_types);
    const draftStatusError = privacyStatusesError(draft.privacy_statuses, draft.my_projects, isAuthenticated);
    const draftFilters = useMemo(() => (draftBoundsError ? null : toFilters(draft)), [draft, draftBoundsError]);
    // Only the location reaches the map: editing another criterion leaves it as it is.
    const draftBounds = useMemo(() => (draftBoundsError ? null : toBounds(draft.bounds)), [draft.bounds, draftBoundsError]);
    const dirty = applied === null || JSON.stringify(draftFilters) !== JSON.stringify(applied);

    const updateDraft = useCallback(
        (patch: Partial<ExploreFiltersDraft>) => setDraft((prev) => ({ ...prev, ...patch })),
        [],
    );

    const apply = () => {
        if (!draftFilters || draftDateError || draftSampleTypesError || draftStatusError) return;
        setDrawing(false);
        setApplied(draftFilters);
        setFitRequest((count) => count + 1);
        clearExploreSelection();
    };

    const clearAll = () => {
        setDraft(createEmptyDraft());
        setApplied(null);
        setDrawing(false);
        clearExploreSelection();
    };

    const exportSelection = () => {
        if (!applied) return;
        saveExploreSelection({ filters: applied, aggregation, size_classes: sizeClasses, selected_at: new Date().toISOString() });
        navigate("/explore/export");
    };

    const handleBoundsDrawn = useCallback((bounds: GeoBounds) => {
        updateDraft({ bounds: toBoundsDraft(bounds) });
        setDrawing(false);
    }, [updateDraft]);

    const goTo = (nextTab: ExploreTab) => navigate(`/explore/${nextTab}`);

    // The project of each sample and the links to their pages, in the popup of its curve (as on the map).
    const isAdmin = useAuthStore((s) => s.user?.is_admin === true);
    const sampleDetails = useMemo(
        () => new Map(data.mapSamples.map((sample) => [sample.sample_id, samplePopup(sample, isAdmin)])),
        [data.mapSamples, isAdmin],
    );

    const randomImages = (
        <RandomImages
            images={data.images}
            mode={sampleType}
            requested={data.imagesRequested}
            onLoad={data.loadImages}
            onRefresh={data.refreshImages}
            disabled={!data.available || applied === null}
            loading={data.imagesLoading}
        />
    );

    const noSelectionHint = applied === null && (
        <Alert severity="info" variant="outlined" sx={{ mb: 3 }}>
            Set your data selection criteria, then click <strong>Apply filters</strong>.
        </Alert>
    );

    const exportDisabledReason = !isAuthenticated
        ? "Log in to export data"
        : !data.available || !data.exportable.summary?.counts.samples
            ? "No exportable sample in the selection"
            : null;

    return (
        <AppPageContainer>
            <Stack sx={{ ...pageHeaderSx, alignItems: "center" }}>
                <Typography variant="h4" component="h1">Explore data</Typography>
            </Stack>

            <Grid container spacing={4}>
                <Grid size={{ xs: 12, md: 4 }}>
                    <ExploreFiltersPanel
                        draft={draft}
                        onChange={updateDraft}
                        projectOptions={data.projectOptions}
                        drawing={drawing}
                        onToggleDrawing={() => setDrawing((on) => !on)}
                        boundsError={draftBoundsError}
                        dateError={draftDateError}
                        sampleTypesError={draftSampleTypesError}
                        statusError={draftStatusError}
                        dirty={dirty}
                        onApply={apply}
                        onClearAll={clearAll}
                    />
                </Grid>

                <Grid size={{ xs: 12, md: 8 }}>
                    {data.unavailable && (
                        <Alert severity="warning" variant="outlined" sx={{ mb: 2 }}>
                            The explore data service is not available yet: the map and the selection stay empty.
                        </Alert>
                    )}
                    {data.error && (
                        <Alert severity="error" variant="outlined" sx={{ mb: 2 }}>{data.error}</Alert>
                    )}

                    <ExploreMap
                        samples={data.mapSamples}
                        bounds={draftBounds}
                        drawing={drawing}
                        onBoundsDrawn={handleBoundsDrawn}
                        height={MAP_HEIGHT}
                        maxHeight={MAP_MAX_HEIGHT}
                        fitKey={fitRequest}
                    />

                    <Box sx={{ ...pageTabsSx, mt: 3, position: "relative" }}>
                        <Tabs
                            value={tab}
                            onChange={(_event, next: ExploreTab) => goTo(next)}
                            variant="scrollable"
                            scrollButtons="auto"
                        >
                            {TABS.map((t) => (
                                <Tab key={t.slug} value={t.slug} icon={t.icon} iconPosition="start" label={t.label} />
                            ))}
                        </Tabs>
                        {data.loading && (
                            <LinearProgress
                                aria-label="Loading the explore data"
                                sx={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 2 }}
                            />
                        )}
                    </Box>

                    {noSelectionHint}
                    {data.classificationPending > 0 && (
                        <Alert severity="info" variant="outlined" role="status" sx={{ mb: 3 }}>
                            {data.classificationPending} sample{data.classificationPending === 1 ? " is" : "s are"} not in
                            the selection yet: the Classification state filter waits for their EcoTaxa statistics, being
                            read now. The selection completes by itself in a few minutes.
                        </Alert>
                    )}

                    {tab === "stats" && (
                        <SectionCard>
                            <Stack spacing={5}>
                                <SelectionCounters counts={data.all.summary?.counts ?? null} />
                                <SelectionProjectsTable
                                    title="Selected projects"
                                    subtitle="Projects for which at least one sample is matching the selected filters, private ones included"
                                    rows={data.all.projects}
                                    mode={sampleType}
                                />
                                <SelectionSamplesSection title="Selected samples" summary={data.all.summary} />
                                <Divider />
                                <EcoTaxaSummary summary={data.all.summary} />
                                <Divider />
                                {randomImages}
                            </Stack>
                        </SectionCard>
                    )}

                    {tab === "graphs" && (
                        <Stack spacing={4}>
                            {SAMPLE_TYPES_OF_MODE[sampleType].map((type) => {
                                const graphs = data.graphs[type];
                                return (
                                    <Box key={type}>
                                        {graphs && graphs.warnings.length > 0 && (
                                            <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>
                                                {graphs.warnings.map((warning) => <div key={warning}>{warning}</div>)}
                                            </Alert>
                                        )}
                                        <SectionCard>
                                            <SelectionGraphs
                                                mode={type}
                                                title={sampleType === "all" ? GRAPHS_TITLE_OF_TYPE[type] : undefined}
                                                graphs={graphs}
                                                ecotaxa={type === "depth" ? data.ecotaxaGraphs : null}
                                                sumChildTaxa={sumChildTaxa}
                                                onSumChildTaxaChange={setSumChildTaxa}
                                                includePredicted={includePredicted}
                                                onIncludePredictedChange={setIncludePredicted}
                                                bin={type === "depth" ? aggregation.pressure_bin : aggregation.time_bin}
                                                onBinChange={(bin) => setAggregation((prev) => (
                                                    type === "depth" ? { ...prev, pressure_bin: bin } : { ...prev, time_bin: bin }
                                                ))}
                                                sizeClasses={sizeClasses[type]}
                                                onSizeClassesChange={(value) => setSizeClasses((prev) => ({ ...prev, [type]: value }))}
                                                computing={data.graphsComputing[type] || (type === "depth" && data.ecotaxaGraphsComputing)}
                                                sampleDetails={sampleDetails}
                                            />
                                        </SectionCard>
                                    </Box>
                                );
                            })}
                        </Stack>
                    )}

                    {tab === "exportable" && (
                        <SectionCard>
                            <Stack spacing={5}>
                                <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 2 }}>
                                    <Typography variant="h5" component="h2">Exportable selection</Typography>
                                    <Tooltip title={exportDisabledReason ?? ""}>
                                        <span>
                                            <Button
                                                variant="outlined"
                                                endIcon={<FileDownloadIcon />}
                                                disabled={exportDisabledReason !== null}
                                                onClick={exportSelection}
                                            >
                                                Export selection
                                            </Button>
                                        </span>
                                    </Tooltip>
                                </Stack>
                                <SelectionCounters counts={data.exportable.summary?.counts ?? null} />
                                <SelectionProjectsTable
                                    title="Exportable selected projects"
                                    subtitle="Projects for which at least one sample is matching the selected filters"
                                    rows={data.exportable.projects}
                                    mode={sampleType}
                                />
                                <SelectionSamplesSection title="Exportable selected samples" summary={data.exportable.summary} />
                                <Divider />
                                <EcoTaxaSummary summary={data.exportable.summary} />
                                <Divider />
                                {randomImages}
                            </Stack>
                        </SectionCard>
                    )}
                </Grid>
            </Grid>
        </AppPageContainer>
    );
}
