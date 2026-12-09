import React from "react";
import {
    Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControl,
    InputLabel, MenuItem, Pagination, Select, Snackbar, TextField, ToggleButton, ToggleButtonGroup, Tooltip,
    Typography, type SelectChangeEvent,
} from "@mui/material";
import { ThemeProvider } from "@mui/material/styles";

import { createEcopartTheme } from "@/theme";
import { useProjectQcTab } from "../hooks/useProjectQcTab";
import { QC_PAGE_SIZE_OPTIONS, type QcPageSize } from "../utils/qcReview";
import { QC_STATUS_DISPLAY, VISUAL_QC_STATUSES, type QcStatusFilter } from "../utils/qcStatus";
import { useQcCardWindow } from "./qcCardWindow";
import { ProjectQcItem } from "./ProjectQcItem";

/** Same 20% larger text as the pre-import review: four dense graphs per sample. */
const qcPanelTheme = createEcopartTheme(1.2);

/** A shorter list is shown whole: no page size to choose. */
const QC_PAGE_SIZE_SELECTOR_MIN_SAMPLES = 6;

/**
 * The cards scroll inside a panel of their own, as in the pre-import review: the mounting of the cards
 * near the visible area and the "reviewed" detection measure that panel.
 */
const QC_PANEL_HEIGHT = "max(520px, calc(100vh - 160px))";

interface ProjectQcTabProps {
    projectId: number;
    instrumentModel?: string | null;
    /** Validate, reject, back to pending: admins and project members, as the backend allows. */
    canChangeStatus: boolean;
    /** Delete a rejected sample: admins and managers, like the DELETE of the Data tab. */
    canDelete: boolean;
    /** The samples selected in the Data tab, when the tab is opened from there. */
    initialSampleIds?: number[] | null;
}

const plural = (count: number, singular: string, several: string) => (count === 1 ? singular : several);

/**
 * QC tab of a project: the QC graphs of its imported samples with their visual QC status, and the
 * status changes. A pending sample is validated or rejected (with a reason); a validated or rejected
 * one can be put back to pending; a rejected one can be deleted, to be redone and imported again.
 */
export const ProjectQcTab: React.FC<ProjectQcTabProps> = ({ projectId, instrumentModel, canChangeStatus, canDelete, initialSampleIds }) => {
    const qc = useProjectQcTab(projectId, { instrumentModel, initialSampleIds });
    const { queue } = qc;
    const total = queue.names.length;
    const showList = !qc.isLoading && qc.loadError === null && total > 0;

    const { scrollRef, contentRef, listRef, headerRef, onScroll, store } = useQcCardWindow({
        open: showList,
        page: queue.page,
        pageSize: queue.pageSize,
        pageNames: queue.pageNames,
        samples: queue.samples,
        reviewedNames: queue.reviewedNames,
        onSamplesReviewed: queue.markReviewed,
        onVisibleSamplesChange: queue.setVisibleNames,
    });

    const [rejecting, setRejecting] = React.useState<string | null>(null);
    const [reason, setReason] = React.useState("");

    // The cards are memoised: they get callbacks that never change, which call the latest handlers.
    const latest = React.useRef({ qc, queue });
    React.useLayoutEffect(() => { latest.current = { qc, queue }; });
    const actions = React.useMemo(() => ({
        onValidate: (name: string) => latest.current.qc.validateSample(name),
        onReject: (name: string) => { setReason(""); setRejecting(name); },
        onBackToPending: (name: string) => { void latest.current.qc.putBackToPending(name); },
        onDelete: (name: string) => { void latest.current.qc.deleteSample(name); },
        onRetry: (name: string) => latest.current.queue.retry(name),
    }), []);

    const confirmReject = () => {
        const name = rejecting;
        const text = reason.trim();
        if (name === null || text === "") return;
        setRejecting(null);
        void qc.rejectSample(name, text);
    };

    const pageSizeLabelId = React.useId();
    const changePageSize = (event: SelectChangeEvent<QcPageSize>) => {
        const size = QC_PAGE_SIZE_OPTIONS.find((option) => String(option) === String(event.target.value));
        if (size !== undefined) queue.setPageSize(size);
    };

    const paginated = queue.pageCount > 1;
    const showPageSize = total >= QC_PAGE_SIZE_SELECTOR_MIN_SAMPLES;
    const showPageControls = showPageSize || paginated;
    const firstIndex = queue.pageNames.length > 0 ? queue.names.indexOf(queue.pageNames[0]) : -1;
    const pageLine = (shown: number, first: number, last: number) =>
        `Page ${shown} of ${queue.pageCount}, samples ${first} to ${last} of ${total}`;
    const pageLineWidth = pageLine(queue.pageCount, total, total).length;
    const pagination = (position: "top" | "bottom") => (
        <Pagination
            count={queue.pageCount}
            page={queue.page + 1}
            onChange={(_event, value) => queue.setPage(value - 1)}
            color="primary"
            aria-label={`QC pages, ${position}`}
        />
    );

    const toValidate = qc.reviewedToValidate.length;
    const statusFilters: QcStatusFilter[] = [...VISUAL_QC_STATUSES, "ALL"];
    const onlyFromData = qc.filters.onlyIds !== null;

    const emptyMessage = qc.samples.length === 0
        ? "No sample has been imported in this project yet."
        : "No sample matches these filters.";

    return (
        <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                The QC graphs of the samples of this project and their visual quality control. A validated sample can be sent
                to EcoTaxa and exported. A rejected sample is to be redone in Zooprocess or UVPapp, then imported again.
            </Typography>

            {onlyFromData && (
                <Alert
                    severity="info"
                    sx={{ mb: 2 }}
                    action={<Button color="inherit" size="small" onClick={qc.clearDataSelection} sx={{ fontWeight: 'bold' }}>SHOW ALL SAMPLES</Button>}
                >
                    Showing the {qc.filters.onlyIds?.size} {plural(qc.filters.onlyIds?.size ?? 0, "sample", "samples")} selected in the Data tab.
                </Alert>
            )}

            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, mb: 2 }}>
                <ToggleButtonGroup
                    exclusive
                    size="small"
                    value={qc.filters.status}
                    onChange={(_event, value: QcStatusFilter | null) => { if (value !== null) qc.setStatusFilter(value); }}
                    aria-label="Visual QC status"
                >
                    {statusFilters.map((status) => (
                        <ToggleButton key={status} value={status} sx={{ fontWeight: 'bold', px: 2 }}>
                            {status === "ALL" ? "All" : QC_STATUS_DISPLAY[status].label} ({qc.statusCounts[status]})
                        </ToggleButton>
                    ))}
                </ToggleButtonGroup>
                <TextField
                    size="small"
                    label="Search a sample"
                    value={qc.filters.search}
                    onChange={(event) => qc.setSearch(event.target.value)}
                    sx={{ minWidth: 240 }}
                />
                {canChangeStatus && showList && (
                    <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        {qc.batchProgress && (
                            <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                Validating… {qc.batchProgress.done} of {qc.batchProgress.total}
                            </Typography>
                        )}
                        <Tooltip title={toValidate === 0 ? "Scroll through the graphs of pending samples: the ones you have gone through can then be validated together." : "The pending samples whose graphs you have gone through during this visit."}>
                            <span>
                                <Button
                                    color="success"
                                    onClick={() => void qc.validateReviewed()}
                                    disabled={toValidate === 0 || qc.batchProgress !== null}
                                    sx={{ fontWeight: 'bold' }}
                                >
                                    VALIDATE {toValidate > 0 ? `${toValidate} ` : ""}REVIEWED
                                </Button>
                            </span>
                        </Tooltip>
                    </Box>
                )}
            </Box>

            {qc.isLoading && (
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
                    <CircularProgress aria-label="Loading the samples" />
                </Box>
            )}
            {!qc.isLoading && qc.loadError !== null && (
                <Alert
                    severity="error"
                    action={<Button color="inherit" size="small" onClick={() => void qc.reload()} sx={{ fontWeight: 'bold' }}>RETRY</Button>}
                >
                    {qc.loadError}
                </Alert>
            )}
            {!qc.isLoading && qc.loadError === null && total === 0 && (
                <Typography variant="body1" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>{emptyMessage}</Typography>
            )}

            {showList && (
                <ThemeProvider theme={qcPanelTheme}>
                    {/* No top padding on the panel: the bar of the page controls sticks to its very top. No
                        scroll anchoring either: qcCardWindow keeps the card being read in place itself. */}
                    <Box
                        ref={scrollRef}
                        onScroll={onScroll}
                        data-testid="qc-panel"
                        sx={{
                            height: QC_PANEL_HEIGHT, overflowY: 'auto', overflowAnchor: 'none',
                            backgroundColor: 'grey.50', border: '1px solid', borderColor: 'divider', borderRadius: 2, px: { xs: 1.5, md: 3 },
                        }}
                    >
                        <Box ref={contentRef}>
                            <Box
                                ref={headerRef}
                                // Always there, as the top edge of what shows under it; empty and flat for a short list.
                                sx={{
                                    position: 'sticky', top: 0, zIndex: 2, backgroundColor: 'grey.50',
                                    display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 2, rowGap: 1,
                                    ...(showPageControls ? { py: 1.5, mb: 1.5, borderBottom: '1px solid', borderColor: 'divider' } : { pt: 2 }),
                                }}
                            >
                                {showPageSize && (
                                    <FormControl size="small" sx={{ minWidth: 180 }}>
                                        <InputLabel id={pageSizeLabelId}>Samples per page</InputLabel>
                                        <Select<QcPageSize> labelId={pageSizeLabelId} label="Samples per page" value={queue.pageSize} onChange={changePageSize}>
                                            {QC_PAGE_SIZE_OPTIONS.map((option) => (
                                                <MenuItem key={option} value={option}>{option === "all" ? "All" : option}</MenuItem>
                                            ))}
                                        </Select>
                                    </FormControl>
                                )}
                                {paginated && firstIndex >= 0 && (
                                    <Typography variant="subtitle1" fontWeight="bold" sx={{ minWidth: `${pageLineWidth}ch` }}>
                                        {pageLine(queue.page + 1, firstIndex + 1, firstIndex + queue.pageNames.length)}
                                    </Typography>
                                )}
                                {paginated && <Box sx={{ ml: 'auto' }}>{pagination("top")}</Box>}
                            </Box>

                            {/* Only the wrappers: the measurements walk its children in list order. */}
                            <div ref={listRef}>
                                {queue.pageNames.map((name) => {
                                    const sample = qc.byName.get(name);
                                    if (!sample) return null;
                                    return (
                                        <ProjectQcItem
                                            key={name}
                                            projectId={projectId}
                                            sample={sample}
                                            state={queue.samples[name]}
                                            reviewed={queue.reviewedNames.has(name)}
                                            busy={qc.busyNames.has(name)}
                                            canChangeStatus={canChangeStatus}
                                            canDelete={canDelete}
                                            store={store}
                                            {...actions}
                                        />
                                    );
                                })}
                            </div>

                            {paginated && (
                                <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2, mb: 3 }}>
                                    {pagination("bottom")}
                                </Box>
                            )}
                        </Box>
                    </Box>
                </ThemeProvider>
            )}

            <Dialog open={rejecting !== null} onClose={() => setRejecting(null)} maxWidth="sm" fullWidth>
                <DialogTitle>Reject "{rejecting}"</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        A rejected sample is to be redone in Zooprocess or UVPapp, then imported again. Say what is wrong,
                        for whoever picks it up (the image selection, the descent filter…).
                    </Typography>
                    <TextField
                        autoFocus
                        fullWidth
                        multiline
                        minRows={3}
                        required
                        label="Reason"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                    />
                </DialogContent>
                <DialogActions sx={{ p: 3 }}>
                    <Button onClick={() => setRejecting(null)} sx={{ fontWeight: 'bold' }}>CANCEL</Button>
                    <Button onClick={confirmReject} color="error" disabled={reason.trim() === ""} sx={{ fontWeight: 'bold' }}>REJECT</Button>
                </DialogActions>
            </Dialog>

            <Snackbar open={qc.snackbar.open} autoHideDuration={6000} onClose={qc.closeSnackbar} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
                <Alert onClose={qc.closeSnackbar} severity={qc.snackbar.severity} variant="filled" sx={{ width: "100%" }}>
                    {qc.snackbar.message}
                </Alert>
            </Snackbar>
        </Box>
    );
};
