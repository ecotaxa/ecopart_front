import React from "react";
import {
    Alert, AlertTitle, Box, Button, CircularProgress,
    Dialog, DialogActions, DialogContent, DialogTitle, Pagination, Typography,
} from "@mui/material";
import { ThemeProvider } from "@mui/material/styles";

import { createEcopartTheme, ecotaxaColors } from "@/theme";
import { getQcPageSize, isQcSampleSettled, type QcSampleState } from "../hooks/useProjectImportTab";
import { QcSampleCard } from "./QcSampleCard";

/**
 * The QC modal is a dense read-at-a-glance screen (four graphs plus their metadata per sample), so
 * all of its text runs 20% larger than the rest of the app. Built once at module level rather than
 * per render, and applied to the whole dialog — including the charts, whose axis and tick labels
 * come from the theme's `body1`/`caption`.
 */
const qcModalTheme = createEcopartTheme(1.2);

/**
 * Slack (px) left between the scroll position and the bottom of the QC dialog for the review to
 * count as complete — sub-pixel rounding and the last card's margin would otherwise make the exact
 * bottom unreachable.
 */
const QC_SCROLL_BOTTOM_TOLERANCE_PX = 24;

interface QcReviewDialogProps {
    open: boolean;
    onClose: () => void;
    /** The names that will actually be imported, every page together (drives the subtitle and the import). */
    sampleNames: string[];
    /** Preview state per sample; a name absent from the map has not been requested yet. */
    samples: Record<string, QcSampleState>;
    /** Page on screen (0-based) and number of pages of the review. */
    page: number;
    pageCount: number;
    /** The samples of the page on screen. */
    pageNames: string[];
    onPageChange: (page: number) => void;
    /** Samples already scrolled through: the import waits for every one of them. */
    reviewedNames: ReadonlySet<string>;
    /** Called with the settled samples of the page on screen once its bottom has been reached. */
    onSamplesReviewed: (names: string[]) => void;
    isImporting: boolean;
    onRemoveSample: (sampleName: string) => void;
    /** RETRY on a sample whose graphs could not be computed. */
    onRetrySample: (sampleName: string) => void;
    /** IMPORT & VALIDATE: import and mark every remaining sample VALIDATED. */
    onImportValidated: () => void;
    /** IMPORT & PENDING: import and leave them PENDING. */
    onImportPending: () => void;
}

/** Header of the frameless cards (loading, error, not importable): the name and REMOVE FROM IMPORT. */
const CardHeader: React.FC<{ name: string; color?: string; onRemove: () => void; removeDisabled: boolean }> = ({ name, color, onRemove, removeDisabled }) => (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="subtitle2" fontWeight="bold" color={color}>Sample : {name}</Typography>
        <Button onClick={onRemove} disabled={removeDisabled} color="error" sx={{ fontWeight: 'bold' }} size="small">
            REMOVE FROM IMPORT
        </Button>
    </Box>
);

/**
 * Pre-import visual quality control: the QC graphs of every sample about to be
 * imported, reviewed before the import is committed as validated or pending.
 *
 * A long import list is reviewed page by page ({@link getQcPageSize} samples per
 * page, `VITE_QC_PAGE_SIZE`): the graphs of a page are computed when it is shown (the next page is
 * prepared meanwhile), while the list of samples to import stays one list for
 * every page — removing a sample on any page removes it from the import.
 *
 * It is a *review* screen: the import actions stay locked until the operator
 * has scrolled to the bottom of every page once its samples are computed. A
 * sample counts as reviewed for good once seen (going back to a page or
 * removing a sample does not re-lock it); a new review starts from scratch.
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
    reviewedNames,
    onSamplesReviewed,
    isImporting,
    onRemoveSample,
    onRetrySample,
    onImportValidated,
    onImportPending,
}) => {
    const scrollRef = React.useRef<HTMLDivElement | null>(null);
    const contentRef = React.useRef<HTMLDivElement | null>(null);

    // Only the samples whose result is on screen can be reviewed: a card still computing can't.
    // Joined into a string so the callback below only changes when that set of names does, not on
    // every response for another page.
    const settledPageKey = pageNames.filter((name) => isQcSampleSettled(samples[name])).join("\n");

    const updateScrollState = React.useCallback(() => {
        const el = scrollRef.current;
        if (!el || settledPageKey === "") return;
        // Content that fits without a scrollbar satisfies this immediately: there is nothing left to
        // scroll to, so nothing left to review.
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= QC_SCROLL_BOTTOM_TOLERANCE_PX;
        if (atBottom) onSamplesReviewed(settledPageKey.split("\n"));
    }, [settledPageKey, onSamplesReviewed]);

    // A new page starts at its top.
    React.useEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }, [page]);

    React.useEffect(() => {
        if (!open) return;
        // The charts mount asynchronously (MUI X measures its container first), so the content keeps
        // growing after this effect runs: watch it and re-evaluate instead of measuring only once.
        updateScrollState();
        const content = contentRef.current;
        if (!content || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(updateScrollState);
        observer.observe(content);
        return () => observer.disconnect();
    }, [open, page, updateScrollState]);

    const notImportable = sampleNames.filter((name) => samples[name]?.status === "notImportable");
    const reviewedCount = sampleNames.filter((name) => reviewedNames.has(name)).length;
    const fullyReviewed = sampleNames.length > 0 && reviewedCount === sampleNames.length;
    const withoutGraphs = sampleNames.filter((name) => samples[name]?.status === "error").length;

    // Import is blocked while nothing is selected, an import is in flight, any sample in the working
    // set is not importable (it would fail the whole backend import), or some samples have not been
    // scrolled through yet — on any page.
    const importActionsDisabled = sampleNames.length === 0 || isImporting || notImportable.length > 0 || !fullyReviewed;
    // Validating certifies the graphs were seen: impossible when some of them could not be computed.
    // Those samples can still be imported as pending, or removed.
    const validateDisabled = importActionsDisabled || withoutGraphs > 0;

    const pageSize = getQcPageSize();
    const firstShown = page * pageSize + 1;
    const lastShown = page * pageSize + pageNames.length;

    return (
        <ThemeProvider theme={qcModalTheme}>
            <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth scroll="paper">
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    {/* component="span": DialogTitle renders an <h2>, so a nested heading (variant="h5"
                        defaults to <h5>) would be invalid HTML. */}
                    <Typography component="span" variant="h5" fontWeight="bold">Visual quality control and import</Typography>
                </DialogTitle>
                <DialogContent
                    dividers
                    ref={scrollRef}
                    onScroll={updateScrollState}
                    sx={{ backgroundColor: 'grey.50' }}
                >
                    {/* Wrapper measured by the ResizeObserver above: its height is what grows as the
                        charts mount, and what decides whether the dialog is scrollable at all. */}
                    <Box ref={contentRef}>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                            Please review the graphs of every sample below, then import them as validated. If the image
                            selection or the descending filter does not look right, cancel this import, go back to
                            Zooprocess or UVPapp to run the procedure again, and import the samples afterwards.
                        </Typography>

                        <Typography variant="body1" sx={{ mb: 4 }}>
                            You are about to import <strong>{sampleNames.length}</strong> {sampleNames.length === 1 ? "sample" : "samples"} : <strong>{sampleNames.join(", ")}</strong>
                        </Typography>

                        {pageCount > 1 && (
                            <Typography variant="subtitle1" fontWeight="bold" sx={{ mb: 2 }}>
                                Page {page + 1} of {pageCount} — samples {firstShown} to {lastShown} of {sampleNames.length}
                            </Typography>
                        )}

                        {pageNames.map((name) => {
                            const state = samples[name];
                            if (state?.status === "done") {
                                return (
                                    <QcSampleCard
                                        key={name}
                                        sample={state.graphs}
                                        onRemove={onRemoveSample}
                                        removeDisabled={isImporting}
                                    />
                                );
                            }
                            if (state?.status === "notImportable") {
                                // No QC graphs: red border and a REMOVE button, since it blocks the import.
                                return (
                                    <Box key={name} sx={{ backgroundColor: ecotaxaColors.danger[50], p: 3, borderRadius: 1, border: '2px solid', borderColor: 'error.main', mb: 3 }}>
                                        <CardHeader name={name} color="error.main" onRemove={() => onRemoveSample(name)} removeDisabled={isImporting} />
                                        <Alert severity="error">
                                            This sample is not importable, so no QC preview could be generated. Remove it from the import to continue.
                                        </Alert>
                                    </Box>
                                );
                            }
                            if (state?.status === "error") {
                                return (
                                    <Box key={name} sx={{ backgroundColor: 'background.paper', p: 3, borderRadius: 1, border: '1px solid', borderColor: 'warning.main', mb: 3 }}>
                                        <CardHeader name={name} onRemove={() => onRemoveSample(name)} removeDisabled={isImporting} />
                                        <Alert
                                            severity="warning"
                                            action={<Button color="inherit" size="small" onClick={() => onRetrySample(name)} sx={{ fontWeight: 'bold' }}>RETRY</Button>}
                                        >
                                            <AlertTitle>QC graphs unavailable</AlertTitle>
                                            {state.message}
                                            <Typography variant="body2" sx={{ mt: 1 }}>
                                                This sample can still be imported, but without the visual quality control — import it
                                                as pending if you want to review it later.
                                            </Typography>
                                        </Alert>
                                    </Box>
                                );
                            }
                            // Requested (or about to be): its graphs are being computed on the server.
                            return (
                                <Box key={name} sx={{ backgroundColor: 'background.paper', p: 3, borderRadius: 1, border: '1px solid', borderColor: 'divider', mb: 3 }}>
                                    <CardHeader name={name} onRemove={() => onRemoveSample(name)} removeDisabled={isImporting} />
                                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', py: 4, gap: 2 }}>
                                        <CircularProgress size={28} />
                                        <Typography variant="body2" color="text.secondary">Computing QC graphs…</Typography>
                                    </Box>
                                </Box>
                            );
                        })}

                        {pageCount > 1 && (
                            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
                                <Pagination
                                    count={pageCount}
                                    page={page + 1}
                                    onChange={(_event, value) => onPageChange(value - 1)}
                                    color="primary"
                                    aria-label="QC review pages"
                                />
                            </Box>
                        )}
                    </Box>
                </DialogContent>
                <DialogActions sx={{ p: 3 }}>
                    {notImportable.length > 0 ? (
                        <Typography variant="caption" color="error" sx={{ mr: 'auto' }}>
                            Remove the non-importable sample{notImportable.length > 1 ? 's' : ''} ({notImportable.join(", ")}) to continue.
                        </Typography>
                    ) : !fullyReviewed ? (
                        // Explains the disabled import buttons: without it the operator has no way to
                        // know the review gate exists.
                        <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>
                            {pageCount > 1
                                ? `Scroll down through the graphs of every page to enable the import (${reviewedCount} of ${sampleNames.length} samples reviewed).`
                                : "Scroll down through every graph to enable the import."}
                        </Typography>
                    ) : withoutGraphs > 0 && (
                        <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>
                            {withoutGraphs} sample{withoutGraphs > 1 ? 's have' : ' has'} no QC graphs: import as pending, or remove {withoutGraphs > 1 ? 'them' : 'it'} to validate.
                        </Typography>
                    )}
                    <Button
                        onClick={onImportValidated}
                        disabled={validateDisabled}
                        variant="text"
                        color="success"
                        sx={{ fontWeight: 'bold' }}
                    >
                        IMPORT &amp; VALIDATE
                    </Button>
                    <Button
                        onClick={onImportPending}
                        disabled={importActionsDisabled}
                        variant="text"
                        color="info"
                        sx={{ fontWeight: 'bold' }}
                    >
                        IMPORT &amp; PENDING
                    </Button>
                    <Button onClick={onClose} color="error" sx={{ fontWeight: 'bold' }}>
                        CANCEL IMPORT
                    </Button>
                </DialogActions>
            </Dialog>
        </ThemeProvider>
    );
};
