import React, { useEffect, useState, useCallback, useRef } from "react";
import { Link as RouterLink, useParams, useNavigate, useLocation } from "react-router-dom";
import {
    Box, Chip, Container, Typography, Button, Tabs, Tab, Paper, Grid,
    TextField, LinearProgress, CircularProgress, Alert,
    Stack, InputAdornment, IconButton, Tooltip, Link
} from "@mui/material";

// Icons from your custom mockup design
import AssignmentIcon from "@mui/icons-material/Assignment";
import TerminalIcon from "@mui/icons-material/Terminal";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DownloadIcon from "@mui/icons-material/Download";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import ReplayIcon from "@mui/icons-material/Replay";

import SectionCard from "@/shared/components/SectionCard";
import { ecotaxaColors } from "@/theme";
import { cancelTask, deleteProjectTask, downloadTaskFile, getOneTask, getTaskLog, isExportTask, relaunchImportWithoutFailedSamples, taskParamsOf, type Task, type TaskProject } from "../api/projects.api";
import { EXPORT_ARCHIVE_RETENTION_NOTE, taskLogRetentionNote, formatTaskOwner, importRelaunchInfo, isActiveTask, isCancellableTask, isDeletableTask, isDownloadableTask, isRelaunchableImportTask } from "../utils/taskColumns";
import { confirmDialog } from "@/shared/confirm/confirm.store";
import { useAuthStore } from "@/features/auth";
import { extractErrorMessage } from "@/shared/utils/errorMessage";
import { ApiError } from "@/shared/api/http";
import { pageBackButtonSx, pageHeaderSx, pageTabsSx } from "@/shared/layout/pageLayout";
import AppPageContainer from "@/shared/layout/AppPageContainer";
import { useTaskLogRetentionDays } from "../hooks/useTaskLogRetentionDays";

const DAY_MS = 24 * 60 * 60 * 1000;

const formatDay = (iso: string): string =>
    new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** True once the log of a successful task has expired: the server only keeps its warnings. */
const isLogExpired = (task: Task): boolean => {
    const expiration = task.task_log_expiration_utc_date_time ? Date.parse(task.task_log_expiration_utc_date_time) : Number.NaN;
    return !Number.isNaN(expiration) && expiration <= Date.now();
};

/** Days between the end of a successful task and the expiration of its log, as the server computed it. */
const retentionDaysOf = (task: Task): number | null => {
    if (!task.task_log_expiration_utc_date_time || !task.task_end_utc_date_time) return null;
    const days = Math.round((Date.parse(task.task_log_expiration_utc_date_time) - Date.parse(task.task_end_utc_date_time)) / DAY_MS);
    return Number.isNaN(days) ? null : days;
};

/** What the LOG FILE tab tells about the retention of this task's log, null when there is nothing to say yet. */
const logRetentionMessage = (task: Task, serverRetentionDays: number | null): string | null => {
    const expiration = task.task_log_expiration_utc_date_time;
    const days = retentionDaysOf(task);
    if (expiration && days !== null) {
        return isLogExpired(task)
            ? `This task succeeded more than ${days} days ago: since ${formatDay(expiration)} only the warnings of its log are kept.`
            : `This task succeeded: its log is kept whole until ${formatDay(expiration)}, ${days} days after the task ended, then only its warnings are kept. Download it to keep it whole.`;
    }
    return serverRetentionDays !== null ? taskLogRetentionNote(serverRetentionDays) : null;
};

/** Saves the log shown on the page as a text file. */
const saveLogFile = (taskId: number, content: string): void => {
    const objectUrl = window.URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    try {
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = `task_log_${taskId}.log`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    } finally {
        // Revoke on the next tick so the click-triggered download can start.
        window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 0);
    }
};

const ReadOnlyField: React.FC<{ label: string; value: string | number }> = ({ label, value }) => (
    <TextField fullWidth label={label} value={value} size="small" slotProps={{ input: { readOnly: true } }} />
);

/** The "Projects" field of an export task: one link per exported project. */
const ExportedProjectsField: React.FC<{ projects: TaskProject[] }> = ({ projects }) => (
    <Box component="fieldset" sx={{ m: 0, px: 1.5, pt: 0.5, pb: 1.5, minWidth: 0, border: `1px solid ${ecotaxaColors.stone[300]}`, borderRadius: 1 }}>
        <Box component="legend" sx={{ px: 0.5, fontSize: "0.75rem", color: "text.secondary" }}>Projects</Box>
        {projects.length > 0 ? (
            <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
                {projects.map((project) => (
                    <Chip
                        key={project.project_id}
                        component={RouterLink}
                        to={`/projects/${project.project_id}/metadata`}
                        clickable
                        color="primary"
                        variant="outlined"
                        size="small"
                        label={`${project.project_title} [${project.project_id}]`}
                        sx={{ maxWidth: "100%" }}
                    />
                ))}
            </Stack>
        ) : (
            <Typography variant="body2" color="text.secondary">No project found</Typography>
        )}
    </Box>
);

export default function TaskDetailsPage() {
    const { id, taskId, tabName } = useParams<{ id?: string; taskId: string; tabName?: string }>();
    const navigate = useNavigate();
    const location = useLocation();

    const parsedProjectId = id ? (Number.isNaN(Number.parseInt(id, 10)) ? null : Number.parseInt(id, 10)) : null;
    const parsedTaskId = taskId ? (Number.isNaN(Number.parseInt(taskId, 10)) ? null : Number.parseInt(taskId, 10)) : null;

    // The active tab is driven by the URL (general / logfile).
    const currentTab = tabName === "logfile" ? 1 : 0;

    // Post-delete/back navigation: the project's tasks tab when opened from a
    // project, otherwise the global tasks list.
    const tasksListPath = parsedProjectId !== null ? `/projects/${parsedProjectId}/tasks` : "/tasks";

    // Where the "Back to tasks list" arrow (and the post-delete redirect) should
    // land. Callers that opened this page from a different list — e.g. the admin
    // console — pass `state.from`; otherwise fall back to the tasks list above.
    // location.state is typed `unknown`, so narrow it before reading `from`.
    const navState = location.state as { from?: unknown } | null;
    const backTo = typeof navState?.from === "string" ? navState.from : tasksListPath;

    // Path of a task detail, preserving project vs global context.
    const taskPath = (id: number | null) => parsedProjectId !== null
        ? `/projects/${parsedProjectId}/tasks/${id}`
        : `/tasks/${id}`;
    const taskDetailBase = taskPath(parsedTaskId);

    const handleTabChange = (_e: React.SyntheticEvent, val: number) => {
        // Carry the navigation state over so "Back to tasks list" still returns
        // to the caller (e.g. the admin console) after switching tabs.
        navigate(`${taskDetailBase}/${val === 1 ? "logfile" : "general"}`, { state: location.state });
    };
    const [task, setTask] = useState<Task | null>(null);
    const [logContent, setLogContent] = useState<string>("");
    // Set when the server no longer has the log (expired log of a successful task, without warnings).
    const [logGone, setLogGone] = useState<string | null>(null);
    const serverRetentionDays = useTaskLogRetentionDays();
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [isDeleting, setIsDeleting] = useState<boolean>(false);
    const [isDownloading, setIsDownloading] = useState<boolean>(false);
    const [isCancelling, setIsCancelling] = useState<boolean>(false);
    // Kept apart from `error`, which every successful poll clears.
    const [cancelError, setCancelError] = useState<string | null>(null);
    const [isRelaunching, setIsRelaunching] = useState<boolean>(false);
    const [relaunchError, setRelaunchError] = useState<string | null>(null);
    const currentUser = useAuthStore((s) => s.user);

    // Opening another task (the route stays mounted) drops the previous task's
    // data during render, so the new one shows a spinner instead of stale data.
    const [shownTaskId, setShownTaskId] = useState<number | null>(parsedTaskId);
    if (shownTaskId !== parsedTaskId) {
        setShownTaskId(parsedTaskId);
        setTask(null);
        setLogContent("");
        setLogGone(null);
        setError(null);
        setCancelError(null);
        setRelaunchError(null);
        setIsLoading(true);
    }

    // Every load gets a generation number; a response is applied only if no
    // newer load has started since (a later poll, another task id or tab, or
    // unmount). A slow answer for the previous task can therefore never
    // overwrite the task that is now open. Polls additionally skip a tick while
    // a poll of the same task/tab is still pending, so they don't pile up.
    const loadGeneration = useRef(0);
    const pendingPollKey = useRef<string | null>(null);
    // Bytes of the log already shown, for its task: a poll only fetches the lines written since.
    const logCursor = useRef<{ taskId: number; bytes: number } | null>(null);
    // Another task drops the log shown (above, during render): its cursor goes too, before the load
    // effect below runs, so the next log is read from its start.
    useEffect(() => { logCursor.current = null; }, [parsedTaskId]);
    useEffect(() => () => { loadGeneration.current += 1; }, []);

    // --- 2. DATA HYDRATION CALLBACK ---
    const loadTaskDetails = useCallback(async (showSpinner = false) => {
        if (parsedTaskId === null) return;
        const pollKey = `${parsedTaskId}/${currentTab}`;
        if (!showSpinner && pendingPollKey.current === pollKey) return;

        const generation = ++loadGeneration.current;
        const isCurrent = () => loadGeneration.current === generation;
        pendingPollKey.current = pollKey;
        if (showSpinner) setIsLoading(true);

        try {
            const taskData = await getOneTask(parsedTaskId);
            if (!isCurrent()) return;
            setTask(taskData);

            // Only fetch logs if we are on the log tab to preserve resources.
            // Past its retention, the server only gives the warnings of the log (410 when none).
            if (currentTab === 1) {
                try {
                    const from = logCursor.current?.taskId === parsedTaskId ? logCursor.current.bytes : 0;
                    const logs = await getTaskLog(parsedTaskId, from);
                    if (!isCurrent()) return;
                    logCursor.current = { taskId: parsedTaskId, bytes: from + new TextEncoder().encode(logs).length };
                    if (from === 0) setLogContent(logs);
                    else if (logs) setLogContent((shown) => shown + logs);
                    setLogGone(null);
                } catch (logError: unknown) {
                    if (!(logError instanceof ApiError && logError.status === 410)) throw logError;
                    if (!isCurrent()) return;
                    setLogContent("");
                    setLogGone(logError.message);
                }
            }
            setError(null);
        } catch (err: unknown) {
            if (!isCurrent()) return;
            console.error("[Task Details] Hydration error:", err);
            setError("Failed to synchronize task metrics from server.");
        } finally {
            if (isCurrent()) {
                pendingPollKey.current = null;
                if (showSpinner) setIsLoading(false);
            }
        }
    }, [parsedTaskId, currentTab]);

    // Initial explicit load
    useEffect(() => {
        loadTaskDetails(true);
    }, [loadTaskDetails]);

    // --- 3. ADAPTIVE REAL-TIME POLLING LOGIC ---
    // Keyed on the processing flag (not on the task object) so the interval is
    // set up once while the task runs instead of being recreated on every poll.
    // A CANCELLING task is still running until its next checkpoint, so it is polled too.
    const isProcessing = task !== null && isActiveTask(task);

    useEffect(() => {
        if (!isProcessing) return;

        // Polling loop every 2500ms
        const intervalId = setInterval(() => {
            loadTaskDetails(false);
        }, 2500);

        return () => clearInterval(intervalId);
    }, [isProcessing, loadTaskDetails]);

    const handleDownloadFile = async () => {
        if (parsedTaskId === null) return;
        setIsDownloading(true);
        try {
            await downloadTaskFile(parsedTaskId);
        } catch (err) {
            console.error("[Task Details] Download failed:", err);
            setError(err instanceof Error ? err.message : "Failed to download the export file.");
        } finally {
            setIsDownloading(false);
        }
    };

    // The backend lets the task owner or an admin cancel a PENDING or RUNNING task.
    const canCancel = task !== null && isCancellableTask(task) && currentUser !== null
        && (currentUser.is_admin || currentUser.user_id === task.task_owner_id);

    const handleCancelTask = async () => {
        if (parsedTaskId === null) return;
        if (!(await confirmDialog({
            title: `Cancel task #${parsedTaskId}`,
            message: "The task stops at its next step and removes what it produced so far. A step that is already running finishes first, and a task that completes before that point still ends DONE.",
            confirmLabel: "Cancel task",
        }))) return;

        setIsCancelling(true);
        setCancelError(null);
        try {
            setTask(await cancelTask(parsedTaskId));
        } catch (err) {
            console.error("[Task Details] Cancel failed:", err);
            setCancelError(extractErrorMessage(err, "Failed to cancel the task."));
            // The task may have finished meanwhile (409): show its real state.
            loadTaskDetails(false);
        } finally {
            setIsCancelling(false);
        }
    };

    // A failed import that recorded the samples it failed on: the owner or an admin relaunches it without them.
    const relaunchInfo = task !== null ? importRelaunchInfo(task) : null;
    const canRelaunch = task !== null && isRelaunchableImportTask(task) && currentUser !== null
        && (currentUser.is_admin || currentUser.user_id === task.task_owner_id);

    const handleRelaunchTask = async () => {
        if (parsedTaskId === null || relaunchInfo === null) return;
        const { failedSamples, remainingSamples } = relaunchInfo;
        if (!(await confirmDialog({
            title: `Relaunch task #${parsedTaskId} without its failed samples`,
            message: (
                <>
                    <Typography>
                        A new import task imports the {remainingSamples.length} other sample(s) of this task. The {failedSamples.length} sample(s) it failed on are left out:
                    </Typography>
                    <Box sx={{ my: 1.5, maxHeight: 160, overflow: "auto", fontFamily: "monospace", fontSize: "0.85rem", color: "text.primary" }}>
                        {failedSamples.join(", ")}
                    </Box>
                    <Typography>Fix them as the task error says, then import them from the import page.</Typography>
                </>
            ),
            confirmLabel: "Relaunch",
            severity: "primary",
        }))) return;

        setIsRelaunching(true);
        setRelaunchError(null);
        try {
            const relaunched = await relaunchImportWithoutFailedSamples(parsedTaskId);
            navigate(`${taskPath(relaunched.task_id)}/general`, { state: location.state });
        } catch (err) {
            console.error("[Task Details] Relaunch failed:", err);
            setRelaunchError(extractErrorMessage(err, "Failed to relaunch the import."));
            // Relaunched meanwhile (409): show it.
            loadTaskDetails(false);
        } finally {
            setIsRelaunching(false);
        }
    };

    const handleDeleteTask = async () => {
        if (parsedTaskId === null) return;
        if (!(await confirmDialog({
            title: `Delete task #${parsedTaskId}`,
            message: `This removes the task and its log${task !== null && isExportTask(task) ? ` and its export archive${taskParamsOf(task).out_to_ftp === true ? ", with its copy in the FTP export folder" : ""}` : ""}. It does not undo work the task already performed. This cannot be undone.`,
            confirmLabel: "Delete",
        }))) return;

        setIsDeleting(true);
        try {
            await deleteProjectTask(parsedTaskId);
            navigate(backTo);
        } catch (err) {
            console.error("[Task Details] Delete failed:", err);
            setError("Failed to delete task. Please try again.");
        } finally {
            setIsDeleting(false);
        }
    };

    // The task id must be valid. The project id is optional (absent on the
    // global /tasks/:taskId route); only flag it when present but malformed.
    if (parsedTaskId === null || (id !== undefined && parsedProjectId === null)) {
        return (
            <Container sx={{ mt: 4 }}><Alert severity="error">Malformed route identifiers.</Alert></Container>
        );
    }

    // --- 4. CONDITIONAL RENDER HELPERS ---
    const getProgressColor = (status?: string) => {
        const upper = status?.toUpperCase();
        if (upper === "DONE" || upper === "COMPLETED") return "success";
        if (upper === "ERROR" || upper === "FAILED") return "error";
        if (upper === "CANCELLING" || upper === "CANCELLED") return "warning";
        return "primary";
    };

    const parseTaskParams = (params: unknown) => {
        if (!params) return "{}";
        if (typeof params === "object") return JSON.stringify(params, null, 2);
        if (typeof params === "string") {
            try {
                return JSON.stringify(JSON.parse(params), null, 2);
            } catch {
                return params;
            }
        }
        return String(params);
    };

    const logRetentionText = task !== null ? logRetentionMessage(task, serverRetentionDays) : null;

    return (
        <AppPageContainer>
            {/* BACK NAVIGATION ACTION */}
            <Button
                startIcon={<ArrowBackIcon />}
                onClick={() => navigate(backTo)}
                sx={{ ...pageBackButtonSx, mb: 3, fontWeight: "bold" }}
                color="inherit"
            >
                Back to tasks list
            </Button>

            {isLoading && !task ? (
                <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}><CircularProgress /></Box>
            ) : error && !task ? (
                <Alert severity="error">{error}</Alert>
            ) : (
                task && (
                    <Box>
                        {/* PAGE LEVEL HEADER REGION */}
                        <Box sx={{ ...pageHeaderSx, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <Typography variant="h4" fontWeight="bold">
                                {task.task_type} task [{task.task_id}]
                            </Typography>
                            <Stack direction="row" spacing={2}>
                                {isDownloadableTask(task) && (
                                    <Button
                                        variant="outlined"
                                        color="primary"
                                        size="small"
                                        sx={{ fontWeight: "bold" }}
                                        startIcon={<DownloadIcon />}
                                        onClick={handleDownloadFile}
                                        disabled={isDownloading}
                                    >
                                        {isDownloading ? "DOWNLOADING..." : "DOWNLOAD"}
                                    </Button>
                                )}
                                {canRelaunch && (
                                    <Button variant="outlined" color="primary" size="small" sx={{ fontWeight: "bold" }} startIcon={<ReplayIcon />} onClick={handleRelaunchTask} disabled={isRelaunching}>
                                        {isRelaunching ? "RELAUNCHING..." : "RELAUNCH WITHOUT FAILED SAMPLES"}
                                    </Button>
                                )}
                                {canCancel && (
                                    <Button variant="outlined" color="warning" size="small" sx={{ fontWeight: "bold" }} onClick={handleCancelTask} disabled={isCancelling}>
                                        {isCancelling ? "CANCELLING..." : "CANCEL TASK"}
                                    </Button>
                                )}
                                {/* Cancel while it runs, delete once it has stopped: never both.
                                    A CANCELLING task offers neither until it stops. Only an admin may delete. */}
                                {isDeletableTask(task) && currentUser?.is_admin === true && (
                                    <Button variant="outlined" color="error" size="small" sx={{ fontWeight: "bold" }} onClick={handleDeleteTask} disabled={isDeleting}>{isDeleting ? "DELETING..." : "DELETE"}</Button>
                                )}
                            </Stack>
                        </Box>

                        {/* A failed poll or action while the task is shown; the next successful poll clears it. */}
                        {error && (
                            <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>{error}</Alert>
                        )}
                        {cancelError && (
                            <Alert severity="error" sx={{ mb: 3 }} onClose={() => setCancelError(null)}>{cancelError}</Alert>
                        )}
                        {relaunchError && (
                            <Alert severity="error" sx={{ mb: 3 }} onClose={() => setRelaunchError(null)}>{relaunchError}</Alert>
                        )}
                        {relaunchInfo?.relaunchedAsTaskId != null && (
                            <Alert severity="info" sx={{ mb: 3 }}>
                                This import was relaunched without its {relaunchInfo.failedSamples.length} failed sample(s) as{" "}
                                <Link component={RouterLink} to={`${taskPath(relaunchInfo.relaunchedAsTaskId)}/general`} state={location.state}>task #{relaunchInfo.relaunchedAsTaskId}</Link>.
                            </Alert>
                        )}
                        {relaunchInfo?.relaunchOfTaskId != null && (
                            <Alert severity="info" sx={{ mb: 3 }}>
                                This import relaunches{" "}
                                <Link component={RouterLink} to={`${taskPath(relaunchInfo.relaunchOfTaskId)}/general`} state={location.state}>task #{relaunchInfo.relaunchOfTaskId}</Link>{" "}
                                without the samples it failed on.
                            </Alert>
                        )}
                        {task.task_status?.toUpperCase() === "CANCELLING" && (
                            <Alert severity="warning" sx={{ mb: 3 }}>
                                Cancellation requested: the task stops at its next step and removes what it produced so far.
                            </Alert>
                        )}

                        {/* NAVIGATION TABS STRUCTURE */}
                        <Box sx={{ ...pageTabsSx, mb: 4 }}>
                            <Tabs value={currentTab} onChange={handleTabChange}>
                                <Tab icon={<AssignmentIcon />} iconPosition="start" label="GENERAL" />
                                <Tab icon={<TerminalIcon />} iconPosition="start" label="LOG FILE" />
                            </Tabs>
                        </Box>

                        {/* TAB CONTEXT DISPLAY PANEL */}
                        {currentTab === 0 ? (
                            <Box>
                                {isExportTask(task) && (
                                    <Alert severity="info" sx={{ mb: 3 }}>{EXPORT_ARCHIVE_RETENTION_NOTE}</Alert>
                                )}
                                {/* PROGRESS LINE COMPONENT */}
                                <SectionCard sx={{ mb: 4, position: "relative" }}>
                                    <Typography variant="h6" sx={{ mb: 2 }}>General</Typography>
                                    <Box sx={{ display: "flex", alignItems: "center", gap: 3, mt: 3, mb: 2 }}>
                                        <Box sx={{ width: "100%" }}>
                                            <LinearProgress
                                                variant="determinate"
                                                value={task.task_progress_pct ?? 0}
                                                color={getProgressColor(task.task_status)}
                                                sx={{ height: 12, borderRadius: 2 }}
                                            />
                                        </Box>
                                        <Typography variant="body1" fontWeight="bold" sx={{ minWidth: 45 }}>
                                            {task.task_progress_pct ?? 0}%
                                        </Typography>
                                    </Box>
                                </SectionCard>

                                {/* SPECIFIC ATTRIBUTES META CONTROLS */}
                                <SectionCard sx={{ mb: 4 }}>
                                    <Typography variant="h6" sx={{ mb: 3 }}>Task information</Typography>
                                    <Box component="form" noValidate autoComplete="off">
                                        {task.task_projects ? (
                                            <Grid container spacing={3}>
                                                <Grid size={{ xs: 12, md: 6 }}>
                                                    <Stack spacing={3}>
                                                        <ReadOnlyField label="ID" value={task.task_id} />
                                                        <ReadOnlyField label="Type" value={task.task_type ?? "Unknown"} />
                                                        <ReadOnlyField label="Owner" value={formatTaskOwner(task.task_owner)} />
                                                        <ReadOnlyField label="Message" value={task.task_progress_msg ?? "No report message available"} />
                                                    </Stack>
                                                </Grid>
                                                <Grid size={{ xs: 12, md: 6 }}>
                                                    <Stack spacing={3}>
                                                        <ReadOnlyField label="Status" value={task.task_status ?? "UNKNOWN"} />
                                                        <ExportedProjectsField projects={task.task_projects} />
                                                    </Stack>
                                                </Grid>
                                            </Grid>
                                        ) : (
                                            <Grid container spacing={3}>
                                                <Grid size={{ xs: 12, md: 6 }}>
                                                    <ReadOnlyField label="ID" value={task.task_id} />
                                                </Grid>
                                                <Grid size={{ xs: 12, md: 6 }}>
                                                    <ReadOnlyField label="Status" value={task.task_status ?? "UNKNOWN"} />
                                                </Grid>
                                                <Grid size={{ xs: 12, md: 6 }}>
                                                    <ReadOnlyField label="Type" value={task.task_type ?? "Unknown"} />
                                                </Grid>
                                                <Grid size={{ xs: 12, md: 6 }}>
                                                    <TextField
                                                        fullWidth
                                                        label="Project ID"
                                                        value={task.task_project_id ?? "Global scope"}
                                                        size="small"
                                                        slotProps={{
                                                            input: {
                                                                readOnly: true,
                                                                endAdornment: task.task_project_id != null ? (
                                                                    <InputAdornment position="end">
                                                                        <Tooltip title="Open project">
                                                                            <IconButton
                                                                                size="small"
                                                                                edge="end"
                                                                                onClick={() => navigate(`/projects/${task.task_project_id}/metadata`)}
                                                                                aria-label="Open project"
                                                                            >
                                                                                <OpenInNewIcon fontSize="small" />
                                                                            </IconButton>
                                                                        </Tooltip>
                                                                    </InputAdornment>
                                                                ) : undefined,
                                                            },
                                                        }}
                                                    />
                                                </Grid>
                                                <Grid size={{ xs: 12 }}>
                                                    <ReadOnlyField label="Message" value={task.task_progress_msg ?? "No report message available"} />
                                                </Grid>
                                                <Grid size={{ xs: 12, md: 6 }}>
                                                    <ReadOnlyField label="Owner" value={formatTaskOwner(task.task_owner)} />
                                                </Grid>
                                                {/* EcoTaxa shows a job of the generic EcoPart account to the EcoTaxa administrators only */}
                                                {task.task_type === "IMPORT_ECO_TAXA" && currentUser?.is_admin === true && (
                                                    <Grid size={{ xs: 12, md: 6 }}>
                                                        <TextField
                                                            fullWidth
                                                            label="EcoTaxa job"
                                                            value={task.task_ecotaxa_job_id ?? "No EcoTaxa job started"}
                                                            size="small"
                                                            slotProps={{
                                                                input: {
                                                                    readOnly: true,
                                                                    endAdornment: task.task_ecotaxa_job_url ? (
                                                                        <InputAdornment position="end">
                                                                            <Tooltip title="Open the job in EcoTaxa (EcoTaxa shows it to its administrators and to the EcoPart account)">
                                                                                <IconButton
                                                                                    size="small"
                                                                                    edge="end"
                                                                                    href={task.task_ecotaxa_job_url}
                                                                                    target="_blank"
                                                                                    rel="noopener noreferrer"
                                                                                    aria-label="Open EcoTaxa job"
                                                                                >
                                                                                    <OpenInNewIcon fontSize="small" />
                                                                                </IconButton>
                                                                            </Tooltip>
                                                                        </InputAdornment>
                                                                    ) : undefined,
                                                                },
                                                            }}
                                                        />
                                                    </Grid>
                                                )}
                                            </Grid>
                                        )}
                                    </Box>
                                </SectionCard>

                                {/* INPUT ARGUMENTS ARBORESCENCE TREE */}
                                <SectionCard>
                                    <Typography variant="h6" sx={{ mb: 2 }}>Input parameters :</Typography>
                                    <Box
                                        sx={{
                                            p: 3,
                                            backgroundColor: ecotaxaColors.secondblue[50],
                                            borderRadius: 1,
                                            border: `1px solid ${ecotaxaColors.secondblue[100]}`,
                                            fontFamily: "monospace",
                                            fontSize: "0.85rem",
                                            whiteSpace: "pre-wrap"
                                        }}
                                    >
                                        {parseTaskParams(task.task_params)}
                                    </Box>
                                </SectionCard>
                            </Box>
                        ) : logGone !== null ? (
                            <Alert severity="info">
                                {task.task_log_expiration_utc_date_time && retentionDaysOf(task) !== null
                                    ? `This task succeeded more than ${retentionDaysOf(task)} days ago and its log had no warning to keep: it was deleted on ${formatDay(task.task_log_expiration_utc_date_time)}.`
                                    : logGone}
                            </Alert>
                        ) : (
                            /* TEXT STREAM CONSOLE COMPONENT */
                            <>
                                <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2, alignItems: { sm: "center" } }}>
                                    {logRetentionText !== null && (
                                        <Alert severity="info" sx={{ flex: 1 }}>{logRetentionText}</Alert>
                                    )}
                                    <Button
                                        variant="outlined"
                                        size="small"
                                        sx={{ fontWeight: "bold", flexShrink: 0, ml: { sm: "auto" } }}
                                        startIcon={<DownloadIcon />}
                                        onClick={() => saveLogFile(task.task_id, logContent)}
                                        disabled={!logContent}
                                    >
                                        DOWNLOAD LOG
                                    </Button>
                                </Stack>
                                <Paper
                                    variant="outlined"
                                    sx={{
                                        p: 3,
                                        backgroundColor: "#1e1e1e",
                                        color: "#d4d4d4",
                                        fontFamily: "'Courier New', Courier, monospace",
                                        fontSize: "0.9rem",
                                        lineHeight: 1.6,
                                        minHeight: "450px",
                                        maxHeight: "650px",
                                        overflowY: "auto",
                                        boxShadow: "inset 0px 2px 8px rgba(0,0,0,0.8)"
                                    }}
                                >
                                    {logContent ? (
                                        logContent.split("\n").map((line, idx) => (
                                            <Box key={idx} sx={{
                                                color: line.includes("failed") || line.includes("error") ? ecotaxaColors.danger[400] : line.includes("successfully") || line.includes("done") ? ecotaxaColors.success[400] : "#d4d4d4"
                                            }}>
                                                {line}
                                            </Box>
                                        ))
                                    ) : (
                                        <Box sx={{ color: "text.disabled", fontStyle: "italic" }}>No log messages captured yet by the kernel stream handler.</Box>
                                    )}
                                </Paper>
                            </>
                        )}
                    </Box>
                )
            )}
        </AppPageContainer>
    );
}