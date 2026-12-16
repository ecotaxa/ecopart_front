import React, { useState } from "react";
import { useLocation, useParams, useNavigate } from "react-router-dom";
import {
    Alert,
    Box,
    Chip,
    CircularProgress,
    Container,
    Typography,
    Button,
    Snackbar,
    Stack,
    Tabs,
    Tab,
    Tooltip,
} from "@mui/material";
import SectionCard from "@/shared/components/SectionCard";
import PrivacyStatusInfo from "@/shared/components/PrivacyStatusInfo";

// Import your tabs
import { ProjectMetadataTab } from "../components/ProjectMetadataTab";
import { ProjectSecurityTab } from "../components/ProjectSecurityTab";

import { ProjectBackupTab } from "../components/ProjectBackupTab";
import { ProjectImportTab } from "../components/ProjectImportTab";
import { ProjectTasksTab } from "../components/ProjectTasksTab";
import { ProjectStatsTab } from "../components/ProjectStatsTab";
import { deleteProject, forgetDeletedProject, isTaskCancelled, isTaskDone, waitForTask } from "../api/projects.api";
import { useProject } from "../hooks/useProject";
import { useEcoTaxaInstances } from "@/shared/api/referenceData.hooks";
import { useProjectAccess } from "../hooks/useProjectAccess";
import { privacyLabel, type ProjectAction } from "../utils/projectAccess";
import { buildEcoTaxaProjectUrl } from "../utils/ecotaxaLinks";
import { ProjectLoadError, ProjectPrivacyNotice } from "../components/ProjectAccessStates";
import { confirmDialog } from "@/shared/confirm/confirm.store";
import { ConfirmWarningMessage } from "@/shared/components/ConfirmWarningMessage";
import { BusyOverlay } from "@/shared/components/BusyOverlay";
import { useLeaveSignal } from "@/shared/hooks/useLeaveSignal";
import { projectsExportSelection, saveExploreSelection, type ExportPageOrigin } from "@/features/explore/utils/exportSelection";

// Icons based on your mockup
import BarChartIcon from "@mui/icons-material/BarChart";
import TextSnippetIcon from "@mui/icons-material/TextSnippet";
import CloudIcon from "@mui/icons-material/Cloud";
import DownloadIcon from "@mui/icons-material/Download";
import SyncIcon from "@mui/icons-material/Sync";
import LockIcon from "@mui/icons-material/Lock";
import AssignmentIcon from "@mui/icons-material/Assignment";
import BackupIcon from "@mui/icons-material/Backup";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import { ProjectDataTab } from "../components/ProjectDataTab";
import { ProjectQcTab } from "../components/ProjectQcTab";
import { pageContainerSx, pageHeaderSx, pageTabsSx } from "@/shared/layout/pageLayout";

/** Every tab, in display order, with the action that unlocks it. */
const TAB_DEFINITIONS: ReadonlyArray<{ slug: string; label: string; icon: React.ReactElement; requires: ProjectAction }> = [
    { slug: "stats", label: "STATS", icon: <BarChartIcon />, requires: "see" },
    { slug: "metadata", label: "METADATA", icon: <TextSnippetIcon />, requires: "see" },
    { slug: "data", label: "DATA", icon: <CloudIcon />, requires: "figures" },
    { slug: "qc", label: "QC", icon: <FactCheckIcon />, requires: "figures" },
    { slug: "import", label: "IMPORT", icon: <DownloadIcon />, requires: "import" },
    { slug: "update", label: "UPDATE", icon: <SyncIcon />, requires: "import" },
    { slug: "security", label: "SECURITY", icon: <LockIcon />, requires: "manage" },
    { slug: "tasks", label: "TASKS", icon: <AssignmentIcon />, requires: "import" },
    { slug: "backup", label: "BACKUP", icon: <BackupIcon />, requires: "import" },
];

// A project opens on its figures, whatever link led to it.
const DEFAULT_TAB = "stats";

/** The samples the Data tab sends to the QC tab (`location.state.qcSampleIds`), when they are ids. */
const qcSampleIdsFromNavigationState = (state: unknown): number[] | undefined => {
    const ids = (state as { qcSampleIds?: unknown } | null)?.qcSampleIds;
    return Array.isArray(ids) && ids.every((id) => Number.isInteger(id)) ? ids : undefined;
};

/** The tabs as they were numbered before the QC tab: what a legacy `activeTab` index means. */
const LEGACY_TAB_ORDER = ["stats", "metadata", "data", "import", "update", "security", "tasks", "backup"];

/** The tab asked for through `location.state.activeTab`: a slug, or (legacy) an index in LEGACY_TAB_ORDER. */
const slugFromNavigationState = (state: unknown): string | undefined => {
    const activeTab = (state as { activeTab?: unknown } | null)?.activeTab;
    if (typeof activeTab === "string") return activeTab;
    if (typeof activeTab === "number" && Number.isInteger(activeTab)) return LEGACY_TAB_ORDER[activeTab];
    return undefined;
};

export default function ProjectDetailsPage() {
    const { id, tabName } = useParams<{ id: string; tabName?: string }>();
    const navigate = useNavigate();
    const location = useLocation();

    // Parse the route param once.
    // If parsing fails, we keep null so TypeScript and runtime are both explicit.
    const parsedProjectId = id ? Number.parseInt(id, 10) : null;
    const projectId = parsedProjectId !== null && !Number.isNaN(parsedProjectId) ? parsedProjectId : null;

    // The project itself comes from the shared React Query cache: the tabs below
    // read the same entry, so the page and its active tab cost one request.
    const { data: project, error: projectError, isPending: isProjectPending } = useProject(projectId);
    const access = useProjectAccess(project);
    // The page of the linked EcoTaxa project, for the classification warning of the STATS tab.
    const { data: ecoTaxaInstances = [] } = useEcoTaxaInstances();
    const ecoTaxaInstanceUrl = ecoTaxaInstances.find((instance) => instance.ecotaxa_instance_id === project?.ecotaxa_instance_id)?.ecotaxa_instance_url;
    const ecoTaxaProjectUrl = buildEcoTaxaProjectUrl(ecoTaxaInstanceUrl, project?.ecotaxa_project_id) ?? undefined;
    const projectTitle = project?.project_title?.trim() ? project.project_title : "Project Details";
    const [isDeleting, setIsDeleting] = useState(false);
    const [deleteProgress, setDeleteProgress] = useState<{ taskId: number; message?: string } | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    // Leaving the page (or opening another project) stops following the deletion task,
    // so its end can never redirect the user from wherever they went meanwhile.
    const leaveSignal = useLeaveSignal(projectId);

    // Tabs are addressed by slug, so hiding one never shifts the others. A tab the
    // user may not open (deep link, stale navigation state) falls back to STATS, which
    // every viewer sees (it explains a private project's hidden data).
    const visibleTabs = TAB_DEFINITIONS.filter((tab) => access.can[tab.requires]);
    const requestedTab = tabName ?? slugFromNavigationState(location.state) ?? DEFAULT_TAB;
    const currentTab = visibleTabs.some((tab) => tab.slug === requestedTab) ? requestedTab : DEFAULT_TAB;

    if (projectId === null) {
        return (
            <Container sx={{ mt: 4 }}>
                <Typography variant="h4" color="error">
                    Invalid Project ID
                </Typography>
            </Container>
        );
    }

    if (projectError) {
        return (
            <Container maxWidth="md" sx={pageContainerSx}>
                <Stack spacing={3} alignItems="flex-start">
                    <ProjectLoadError error={projectError} />
                    <Button variant="outlined" onClick={() => navigate("/projects")}>
                        BACK TO PROJECTS
                    </Button>
                </Stack>
            </Container>
        );
    }

    const handleTabChange = (_event: React.SyntheticEvent, newValue: string) => {
        navigate(`/projects/${projectId}/${newValue}`);
    };

    // Straight to the export page, on every sample of the project; its back button returns to this tab.
    const handleExportProject = () => {
        saveExploreSelection(projectsExportSelection([projectId]));
        const backTo: ExportPageOrigin = { path: `/projects/${projectId}/${currentTab}`, label: "Back to project" };
        navigate("/explore/export", { state: { backTo } });
    };

    // Shown to a user without privilege while the project is private.
    const hiddenDataNotice = project && !access.can.figures ? <ProjectPrivacyNotice project={project} /> : undefined;

    const handleDeleteProject = async () => {
        if (!(await confirmDialog({
            title: `Delete "${projectTitle}"`,
            message: (
                <ConfirmWarningMessage>
                    This also deletes its samples and any linked EcoTaxa project. This cannot be undone.
                </ConfirmWarningMessage>
            ),
            confirmLabel: "Delete",
        }))) return;

        const signal = leaveSignal();
        setIsDeleting(true);
        setDeleteError(null);
        try {
            // The deletion runs as a task: the project exists until it is DONE, so the page waits for it.
            const task = await deleteProject(projectId);
            setDeleteProgress({ taskId: task.task_id });
            const finished = await waitForTask(task.task_id, {
                signal,
                onProgress: (state) => setDeleteProgress({ taskId: task.task_id, message: state.task_progress_msg }),
            });
            if (isTaskDone(finished.task_status)) {
                forgetDeletedProject(projectId);
                navigate("/projects");
                return;
            }
            setDeleteError(isTaskCancelled(finished.task_status)
                ? `deletion task #${task.task_id} was cancelled, the project is kept.`
                : (finished.task_error || `deletion task #${task.task_id} failed.`));
        } catch (err) {
            // The user left the page: the task goes on server-side, its notification tells the outcome.
            if (signal.aborted) return;
            console.error("[Project Details] Delete failed", err);
            setDeleteError(err instanceof Error ? err.message : "Unknown error while deleting the project.");
        } finally {
            setIsDeleting(false);
            setDeleteProgress(null);
        }
    };

    const renderComingSoonTab = (label: string) => (
        <SectionCard sx={{ textAlign: "center" }}>
            <Typography variant="h6" color="text.secondary">
                {label} Tab (Coming Soon)
            </Typography>
        </SectionCard>
    );

    return (
        <>
            {/* The main container is "lg" to allow future data tables to be wide */}
            <Container
                maxWidth={false} // Disable default width breakpoints
                sx={{
                    maxWidth: {
                        xs: '100%',
                        md: '900px',
                        lg: '1100px' // Your value between md and lg
                    },
                    mx: 'auto', // Center the container when maxWidth is false
                    ...pageContainerSx,
                }}
            >

                {/* TOP HEADER SECTION (Matches Mockup) */}
                <Box sx={{ ...pageHeaderSx, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <Box>
                        <Typography variant="h4" gutterBottom>
                            Project
                        </Typography>
                        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
                            <Typography variant="h5" color="text.secondary">
                                {projectTitle}
                            </Typography>
                            {project && (
                                <Box sx={{ display: "flex", alignItems: "center" }}>
                                    <Tooltip title="Privacy status: who can see the project data">
                                        <Chip label={privacyLabel(access.privacy)} size="small" variant="outlined" />
                                    </Tooltip>
                                    <PrivacyStatusInfo />
                                </Box>
                            )}
                        </Stack>
                    </Box>

                    <Stack direction="row" spacing={2} alignItems="center">
                        {access.can.manage && (
                            <Tooltip title="Permanently delete this project, its samples and any linked EcoTaxa project">
                                <span>
                                    <Button
                                        variant="outlined"
                                        color="error"
                                        onClick={handleDeleteProject}
                                        disabled={isDeleting}
                                    >
                                        DELETE
                                    </Button>
                                </span>
                            </Tooltip>
                        )}

                        <Button
                            variant="outlined"
                            color="primary"
                            onClick={() => navigate(`/explore?projects=${projectId}`)}
                        >
                            EXPLORE
                        </Button>

                        {access.can.export_particles && (
                            <Tooltip describeChild title="Export the samples of this project: binned export or archive recovery">
                                <Button variant="contained" color="primary" onClick={handleExportProject}>
                                    EXPORT
                                </Button>
                            </Tooltip>
                        )}
                    </Stack>
                </Box>

                {isProjectPending ? (
                    // The tabs depend on the user's access to the project: none until it is known.
                    <Box sx={{ display: "flex", justifyContent: "center", py: 10 }}>
                        <CircularProgress aria-label="Loading project" />
                    </Box>
                ) : (
                    <>
                        {/* TABS NAVIGATION */}
                        <Box sx={pageTabsSx}>
                            <Tabs
                                value={currentTab}
                                onChange={handleTabChange}
                                variant="scrollable"
                                scrollButtons="auto"
                            >
                                {visibleTabs.map((tab) => (
                                    <Tab key={tab.slug} value={tab.slug} icon={tab.icon} iconPosition="start" label={tab.label} />
                                ))}
                            </Tabs>
                        </Box>

                        {/* TAB CONTENT RENDERER */}
                        {/* We removed the <Paper> wrapper here because ProjectMetadataTab handles its own <Paper> and constraints */}
                        <Box sx={{ minHeight: 400, borderRadius: 2 }}>

                            {currentTab === "stats" && (
                                <ProjectStatsTab
                                    projectId={projectId}
                                    ecoTaxaLinked={project?.ecotaxa_project_id != null}
                                    ecoTaxaProjectUrl={ecoTaxaProjectUrl}
                                    onImportData={access.can.import ? () => navigate(`/projects/${projectId}/import`) : undefined}
                                    canOpenSamples={access.can.figures}
                                    onLinkProject={access.can.manage ? () => navigate(`/projects/${projectId}/metadata#ecotaxa-link`) : undefined}
                                    notice={hiddenDataNotice}
                                />
                            )}

                            {currentTab === "metadata" && <ProjectMetadataTab projectId={projectId} readOnly={!access.can.manage} />}

                            {currentTab === "data" && (
                                <ProjectDataTab
                                    projectId={projectId}
                                    canSeeFigures={access.can.figures}
                                    canImport={access.can.import}
                                    canManage={access.can.manage}
                                    hiddenDataNotice={hiddenDataNotice}
                                />
                            )}
                            {currentTab === "qc" && (
                                <ProjectQcTab
                                    // A new visit (from the Data tab with another selection) starts afresh.
                                    key={location.key}
                                    projectId={projectId}
                                    instrumentModel={project?.instrument_model}
                                    canChangeStatus={access.can.import}
                                    canDelete={access.can.manage}
                                    initialSampleIds={qcSampleIdsFromNavigationState(location.state)}
                                />
                            )}
                            {currentTab === "import" && <ProjectImportTab projectId={projectId} />}
                            {currentTab === "update" && renderComingSoonTab("Update")}
                            {currentTab === "security" && (
                                <ProjectSecurityTab
                                    projectId={projectId}
                                    privacyStatus={access.privacy}
                                    oldestSampleDate={project?.oldest_sample_utc_date_time ?? null}
                                />
                            )}
                            {currentTab === "tasks" && <ProjectTasksTab projectId={projectId} />}
                            {currentTab === "backup" && <ProjectBackupTab projectId={projectId} />}
                        </Box>
                    </>
                )}
            </Container>

            <BusyOverlay
                open={isDeleting}
                message={deleteProgress
                    ? `Deleting project… task #${deleteProgress.taskId}${deleteProgress.message ? ` : ${deleteProgress.message}` : ""}`
                    : "Deleting project…"}
            />

            <Snackbar
                open={deleteError !== null}
                autoHideDuration={10000}
                onClose={() => setDeleteError(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
            >
                <Alert
                    onClose={() => setDeleteError(null)}
                    severity="error"
                    variant="filled"
                    sx={{ width: "100%" }}
                >
                    Failed to delete the project: {deleteError}
                </Alert>
            </Snackbar>
        </>
    );
}