import { useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import { Alert, Box, Button, Chip, LinearProgress, Stack, Typography } from "@mui/material";
import FileDownloadIcon from "@mui/icons-material/FileDownload";

import {
    cancelTask,
    downloadTaskFile,
    isTaskCancelled,
    isTaskDone,
    isTaskFinished,
} from "@/features/projects/api/projects.api";
import SectionCard from "@/shared/components/SectionCard";
import { extractErrorMessage } from "@/shared/utils/errorMessage";
import { useExportTask } from "../hooks/useExportTask";
import { formatDateTime } from "../utils/exportSelection";

interface ExportTaskCardProps {
    taskId: number;
    /** What was asked: "Binned export · 231 samples · 5 m · TSV". */
    description: string;
}

type ChipColor = "default" | "success" | "error" | "info" | "warning";

const STATUS_LABELS: Record<string, { label: string; color: ChipColor }> = {
    PENDING: { label: "Pending", color: "info" },
    RUNNING: { label: "Running", color: "info" },
    CANCELLING: { label: "Cancelling", color: "warning" },
    CANCELLED: { label: "Cancelled", color: "default" },
    DONE: { label: "Done", color: "success" },
    ERROR: { label: "Failed", color: "error" },
};

/**
 * The export task started from the page, followed until it ends: its progress and
 * last log line while it runs, then the archive to download, the warnings of its log
 * (what it left out) or its error.
 */
export default function ExportTaskCard({ taskId, description }: ExportTaskCardProps) {
    const { task, lastLogLine, warnings, unreachable } = useExportTask(taskId);
    const [busy, setBusy] = useState<"cancel" | "download" | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const status = task?.task_status?.toUpperCase();
    const finished = isTaskFinished(status);
    const done = isTaskDone(status);
    const display = status ? STATUS_LABELS[status] ?? { label: status, color: "default" as const } : null;
    const progress = Math.round(task?.task_progress_pct ?? 0);
    const started = formatDateTime(task?.task_start_utc_date_time ?? task?.task_creation_utc_date_time);

    const run = async (action: "cancel" | "download", work: () => Promise<unknown>, fallback: string) => {
        setBusy(action);
        setActionError(null);
        try {
            await work();
        } catch (error) {
            setActionError(extractErrorMessage(error, fallback));
        } finally {
            setBusy(null);
        }
    };

    return (
        <SectionCard sx={{ p: { xs: 2.5, md: 3 } }}>
            <Stack spacing={1.5}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                    <Typography variant="h6" component="h2">Export task #{taskId}</Typography>
                    {display && <Chip label={display.label} color={display.color} size="small" />}
                </Stack>
                {description && <Typography variant="body2" color="text.secondary">{description}</Typography>}

                {!finished && (
                    <Box>
                        <LinearProgress
                            variant={task ? "determinate" : "indeterminate"}
                            value={progress}
                            aria-label={`Progress of export task ${taskId}`}
                            sx={{ height: 6, borderRadius: 3 }}
                        />
                        {task && (
                            <Typography variant="body2" sx={{ mt: 0.75 }}>
                                {progress} %{task.task_progress_msg ? ` · ${task.task_progress_msg}` : ""}
                            </Typography>
                        )}
                    </Box>
                )}

                {started && <Typography variant="body2" color="text.secondary">Started {started}</Typography>}
                {!finished && lastLogLine && (
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>
                        Last log line: {lastLogLine}
                    </Typography>
                )}

                {unreachable && !task && (
                    <Alert severity="warning" variant="outlined">
                        The task cannot be read for now. It keeps running: find it on the Tasks page.
                    </Alert>
                )}
                {status === "ERROR" && (
                    <Alert severity="error" variant="outlined" sx={{ overflowWrap: "anywhere" }}>
                        {task?.task_error || "The export failed. Its log tells at which step."}
                    </Alert>
                )}
                {isTaskCancelled(status) && (
                    <Alert severity="info" variant="outlined">{task?.task_progress_msg || "The export was cancelled."}</Alert>
                )}
                {finished && warnings.length > 0 && (
                    <Alert severity="warning" variant="outlined" sx={{ overflowWrap: "anywhere" }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {warnings.length === 1 ? "1 warning in the log" : `${warnings.length} warnings in the log`}
                        </Typography>
                        <Box component="ul" sx={{ m: 0, pl: 2.5, maxHeight: 180, overflowY: "auto" }}>
                            {warnings.map((warning, index) => (
                                // The same line may be written twice: the text alone is not a key.
                                <Typography key={`${index} ${warning}`} variant="body2" component="li">{warning}</Typography>
                            ))}
                        </Box>
                    </Alert>
                )}
                {actionError && <Alert severity="error" variant="outlined" onClose={() => setActionError(null)}>{actionError}</Alert>}

                <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
                    {done && (
                        <Button
                            variant="contained"
                            size="small"
                            startIcon={<FileDownloadIcon />}
                            disabled={busy !== null}
                            onClick={() => run("download", () => downloadTaskFile(taskId), "The archive could not be downloaded.")}
                        >
                            {busy === "download" ? "Downloading…" : "Download archive"}
                        </Button>
                    )}
                    <Button component={RouterLink} to={`/tasks/${taskId}`} variant="outlined" size="small">Open task</Button>
                    <Button component={RouterLink} to={`/tasks/${taskId}/logfile`} variant="outlined" size="small">View log</Button>
                    {task && !finished && status !== "CANCELLING" && (
                        <Button
                            color="error"
                            size="small"
                            disabled={busy !== null}
                            onClick={() => run("cancel", () => cancelTask(taskId), "The task could not be cancelled.")}
                        >
                            Cancel
                        </Button>
                    )}
                </Stack>

                {!finished && (
                    <Typography variant="caption" color="text.secondary">
                        You will find the archive here and on the Tasks page once the task is done.
                    </Typography>
                )}
            </Stack>
        </SectionCard>
    );
}
