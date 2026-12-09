import React from "react";
import {
    Alert, AlertTitle, Box, Button, CircularProgress,
    Dialog, DialogActions, DialogContent, DialogTitle, Pagination, Typography,
} from "@mui/material";
import { ThemeProvider } from "@mui/material/styles";

import { createEcopartTheme } from "@/theme";
import {
    QC_VALIDATION_PAGE_SIZE, isQcBatchSampleSettled,
    type QcBatchSample, type QcBatchSampleState,
} from "../hooks/useQcBatchValidation";
import { QcSampleCard } from "./QcSampleCard";

/** Same 20% larger text as the pre-import QC review: four dense graphs per sample. */
const qcModalTheme = createEcopartTheme(1.2);

/** Slack (px) under which the bottom of the dialog counts as reached (sub-pixel rounding, last margin). */
const QC_SCROLL_BOTTOM_TOLERANCE_PX = 24;

const REMOVE_LABEL = "REMOVE FROM VALIDATION";

interface QcValidationDialogProps {
    open: boolean;
    onClose: () => void;
    /** Every sample of the review, all pages together. */
    samples: QcBatchSample[];
    /** Graphs per sample name; a name absent from the map has not been requested yet. */
    graphs: Record<string, QcBatchSampleState>;
    /** Page on screen (0-based), number of pages and the samples of the page on screen. */
    page: number;
    pageCount: number;
    pageSamples: QcBatchSample[];
    onPageChange: (page: number) => void;
    /** Samples already scrolled through: VALIDATE waits for every one of them. */
    reviewedNames: ReadonlySet<string>;
    /** Called with the settled samples of the page on screen once its bottom has been reached. */
    onSamplesReviewed: (names: string[]) => void;
    onRemoveSample: (sampleName: string) => void;
    onRetrySample: (sampleName: string) => void;
    isValidating: boolean;
    /** Samples handled so far by a running validation (progress). */
    validatedCount: number;
    onValidate: () => void;
}

const CardHeader: React.FC<{ name: string; onRemove: () => void; removeDisabled: boolean }> = ({ name, onRemove, removeDisabled }) => (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="subtitle2" fontWeight="bold">Sample : {name}</Typography>
        <Button onClick={onRemove} disabled={removeDisabled} color="error" sx={{ fontWeight: 'bold' }} size="small">
            {REMOVE_LABEL}
        </Button>
    </Box>
);

/**
 * Visual quality control of samples already imported (typically with IMPORT & PENDING): the QC
 * graphs of the samples selected in the Data tab, reviewed page by page, then validated together.
 *
 * Same review gate as the pre-import QC review: VALIDATE stays locked until the operator has
 * scrolled to the bottom of every page once its graphs are computed, and a sample whose graphs
 * could not be computed can't be validated from here (remove it, or retry).
 */
export const QcValidationDialog: React.FC<QcValidationDialogProps> = ({
    open,
    onClose,
    samples,
    graphs,
    page,
    pageCount,
    pageSamples,
    onPageChange,
    reviewedNames,
    onSamplesReviewed,
    onRemoveSample,
    onRetrySample,
    isValidating,
    validatedCount,
    onValidate,
}) => {
    const scrollRef = React.useRef<HTMLDivElement | null>(null);
    const contentRef = React.useRef<HTMLDivElement | null>(null);

    // Only a card whose result is on screen can be reviewed. Joined into a string so the callback
    // below only changes when that set of names does, not on every response for another page.
    const settledPageKey = pageSamples
        .filter((sample) => isQcBatchSampleSettled(graphs[sample.sample_name]))
        .map((sample) => sample.sample_name)
        .join("\n");

    const updateScrollState = React.useCallback(() => {
        const el = scrollRef.current;
        if (!el || settledPageKey === "") return;
        // Content that fits without a scrollbar counts as reviewed at once: nothing left to scroll to.
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= QC_SCROLL_BOTTOM_TOLERANCE_PX;
        if (atBottom) onSamplesReviewed(settledPageKey.split("\n"));
    }, [settledPageKey, onSamplesReviewed]);

    // A new page starts at its top.
    React.useEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }, [page]);

    React.useEffect(() => {
        if (!open) return;
        // The charts mount asynchronously, so the content keeps growing: watch it.
        updateScrollState();
        const content = contentRef.current;
        if (!content || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(updateScrollState);
        observer.observe(content);
        return () => observer.disconnect();
    }, [open, page, updateScrollState]);

    const names = samples.map((sample) => sample.sample_name);
    const reviewedCount = names.filter((name) => reviewedNames.has(name)).length;
    const fullyReviewed = names.length > 0 && reviewedCount === names.length;
    const withoutGraphs = names.filter((name) => graphs[name]?.status === "error").length;
    // Validating certifies the graphs were seen: impossible for a sample whose graphs are missing.
    const validateDisabled = names.length === 0 || isValidating || !fullyReviewed || withoutGraphs > 0;

    const firstShown = page * QC_VALIDATION_PAGE_SIZE + 1;
    const lastShown = page * QC_VALIDATION_PAGE_SIZE + pageSamples.length;
    const plural = names.length === 1 ? "sample" : "samples";

    return (
        <ThemeProvider theme={qcModalTheme}>
            <Dialog open={open} onClose={isValidating ? undefined : onClose} maxWidth="lg" fullWidth scroll="paper">
                <DialogTitle>
                    {/* component="span": DialogTitle already renders a heading. */}
                    <Typography component="span" variant="h5" fontWeight="bold">Visual quality control</Typography>
                </DialogTitle>
                <DialogContent
                    dividers
                    ref={scrollRef}
                    onScroll={updateScrollState}
                    sx={{ backgroundColor: 'grey.50' }}
                >
                    <Box ref={contentRef}>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                            Please review the graphs of every sample below, then validate them. If the image selection
                            or the descending filter of a sample does not look right, remove it from the validation:
                            it stays pending, and can be imported again from the Import tab once the procedure has been
                            run again in Zooprocess or UVPapp.
                        </Typography>

                        <Typography variant="body1" sx={{ mb: 4 }}>
                            You are about to validate <strong>{names.length}</strong> {plural} : <strong>{names.join(", ")}</strong>
                        </Typography>

                        {pageCount > 1 && (
                            <Typography variant="subtitle1" fontWeight="bold" sx={{ mb: 2 }}>
                                Page {page + 1} of {pageCount} — samples {firstShown} to {lastShown} of {names.length}
                            </Typography>
                        )}

                        {pageSamples.map(({ sample_name: name }) => {
                            const state = graphs[name];
                            if (state?.status === "done") {
                                return (
                                    <QcSampleCard
                                        key={name}
                                        sample={state.graphs}
                                        onRemove={onRemoveSample}
                                        removeDisabled={isValidating}
                                        removeLabel={REMOVE_LABEL}
                                    />
                                );
                            }
                            if (state?.status === "error") {
                                return (
                                    <Box key={name} sx={{ backgroundColor: 'background.paper', p: 3, borderRadius: 1, border: '1px solid', borderColor: 'warning.main', mb: 3 }}>
                                        <CardHeader name={name} onRemove={() => onRemoveSample(name)} removeDisabled={isValidating} />
                                        <Alert
                                            severity="warning"
                                            action={<Button color="inherit" size="small" onClick={() => onRetrySample(name)} disabled={isValidating} sx={{ fontWeight: 'bold' }}>RETRY</Button>}
                                        >
                                            <AlertTitle>QC graphs unavailable</AlertTitle>
                                            {state.message}
                                            <Typography variant="body2" sx={{ mt: 1 }}>
                                                This sample can't be validated without its graphs: retry, or remove it from the validation.
                                            </Typography>
                                        </Alert>
                                    </Box>
                                );
                            }
                            return (
                                <Box key={name} sx={{ backgroundColor: 'background.paper', p: 3, borderRadius: 1, border: '1px solid', borderColor: 'divider', mb: 3 }}>
                                    <CardHeader name={name} onRemove={() => onRemoveSample(name)} removeDisabled={isValidating} />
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
                                    disabled={isValidating}
                                    color="primary"
                                    aria-label="QC validation pages"
                                />
                            </Box>
                        )}
                    </Box>
                </DialogContent>
                <DialogActions sx={{ p: 3 }}>
                    {isValidating ? (
                        <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>
                            Validating… {validatedCount} of {names.length} {plural} done.
                        </Typography>
                    ) : !fullyReviewed ? (
                        // Explains the disabled VALIDATE button.
                        <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>
                            {pageCount > 1
                                ? `Scroll down through the graphs of every page to enable the validation (${reviewedCount} of ${names.length} samples reviewed).`
                                : "Scroll down through every graph to enable the validation."}
                        </Typography>
                    ) : withoutGraphs > 0 && (
                        <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>
                            {withoutGraphs} sample{withoutGraphs > 1 ? 's have' : ' has'} no QC graphs: remove {withoutGraphs > 1 ? 'them' : 'it'} to validate the others.
                        </Typography>
                    )}
                    <Button
                        onClick={onValidate}
                        disabled={validateDisabled}
                        variant="text"
                        color="success"
                        sx={{ fontWeight: 'bold' }}
                    >
                        VALIDATE {names.length} {plural.toUpperCase()}
                    </Button>
                    <Button onClick={onClose} disabled={isValidating} color="error" sx={{ fontWeight: 'bold' }}>
                        CANCEL
                    </Button>
                </DialogActions>
            </Dialog>
        </ThemeProvider>
    );
};
