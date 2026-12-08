import { Stack, Typography } from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import PriorityHighIcon from "@mui/icons-material/PriorityHigh";
import BlockIcon from "@mui/icons-material/Block";
import type { GridColDef, GridRenderCellParams } from "@mui/x-data-grid";

import { isExportTask, taskParamsOf, type Task } from "../api/projects.api";

/**
 * Shared task-grid formatting + columns.
 *
 * Both the global Tasks page (`TasksPage`) and the project-scoped tasks tab
 * (`ProjectTasksTab`) render the same task grid; only the trailing "actions"
 * column differs (it targets a different project id). Keep the formatting and the
 * common columns here so the two views can never drift.
 */

/** Human-readable task owner from the loosely-typed `task_owner` field. */
export const formatTaskOwner = (owner: Task["task_owner"]): string => {
    if (!owner) {
        return "System";
    }

    if (typeof owner === "string") {
        let cleaned = owner
            .replace(/\bundefined\b/gi, "")
            .replace(/\bnull\b/gi, "")
            .replace(/\s+/g, " ")
            .trim();

        if (cleaned.startsWith("(") && cleaned.endsWith(")")) {
            cleaned = cleaned.slice(1, -1).trim();
        }

        return cleaned || "System";
    }

    const ownerObject = owner as Record<string, unknown>;
    const candidateParts = [
        ownerObject.first_name,
        ownerObject.last_name,
        ownerObject.user_name,
    ]
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter((value) => value && value.toLowerCase() !== "undefined" && value.toLowerCase() !== "null");

    if (candidateParts.length > 0) {
        const name = candidateParts.join(" ");
        return ownerObject.email ? `${name} (${ownerObject.email})` : name;
    }

    if (ownerObject.email && typeof ownerObject.email === "string") {
        return ownerObject.email;
    }

    return "System";
};

/** Uppercased status label, falling back to the numeric id then "UNKNOWN". */
export const formatTaskStatus = (task: Task): string => {
    const statusLabel = task.task_status?.trim();
    if (statusLabel) {
        return statusLabel.toUpperCase();
    }

    if (typeof task.task_status_id === "number") {
        return `STATUS ${task.task_status_id}`;
    }

    return "UNKNOWN";
};

/**
 * True while the task's work may still be running: PENDING, RUNNING, or
 * CANCELLING (a cancellation was requested and the task has not stopped yet).
 */
export const isActiveTask = (task: Task): boolean => {
    const status = formatTaskStatus(task);
    return status === "PENDING" || status === "RUNNING" || status === "CANCELLING";
};

/**
 * True once the task has stopped (DONE, ERROR, CANCELLED, ...). A task whose work
 * may still be running is cancelled, not deleted.
 */
export const isDeletableTask = (task: Task): boolean => !isActiveTask(task);

/** Why a task grid's DELETE is greyed out while the selection holds an unfinished task. */
export const ACTIVE_TASK_DELETE_HINT = "Unfinished tasks cannot be deleted: cancel them from their detail page first";

/**
 * Retention of task files by the server, told wherever tasks are listed or deleted.
 * `days`: TASK_LOG_RETENTION_DAYS of the server (GET /tasks/log_retention).
 */
export const taskLogRetentionNote = (days: number): string =>
    `The log of a successful task is kept whole ${days} days after the task ends, then only its warnings are kept (a log without warnings is deleted). Logs of failed or cancelled tasks are kept whole.`;
export const EXPORT_ARCHIVE_RETENTION_NOTE = "Export archives, and their copy in the FTP export folder, are kept until their export task is deleted, and are deleted with it.";

/** True when a cancellation can still be requested (the backend answers 409 otherwise). */
export const isCancellableTask = (task: Task): boolean => {
    const status = formatTaskStatus(task);
    return status === "PENDING" || status === "RUNNING";
};

/** What an import task records about a relaunch without the samples it failed on. */
export interface ImportRelaunchInfo {
    /** The samples the import failed on, recorded by the backend when the failure comes from them. */
    failedSamples: string[];
    /** The other samples of the import, those a relaunch imports. */
    remainingSamples: string[];
    /** The import task that relaunched this one, once relaunched. */
    relaunchedAsTaskId: number | null;
    /** The failed import task this one relaunches. */
    relaunchOfTaskId: number | null;
}

const stringList = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const taskIdParam = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** Null on a task that is not a sample import. */
export const importRelaunchInfo = (task: Task): ImportRelaunchInfo | null => {
    if ((task.task_type ?? "").trim().toUpperCase() !== "IMPORT") return null;
    const params = taskParamsOf(task);
    const failedSamples = stringList(params.failed_samples);
    const failed = new Set(failedSamples);
    return {
        failedSamples,
        remainingSamples: stringList(params.samples).filter((name) => !failed.has(name)),
        relaunchedAsTaskId: taskIdParam(params.relaunched_as_task_id),
        relaunchOfTaskId: taskIdParam(params.relaunch_of_task_id),
    };
};

/**
 * True when the backend accepts relaunching the task without its failed samples:
 * a failed import that recorded them, with other samples left, not relaunched yet.
 * Who may relaunch it (owner or admin) is checked apart.
 */
export const isRelaunchableImportTask = (task: Task): boolean => {
    const info = importRelaunchInfo(task);
    return info !== null && formatTaskStatus(task) === "ERROR" && info.failedSamples.length > 0
        && info.remainingSamples.length > 0 && info.relaunchedAsTaskId === null;
};

/**
 * True when a task exposes a downloadable export archive: it must be an export
 * task AND have finished, since the ZIP only exists once the task is done.
 */
export const isDownloadableTask = (task: Task): boolean => {
    if (!isExportTask(task)) return false;
    const status = formatTaskStatus(task);
    return status === "DONE" || status === "COMPLETED";
};

/** Status cell: an icon (success/error/in-progress) next to the status label. */
export const renderTaskStatusCell = (params: GridRenderCellParams<Task>) => {
    const status = formatTaskStatus(params.row);

    if (status === "DONE" || status === "COMPLETED") {
        return (
            <Stack direction="row" spacing={0.5} alignItems="center">
                <CheckIcon color="success" fontSize="small" />
                <Typography variant="body2">{status}</Typography>
            </Stack>
        );
    }

    if (status === "ERROR" || status === "FAILED") {
        return (
            <Stack direction="row" spacing={0.5} alignItems="center">
                <PriorityHighIcon color="error" fontSize="small" />
                <Typography variant="body2">{status}</Typography>
            </Stack>
        );
    }

    if (status === "CANCELLED") {
        return (
            <Stack direction="row" spacing={0.5} alignItems="center">
                <BlockIcon color="action" fontSize="small" />
                <Typography variant="body2">{status}</Typography>
            </Stack>
        );
    }

    return (
        <Stack direction="row" spacing={0.5} alignItems="center">
            <MoreHorizIcon color="warning" fontSize="small" />
            <Typography variant="body2">{status}</Typography>
        </Stack>
    );
};

/**
 * The columns shared by every task grid (everything except the trailing
 * "actions" column, which each view appends with its own navigation target).
 */
export const buildBaseTaskColumns = (): GridColDef<Task>[] => [
    { field: "task_id", headerName: "Task id", width: 90 },
    { field: "task_type", headerName: "Label", flex: 1, minWidth: 120 },
    {
        field: "task_owner",
        headerName: "Owner",
        flex: 1.5,
        minWidth: 150,
        valueGetter: (_value, row) => formatTaskOwner(row.task_owner),
    },
    {
        field: "task_status",
        headerName: "Status",
        width: 170,
        align: "center",
        headerAlign: "center",
        renderCell: renderTaskStatusCell,
    },
    {
        field: "task_progress_pct",
        headerName: "Progress",
        width: 100,
        align: "center",
        valueGetter: (_value, row) => `${row.task_progress_pct ?? 0}%`,
    },
    {
        field: "task_progress_msg",
        headerName: "Message",
        flex: 2,
        minWidth: 200,
        valueGetter: (_value, row) => row.task_progress_msg ?? "No status report",
    },
    {
        field: "task_creation_utc_date_time",
        headerName: "Creation",
        flex: 1.5,
        minWidth: 150,
        valueGetter: (_value, row) =>
            row.task_creation_utc_date_time ? new Date(row.task_creation_utc_date_time).toLocaleString() : "",
    },
    {
        field: "task_end_utc_date_time",
        headerName: "Last update",
        flex: 1.5,
        minWidth: 150,
        valueGetter: (_value, row) =>
            row.task_end_utc_date_time
                ? new Date(row.task_end_utc_date_time).toLocaleString()
                : row.task_creation_utc_date_time
                    ? new Date(row.task_creation_utc_date_time).toLocaleString()
                    : "",
    },
];
