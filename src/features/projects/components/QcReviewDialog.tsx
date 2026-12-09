import React from "react";
import {
    Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel,
    LinearProgress, MenuItem, Pagination, Select, Typography, type SelectChangeEvent,
} from "@mui/material";
import { ThemeProvider } from "@mui/material/styles";

import { createEcopartTheme } from "@/theme";
import { confirmDialog } from "@/shared/confirm/confirm.store";
import {
    QC_PAGE_SIZE_OPTIONS, qcSamplesToValidate,
    type QcImportValidation, type QcPageSize, type QcSampleState,
} from "../utils/qcReview";
import { useQcCardWindow } from "./qcCardWindow";
import { QcReviewItem } from "./QcReviewItem";

/**
 * The QC modal is a dense read-at-a-glance screen (four graphs plus their metadata per sample), so
 * all of its text runs 20% larger than the rest of the app. Built once at module level rather than
 * per render, and applied to the whole dialog, charts included: their axis and tick labels come from
 * the theme's `body1`/`caption`.
 */
const qcModalTheme = createEcopartTheme(1.2);

/** A shorter list is reviewed whole: no page size to choose. */
const QC_PAGE_SIZE_SELECTOR_MIN_SAMPLES = 6;

/** Names listed in the introduction before "and N more". */
const QC_NAMES_SHOWN = 20;

interface QcReviewDialogProps {
    open: boolean;
    onClose: () => void;
    /** The names that will be imported, every page together. */
    sampleNames: string[];
    /** Preview state per sample; a name absent from the map has not been asked for yet. */
    samples: Record<string, QcSampleState>;
    /** Page on screen (0-based) and number of pages of the review. */
    page: number;
    pageCount: number;
    /** The samples of the page on screen. With pageSize "all": every sample, pageCount 1. */
    pageNames: string[];
    onPageChange: (page: number) => void;
    pageSize: QcPageSize;
    onPageSizeChange: (size: QcPageSize) => void;
    /** Samples already reviewed: settled, with the bottom edge of their card seen on screen. */
    reviewedNames: ReadonlySet<string>;
    onSamplesReviewed: (names: string[]) => void;
    /** The samples whose cards show on screen, in list order: the hook computes them first. */
    onVisibleSamplesChange: (names: string[]) => void;
    isImporting: boolean;
    onRemoveSample: (sampleName: string) => void;
    /** RETRY on a sample whose graphs could not be computed. */
    onRetrySample: (sampleName: string) => void;
    /** Samples the operator chose to import as pending: no import validates them. */
    keptPendingNames: ReadonlySet<string>;
    /** KEEP PENDING on a card, and its UNDO. */
    onKeepSamplePending: (sampleName: string, keep: boolean) => void;
    /** Import, with the reviewed samples, every sample or no sample marked VALIDATED. */
    onImport: (validation: QcImportValidation) => void;
}

const plural = (count: number, singular: string, several: string) => (count === 1 ? singular : several);

interface QcImportCounts {
    total: number;
    /** Reviewed, or kept pending: the samples the operator has dealt with. */
    reviewed: number;
    /** What the import of the reviewed samples validates. */
    validated: number;
    keptPending: number;
}

/** What the confirmation says when some samples have not been reviewed. */
const importConfirmation = (validation: QcImportValidation, { total, reviewed, validated, keptPending }: QcImportCounts) => {
    const unreviewed = total - reviewed;
    const notReviewed = `${unreviewed} of ${total} ${plural(total, "sample", "samples")} ${plural(unreviewed, "has", "have")} not been reviewed.`;
    const keptStayPending = keptPending > 0
        ? ` The ${keptPending} ${plural(keptPending, "sample", "samples")} you kept pending ${plural(keptPending, "stays", "stay")} pending.`
        : "";

    if (validation === "reviewed") {
        const one = unreviewed === 1;
        // Reviewed, but only an error was on screen: nothing to validate, they go pending too.
        const reviewedWithoutGraphs = reviewed - validated - keptPending;
        return {
            confirmLabel: "IMPORT",
            message: `${notReviewed} ${one ? "It" : "They"} will be imported as pending: ${one ? "its" : "their"} visual quality control can be done later, in the Quality checks tab of ${one ? "the" : "each"} sample. `
                + `The ${validated} reviewed ${plural(validated, "sample", "samples")} will be imported as validated.`
                + (reviewedWithoutGraphs > 0
                    ? ` ${reviewedWithoutGraphs} reviewed ${plural(reviewedWithoutGraphs, "sample has", "samples have")} no QC graphs and will be imported as pending too.`
                    : "")
                + keptStayPending,
        };
    }
    if (validation === "all") {
        return {
            confirmLabel: keptPending > 0 ? "VALIDATE THE OTHERS AND IMPORT" : "VALIDATE ALL AND IMPORT",
            message: `${notReviewed} ${keptPending > 0 ? "This import" : "IMPORT & VALIDATE ALL"} marks every ${keptPending > 0 ? "other " : ""}sample as validated, including ${unreviewed === 1 ? "the one" : "those"} whose graphs you have not looked at.${keptStayPending}`,
        };
    }
    return {
        confirmLabel: "IMPORT AS PENDING",
        message: total === 1
            ? `${notReviewed} The sample will be imported as pending: its visual quality control can be done later, in its Quality checks tab.`
            : `${notReviewed} All ${total} samples will be imported as pending: their visual quality control can be done later, in the Quality checks tab of each sample.`,
    };
};

interface QcImportAction {
    validation: QcImportValidation;
    label: string;
    color: "success" | "info" | "primary";
    disabled: boolean;
}

/**
 * Pre-import visual quality control: the QC graphs of every sample about to be imported, reviewed
 * before the import is committed.
 *
 * A long list is reviewed page by page, at the page size the operator picks ("All" for one continuous
 * list), while the list of samples to import stays one list for every page: removing a sample on any
 * page removes it from the import. Only the cards in or near the visible area are mounted
 * ({@link useQcCardWindow}), so that hundreds of samples on one page stay fluid; the dialog reports
 * the ones on screen so that their graphs are computed first.
 *
 * A sample counts as reviewed once the bottom edge of its card has been on screen while its result
 * was displayed. The review does not lock the import: the footer counts the reviewed samples, offers
 * the imports that fit (the reviewed ones validated and the others pending, every sample validated,
 * every sample pending), and asks for a confirmation while some samples have not been reviewed.
 */
export const QcReviewDialog: React.FC<QcReviewDialogProps> = ({
    open,
    onClose,
    sampleNames,
    samples,
    page,
    pageCount,
    pageNames,
    onPageChange,
    pageSize,
    onPageSizeChange,
    reviewedNames,
    onSamplesReviewed,
    onVisibleSamplesChange,
    isImporting,
    onRemoveSample,
    onRetrySample,
    keptPendingNames,
    onKeepSamplePending,
    onImport,
}) => {
    const { scrollRef, contentRef, listRef, headerRef, onScroll, store } = useQcCardWindow({
        open, page, pageSize, pageNames, samples, reviewedNames, onSamplesReviewed, onVisibleSamplesChange,
    });

    // The cards are memoised: they get callbacks that never change, which call the latest props.
    const sampleActions = React.useRef({ onRemoveSample, onRetrySample, onKeepSamplePending });
    React.useLayoutEffect(() => { sampleActions.current = { onRemoveSample, onRetrySample, onKeepSamplePending }; });
    const removeSample = React.useCallback((name: string) => sampleActions.current.onRemoveSample(name), []);
    const retrySample = React.useCallback((name: string) => sampleActions.current.onRetrySample(name), []);
    const keepSamplePending = React.useCallback((name: string, keep: boolean) => sampleActions.current.onKeepSamplePending(name, keep), []);

    const [showAllNames, setShowAllNames] = React.useState(false);
    const pageSizeLabelId = React.useId();
    const progressLabelId = React.useId();

    const total = sampleNames.length;
    // A sample kept pending has been dealt with, whether or not the end of its card was on screen.
    const reviewedCount = sampleNames.filter((name) => reviewedNames.has(name) || keptPendingNames.has(name)).length;
    const keptPendingCount = sampleNames.filter((name) => keptPendingNames.has(name)).length;
    const validatedCount = qcSamplesToValidate("reviewed", sampleNames, samples, reviewedNames, keptPendingNames).length;
    const validatedByAllCount = qcSamplesToValidate("all", sampleNames, samples, reviewedNames, keptPendingNames).length;
    const withoutGraphs = sampleNames.filter((name) => samples[name]?.status === "error").length;
    const notImportable = sampleNames.filter((name) => samples[name]?.status === "notImportable");

    // A not importable sample would fail the whole backend import.
    const importDisabled = total === 0 || isImporting || notImportable.length > 0;
    // Validating certifies the graphs were seen: impossible when some of them could not be computed.
    // Those samples can still be imported as pending, or removed.
    const validateDisabled = importDisabled || withoutGraphs > 0;

    const validateAction = (label: string): QcImportAction => ({ validation: "all", label, color: "success", disabled: validateDisabled });
    const pendingAction: QcImportAction = { validation: "none", label: "IMPORT & PENDING", color: "info", disabled: importDisabled };
    const importActions: QcImportAction[] =
        total > 0 && validatedCount === total ? [validateAction("IMPORT & VALIDATE"), pendingAction]
            : validatedCount === 0 ? [pendingAction]
                : [
                    {
                        validation: "reviewed",
                        label: `IMPORT : ${validatedCount} VALIDATED, ${total - validatedCount} PENDING`,
                        color: "primary",
                        disabled: importDisabled,
                    },
                    // Not when it would do the same as the button before it. Its label says what it leaves
                    // pending: "validate all" would be false once a sample is kept pending.
                    ...(validatedByAllCount > validatedCount
                        ? [validateAction(keptPendingCount > 0 ? `IMPORT & VALIDATE ALL EXCEPT ${keptPendingCount} KEPT PENDING` : "IMPORT & VALIDATE ALL")]
                        : []),
                    pendingAction,
                ];

    const requestImport = async (validation: QcImportValidation) => {
        if (reviewedCount < total) {
            const { message, confirmLabel } = importConfirmation(validation, { total, reviewed: reviewedCount, validated: validatedCount, keptPending: keptPendingCount });
            const confirmed = await confirmDialog({
                title: "Not every sample has been reviewed",
                message,
                confirmLabel,
                cancelLabel: "KEEP REVIEWING",
                severity: validation === "all" ? "warning" : "primary",
            });
            if (!confirmed) return;
        }
        onImport(validation);
    };

    const hiddenNames = showAllNames ? 0 : Math.max(0, total - QC_NAMES_SHOWN);
    const shownNames = hiddenNames > 0 ? sampleNames.slice(0, QC_NAMES_SHOWN) : sampleNames;

    const firstIndex = pageNames.length > 0 ? sampleNames.indexOf(pageNames[0]) : -1;
    const pageLine = (shown: number, first: number, last: number) =>
        `Page ${shown} of ${pageCount}, samples ${first} to ${last} of ${total}`;
    const pageLineWidth = pageLine(pageCount, total, total).length;
    const showPageSize = total >= QC_PAGE_SIZE_SELECTOR_MIN_SAMPLES;
    const paginated = pageCount > 1;

    const changePageSize = (event: SelectChangeEvent<QcPageSize>) => {
        const size = QC_PAGE_SIZE_OPTIONS.find((option) => String(option) === String(event.target.value));
        if (size !== undefined) onPageSizeChange(size);
    };

    const pagination = (position: "top" | "bottom") => (
        <Pagination
            count={pageCount}
            page={page + 1}
            onChange={(_event, value) => onPageChange(value - 1)}
            color="primary"
            aria-label={`QC review pages, ${position}`}
        />
    );

    return (
        <ThemeProvider theme={qcModalTheme}>
            {/* No onClose: Escape or a click outside would drop a review that takes a long time to
                redo (the graphs are computed again, the reviewed samples forgotten). Only CANCEL IMPORT closes. */}
            <Dialog open={open} maxWidth="lg" fullWidth scroll="paper">
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    {/* component="span": DialogTitle renders an <h2>, so a nested heading (variant="h5"
                        defaults to <h5>) would be invalid HTML. */}
                    <Typography component="span" variant="h5" fontWeight="bold">Visual quality control and import</Typography>
                </DialogTitle>
                {/* No top padding on the scroll container: the bar of the page controls sticks to its
                    very top, with nothing of the cards showing above it (the padding is on the content).
                    No scroll anchoring either: the dialog keeps the card being read in place itself
                    (keepInPlace in qcCardWindow), and the two would add up. */}
                <DialogContent
                    dividers
                    ref={scrollRef}
                    onScroll={onScroll}
                    sx={{ backgroundColor: 'grey.50', pt: 0, overflowAnchor: 'none' }}
                >
                    {/* Observed for size changes: the charts mount after their card, and the names
                        list can be expanded, both moving the cards below. */}
                    <Box ref={contentRef} sx={{ pt: 2 }}>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                            Please review the graphs of every sample below, then import them as validated. If the image
                            selection or the descending filter does not look right, cancel this import, go back to
                            Zooprocess or UVPapp to run the procedure again, and import the samples afterwards.
                        </Typography>

                        <Typography variant="body1" sx={{ mb: 4 }}>
                            You are about to import <strong>{total}</strong> {plural(total, "sample", "samples")} : <strong>{shownNames.join(", ")}</strong>
                            {hiddenNames > 0 && ` and ${hiddenNames} more`}
                            {total > QC_NAMES_SHOWN && (
                                <Button size="small" onClick={() => setShowAllNames((shown) => !shown)} sx={{ ml: 1, fontWeight: 'bold' }}>
                                    {showAllNames ? "SHOW LESS" : "SHOW ALL"}
                                </Button>
                            )}
                        </Typography>

                        {/* Sticks to the top while the cards scroll under it: in a long page, or in
                            "All", the page size and the pages stay one click away from any card. */}
                        {(showPageSize || paginated) && (
                            <Box
                                ref={headerRef}
                                sx={{
                                    position: 'sticky', top: 0, zIndex: 2, backgroundColor: 'grey.50',
                                    display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 2, rowGap: 1,
                                    py: 1.5, mb: 1.5, borderBottom: '1px solid', borderColor: 'divider',
                                }}
                            >
                                {showPageSize && (
                                    <FormControl size="small" sx={{ minWidth: 180 }}>
                                        <InputLabel id={pageSizeLabelId}>Samples per page</InputLabel>
                                        <Select<QcPageSize>
                                            labelId={pageSizeLabelId}
                                            label="Samples per page"
                                            value={pageSize}
                                            onChange={changePageSize}
                                        >
                                            {QC_PAGE_SIZE_OPTIONS.map((option) => (
                                                <MenuItem key={option} value={option}>{option === "all" ? "All" : option}</MenuItem>
                                            ))}
                                        </Select>
                                    </FormControl>
                                )}
                                {paginated && firstIndex >= 0 && (
                                    // As wide on every page: a line that grows with its numbers would push
                                    // the pagination to the next row, away from under the pointer.
                                    <Typography variant="subtitle1" fontWeight="bold" sx={{ minWidth: `${pageLineWidth}ch` }}>
                                        {pageLine(page + 1, firstIndex + 1, firstIndex + pageNames.length)}
                                    </Typography>
                                )}
                                {paginated && <Box sx={{ ml: 'auto' }}>{pagination("top")}</Box>}
                            </Box>
                        )}

                        {/* Only the wrappers: the measurements walk its children in list order. */}
                        <div ref={listRef}>
                            {pageNames.map((name) => (
                                <QcReviewItem
                                    key={name}
                                    name={name}
                                    state={samples[name]}
                                    reviewed={reviewedNames.has(name)}
                                    keptPending={keptPendingNames.has(name)}
                                    removeDisabled={isImporting}
                                    store={store}
                                    onRemove={removeSample}
                                    onRetry={retrySample}
                                    onKeepPending={keepSamplePending}
                                />
                            ))}
                        </div>

                        {paginated && (
                            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
                                {pagination("bottom")}
                            </Box>
                        )}
                    </Box>
                </DialogContent>
                <DialogActions disableSpacing sx={{ p: 3, gap: 1, flexWrap: 'wrap' }}>
                    {/* On its own row: beside the buttons, the footer went from one row to two and back as
                        the counts of the mixed button changed width, moving the graphs with it. */}
                    <Box sx={{ flex: '1 1 100%', minWidth: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
                        <Typography id={progressLabelId} variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {reviewedCount} of {total} {plural(total, "sample", "samples")} reviewed
                        </Typography>
                        <LinearProgress
                            variant="determinate"
                            value={total > 0 ? (reviewedCount / total) * 100 : 0}
                            aria-labelledby={progressLabelId}
                            sx={{ flex: '1 1 160px', maxWidth: 320 }}
                        />
                        {notImportable.length > 0 ? (
                            <Typography variant="caption" color="error" sx={{ flexBasis: '100%' }}>
                                Remove the non-importable sample{notImportable.length > 1 ? 's' : ''} ({notImportable.join(", ")}) to continue.
                            </Typography>
                        ) : withoutGraphs > 0 && (
                            <Typography variant="caption" color="text.secondary" sx={{ flexBasis: '100%' }}>
                                {withoutGraphs} sample{withoutGraphs > 1 ? 's have' : ' has'} no QC graphs: import as pending, or remove {withoutGraphs > 1 ? 'them' : 'it'} to validate.
                            </Typography>
                        )}
                    </Box>
                    {importActions.map((action) => (
                        <Button
                            key={action.validation}
                            onClick={() => void requestImport(action.validation)}
                            disabled={action.disabled}
                            variant="text"
                            color={action.color}
                            sx={{ fontWeight: 'bold' }}
                        >
                            {action.label}
                        </Button>
                    ))}
                    <Button onClick={onClose} color="error" sx={{ fontWeight: 'bold' }}>
                        CANCEL IMPORT
                    </Button>
                </DialogActions>
            </Dialog>
        </ThemeProvider>
    );
};
