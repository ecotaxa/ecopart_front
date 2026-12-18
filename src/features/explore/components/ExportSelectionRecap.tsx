import { Alert, AlertTitle, Box, Button, Chip, Link, Stack, Typography } from "@mui/material";
import TuneIcon from "@mui/icons-material/Tune";

import SectionCard from "@/shared/components/SectionCard";
import type {
    ExploreExportSelection,
    ExploreMode,
    ExploreProjectOption,
    ExploreSelectionSummary,
} from "../types/explore.types";
import { buildAccessRequestMailto } from "../utils/accessRequestMail";
import { describeCriteria, formatCount, formatDateTime, samplesWord, type SavedExploreSelection } from "../utils/exportSelection";
import SelectionCounters from "./SelectionCounters";

interface ExportSelectionRecapProps {
    saved: SavedExploreSelection;
    /** Every project of the application, for the titles of the project criterion. */
    projects: readonly ExploreProjectOption[];
    /** What the user may export of the selection (undefined while it loads). */
    selection: ExploreExportSelection | undefined;
    /** Figures of the exportable selection, as on the Explore tab (null while they load, or without any sample). */
    summary: ExploreSelectionSummary | null;
    mode: ExploreMode;
    requester: { first_name: string; last_name: string } | null;
    onModify: () => void;
}

const monthYear = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

function formatMonth(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : monthYear.format(date);
}

/** One line of figures under the counters: a name and its value. */
function Fact({ label, value }: { label: string; value: string }) {
    return (
        <Typography variant="body2" component="div">
            <Box component="span" sx={{ color: "text.secondary", mr: 1 }}>{label}</Box>
            {value}
        </Typography>
    );
}

/**
 * Top of the export page: the criteria applied in Explore, what they leave out of
 * the export and why, and the figures of what can be exported.
 */
export default function ExportSelectionRecap({ saved, projects, selection, summary, mode, requester, onModify }: ExportSelectionRecapProps) {
    const criteria = describeCriteria(saved.filters, projects);
    const notAllowed = selection?.left_out.not_allowed;
    const notValidated = selection?.left_out.not_validated.nb_samples ?? 0;
    // Not among the samples matching the criteria: their classification state is not known yet.
    const classificationPending = selection?.left_out.classification_pending?.nb_samples ?? 0;
    const exportable = selection?.binned.sample_ids.length ?? 0;
    const leftOut = selection !== undefined && (selection.nb_samples > exportable || classificationPending > 0);
    const selectedAt = formatDateTime(saved.selected_at);

    return (
        <SectionCard>
            <Stack spacing={3}>
                <Stack direction="row" sx={{ alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 2 }}>
                    <Box>
                        <Typography variant="h5" component="h2">Your selection</Typography>
                        <Typography variant="body2" color="text.secondary">
                            Criteria applied in Explore data{selectedAt && ` on ${selectedAt}`}
                        </Typography>
                    </Box>
                    <Button variant="outlined" startIcon={<TuneIcon />} onClick={onModify}>Modify selection</Button>
                </Stack>

                <Stack spacing={1} component="dl" sx={{ m: 0 }}>
                    {criteria.map((group) => (
                        <Stack key={group.label} direction="row" spacing={1.5} sx={{ alignItems: "baseline" }}>
                            <Typography variant="body2" component="dt" color="text.secondary" sx={{ width: 110, flexShrink: 0 }}>
                                {group.label}
                            </Typography>
                            <Stack direction="row" component="dd" sx={{ m: 0, flexWrap: "wrap", gap: 0.75 }}>
                                {group.values.map((value) => <Chip key={value} label={value} size="small" />)}
                            </Stack>
                        </Stack>
                    ))}
                </Stack>

                {leftOut && (
                    <Alert severity="info" variant="outlined">
                        <AlertTitle>Left out of the export</AlertTitle>
                        <Typography variant="body2">
                            {samplesWord(selection.nb_samples)} match your criteria, {formatCount(exportable)} can be exported.
                        </Typography>
                        {notAllowed && notAllowed.nb_samples > 0 && (
                            <>
                                <Typography variant="body2" sx={{ mt: 1 }}>
                                    {samplesWord(notAllowed.nb_samples)} {notAllowed.nb_samples === 1 ? "is" : "are"} in{" "}
                                    {notAllowed.projects.length === 1 ? "a project" : `${formatCount(notAllowed.projects.length)} projects`}{" "}
                                    you cannot export from (private or visible, you are not a member):
                                </Typography>
                                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 3 }}>
                                    {notAllowed.projects.map((project) => {
                                        const mailto = buildAccessRequestMailto(project, mode, requester);
                                        return (
                                            <Typography key={project.project_id} variant="body2" component="li">
                                                {project.project_title} [{project.project_id}], {samplesWord(project.nb_selected_samples)}
                                                {mailto && <> · <Link href={mailto}>Request access</Link></>}
                                            </Typography>
                                        );
                                    })}
                                </Box>
                            </>
                        )}
                        {notValidated > 0 && (
                            <Typography variant="body2" sx={{ mt: 1 }}>
                                {samplesWord(notValidated)} {notValidated === 1 ? "has" : "have"} not passed visual QC yet.
                            </Typography>
                        )}
                        {classificationPending > 0 && (
                            <Typography variant="body2" sx={{ mt: 1 }}>
                                {formatCount(classificationPending)} more sample{classificationPending === 1 ? "" : "s"} may match the Classification state criterion: their
                                EcoTaxa statistics are being read. Open this page again in a few minutes to include them.
                            </Typography>
                        )}
                    </Alert>
                )}

                <SelectionCounters counts={summary?.counts ?? null} />

                {summary && selection && (
                    <Stack spacing={0.5}>
                        <Fact
                            label="Instruments"
                            value={selection.binned.instruments.map((instrument) => `${instrument.label} ${samplesWord(instrument.count)}`).join(" · ")}
                        />
                        {summary.pressure_range && (
                            <Fact label="Pressure" value={`${Math.round(summary.pressure_range.min)} to ${Math.round(summary.pressure_range.max)} dbar`} />
                        )}
                        {summary.time_range && (
                            <Fact label="Dates" value={`${formatMonth(summary.time_range.start)} to ${formatMonth(summary.time_range.end)}`} />
                        )}
                        <Fact label="Visual QC" value={`${formatCount(exportable)} validated`} />
                    </Stack>
                )}
            </Stack>
        </SectionCard>
    );
}
