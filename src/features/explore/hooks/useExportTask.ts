import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { getOneTask, getTaskLog, isTaskFinished, TASK_POLL_MS, type Task } from "@/features/projects/api/projects.api";

export interface ExportTaskState {
    /** The task as last read, null until its first answer. */
    task: Task | null;
    /** Last line the task wrote in its log. */
    lastLogLine: string | null;
    /** The WARNING lines of the log so far: what the export left out or degraded. */
    warnings: string[];
    /** The task can no longer be read (the polling goes on). */
    unreachable: boolean;
}

interface LogState {
    taskId: number | null;
    lastLogLine: string | null;
    warnings: string[];
}

const NO_LOG: LogState = { taskId: null, lastLogLine: null, warnings: [] };

/**
 * Follows an export task until it ends: the task itself, and its log read piece by
 * piece (only what was written since the previous poll) for its last line and its
 * warnings. A log that cannot be read is ignored: the task page shows it anyway.
 */
export function useExportTask(taskId: number | null): ExportTaskState {
    const query = useQuery({
        queryKey: ["tasks", "export-follow", taskId],
        queryFn: ({ signal }) => getOneTask(taskId as number, signal),
        enabled: taskId !== null,
        refetchInterval: (current) => (isTaskFinished(current.state.data?.task_status) ? false : TASK_POLL_MS),
        staleTime: 0,
        gcTime: 0,
    });

    const [log, setLog] = useState<LogState>(NO_LOG);
    // Bytes of the log already read, the piece being read and whether another one was asked meanwhile, per task.
    const cursor = useRef<{ taskId: number; bytes: number; reading: boolean; again: boolean } | null>(null);

    const task = query.data ?? null;
    // Each answer of the task triggers one more read of the log, the one after the end included.
    const tick = query.dataUpdatedAt;

    useEffect(() => {
        if (taskId === null || tick === 0) return;
        if (cursor.current?.taskId !== taskId) cursor.current = { taskId, bytes: 0, reading: false, again: false };
        const position = cursor.current;

        const read = () => {
            // One piece at a time. The read asked meanwhile is done afterwards: the one that
            // follows the end of the task brings its last lines.
            if (position.reading) {
                position.again = true;
                return;
            }
            position.reading = true;
            getTaskLog(taskId, position.bytes)
                .then((text) => {
                    if (cursor.current !== position) return;
                    position.bytes += new TextEncoder().encode(text).length;
                    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
                    if (lines.length === 0) return;
                    setLog((previous) => {
                        const base = previous.taskId === taskId ? previous : NO_LOG;
                        return {
                            taskId,
                            lastLogLine: lines[lines.length - 1],
                            warnings: [...base.warnings, ...lines.filter((line) => line.includes("WARNING"))],
                        };
                    });
                })
                .catch(() => undefined)
                .finally(() => {
                    position.reading = false;
                    if (position.again && cursor.current === position) {
                        position.again = false;
                        read();
                    }
                });
        };
        read();
    }, [taskId, tick]);

    const current = log.taskId === taskId ? log : NO_LOG;
    return {
        task,
        lastLogLine: current.lastLogLine,
        warnings: current.warnings,
        unreachable: query.isError,
    };
}
