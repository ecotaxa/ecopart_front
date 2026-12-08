import React from "react";
import { Alert, AlertTitle, Box, Button, CircularProgress, Typography } from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import PauseCircleOutlineIcon from "@mui/icons-material/PauseCircleOutline";

import { ecotaxaColors } from "@/theme";
import type { QcSampleState } from "../utils/qcReview";
import { qcCardKind, type QcCardStore } from "./qcCardWindow";
import { QcSampleCard } from "./QcSampleCard";

/** Header of the frameless cards (loading, error, not importable): the name and REMOVE FROM IMPORT. */
const CardHeader: React.FC<{ name: string; color?: string; onRemove: () => void; removeDisabled: boolean }> = ({ name, color, onRemove, removeDisabled }) => (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="subtitle2" fontWeight="bold" color={color}>Sample : {name}</Typography>
        <Button onClick={onRemove} disabled={removeDisabled} color="error" sx={{ fontWeight: 'bold' }} size="small">
            REMOVE FROM IMPORT
        </Button>
    </Box>
);

interface QcCardBodyProps {
    name: string;
    state: QcSampleState | undefined;
    keptPending: boolean;
    removeDisabled: boolean;
    onRemove: (sampleName: string) => void;
    onRetry: (sampleName: string) => void;
    onKeepPending: (sampleName: string, keep: boolean) => void;
}

const QcCardBody: React.FC<QcCardBodyProps> = ({ name, state, keptPending, removeDisabled, onRemove, onRetry, onKeepPending }) => {
    if (state?.status === "done") {
        // Only a card with graphs has something to validate, so only it can be kept pending.
        return <QcSampleCard sample={state.graphs} onRemove={onRemove} removeDisabled={removeDisabled} keptPending={keptPending} onKeepPending={onKeepPending} />;
    }
    if (state?.status === "notImportable") {
        // No QC graphs: red border and a REMOVE button, since it blocks the import.
        return (
            <Box sx={{ backgroundColor: ecotaxaColors.danger[50], p: 3, borderRadius: 1, border: '2px solid', borderColor: 'error.main', mb: 3 }}>
                <CardHeader name={name} color="error.main" onRemove={() => onRemove(name)} removeDisabled={removeDisabled} />
                <Alert severity="error">
                    This sample is not importable, so no QC preview could be generated. Remove it from the import to continue.
                </Alert>
            </Box>
        );
    }
    if (state?.status === "error") {
        return (
            <Box sx={{ backgroundColor: 'background.paper', p: 3, borderRadius: 1, border: '1px solid', borderColor: 'warning.main', mb: 3 }}>
                <CardHeader name={name} onRemove={() => onRemove(name)} removeDisabled={removeDisabled} />
                <Alert
                    severity="warning"
                    action={<Button color="inherit" size="small" onClick={() => onRetry(name)} sx={{ fontWeight: 'bold' }}>RETRY</Button>}
                >
                    <AlertTitle>QC graphs unavailable</AlertTitle>
                    {state.message}
                    <Typography variant="body2" sx={{ mt: 1 }}>
                        This sample can still be imported, but without the visual quality control: import it
                        as pending if you want to review it later.
                    </Typography>
                </Alert>
            </Box>
        );
    }
    // Asked for: its graphs are being computed on the server. Not asked for yet: it waits, the server
    // computes one sample at a time. A fixed height for both (the 28 px spinner and its 32 px margins),
    // so that the cards below do not move when its turn comes.
    return (
        <Box sx={{ backgroundColor: 'background.paper', p: 3, borderRadius: 1, border: '1px solid', borderColor: 'divider', mb: 3 }}>
            <CardHeader name={name} onRemove={() => onRemove(name)} removeDisabled={removeDisabled} />
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, height: 92 }}>
                {state?.status === "loading" ? (
                    <>
                        <CircularProgress size={28} />
                        <Typography variant="body2" color="text.secondary">Computing QC graphs…</Typography>
                    </>
                ) : (
                    <Typography variant="body2" color="text.secondary">Waiting for its turn: the graphs are computed one sample at a time.</Typography>
                )}
            </Box>
        </Box>
    );
};

/**
 * `flow-root` keeps the bottom margin of the card inside the wrapper: the height measured, and given to
 * the placeholder, includes the gap to the next card. `relative` positions the reviewed mark in that gap.
 */
const WRAPPER_STYLE: React.CSSProperties = { display: "flow-root", position: "relative" };

/**
 * In the gap under the card (its bottom margin): it shows without moving anything. What the import
 * of the reviewed samples does with this one: validated once reviewed, pending when kept so.
 */
const CardMark: React.FC<{ keptPending: boolean }> = ({ keptPending }) => (
    <Box sx={{ position: 'absolute', right: 0, bottom: 0, height: (theme) => theme.spacing(3), display: 'flex', alignItems: 'center', gap: 0.5, color: keptPending ? 'warning.main' : 'success.main' }}>
        {keptPending ? <PauseCircleOutlineIcon sx={{ fontSize: 16 }} /> : <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />}
        <Typography variant="caption" sx={{ lineHeight: 1 }}>{keptPending ? "Kept pending" : "Reviewed"}</Typography>
    </Box>
);

interface QcReviewItemProps {
    name: string;
    state: QcSampleState | undefined;
    reviewed: boolean;
    keptPending: boolean;
    removeDisabled: boolean;
    store: QcCardStore;
    /** Stable callbacks: a new function on every render of the dialog would re-render every card. */
    onRemove: (sampleName: string) => void;
    onRetry: (sampleName: string) => void;
    onKeepPending: (sampleName: string, keep: boolean) => void;
}

/**
 * One sample of the review: its card while it is in or near the visible area, an empty box of the
 * card's height otherwise. Memoised, so that an answer for one sample re-renders that sample only.
 */
export const QcReviewItem = React.memo(function QcReviewItem({ name, state, reviewed, keptPending, removeDisabled, store, onRemove, onRetry, onKeepPending }: QcReviewItemProps) {
    const subscribe = React.useCallback((listener: () => void) => store.subscribe(name, listener), [store, name]);
    const mounted = React.useSyncExternalStore(subscribe, () => store.isMounted(name));

    if (!mounted) {
        return <div data-sample-name={name} style={{ ...WRAPPER_STYLE, height: store.placeholderHeight(name, qcCardKind(state)) }} />;
    }
    return (
        <div data-sample-name={name} style={WRAPPER_STYLE}>
            <QcCardBody name={name} state={state} keptPending={keptPending} removeDisabled={removeDisabled} onRemove={onRemove} onRetry={onRetry} onKeepPending={onKeepPending} />
            {(reviewed || keptPending) && <CardMark keptPending={keptPending} />}
        </div>
    );
});
