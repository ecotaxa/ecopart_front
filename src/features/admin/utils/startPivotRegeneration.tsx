import { confirmDialog } from "@/shared/confirm/confirm.store";
import type { TaskLaunchResponse } from "@/features/projects/api/projects.api";
import { regenerateAllPivots } from "../api/adminPivots.api";
import PivotRegenerationMessage from "../components/PivotRegenerationMessage";

/**
 * Confirm, then start the pivot regeneration of the given projects (every UVP5 project when none
 * is given) as one admin task. Resolves null when the admin cancels; rejects when the task cannot
 * be started (for instance another regeneration still running). Shared by the QUICK ACCESS and
 * PROJECTS admin tabs.
 */
export async function startPivotRegeneration(projectIds?: number[]): Promise<TaskLaunchResponse | null> {
    const scope = projectIds && projectIds.length > 0
        ? `the samples of the ${projectIds.length} selected project(s) (only the UVP5 ones have a pivot)`
        : "the samples of every UVP5 project";
    // The checkbox lives in the shared dialog: its last value is read once the dialog is confirmed.
    let force = false;
    const confirmed = await confirmDialog({
        title: "Recompute pivots",
        message: <PivotRegenerationMessage scope={scope} onForceChange={(value) => { force = value; }} />,
        confirmLabel: "Recompute",
        severity: "warning",
    });
    if (!confirmed) return null;
    return regenerateAllPivots({ project_ids: projectIds && projectIds.length > 0 ? projectIds : undefined, force });
}

export const pivotTaskStartedMessage = (task: TaskLaunchResponse) =>
    `Pivot regeneration task #${task.task_id} started. You can follow it in the TASKS tab.`;
