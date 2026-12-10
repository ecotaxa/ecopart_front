import React from "react";
import { Link as RouterLink } from "react-router-dom";
import { Alert, AlertTitle, Box, Button, Chip, CircularProgress, Link, Typography } from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";

import SectionCard from "@/shared/components/SectionCard";
import type { SampleData } from "../api/projects.api";
import type { QcSampleState } from "../utils/qcReview";
import { QC_STATUS_DISPLAY, stripEmail, visualQcStatusOf } from "../utils/qcStatus";
import { formatUtcDateTime } from "../utils/sampleFormat";
import { qcCardKind, type QcCardStore } from "./qcCardWindow";
import { QcSampleGraphs } from "./QcSampleCard";

/** Stable callbacks: a new function on every render of the tab would re-render every card. */
export interface ProjectQcItemActions {
    onValidate: (sampleName: string) => void;
    /** Opens the dialog asking for the reason. */
    onReject: (sampleName: string) => void;
    onBackToPending: (sampleName: string) => void;
    onDelete: (sampleName: string) => void;
    onRetry: (sampleName: string) => void;
}

interface CardProps extends ProjectQcItemActions {
    projectId: number;
    sample: SampleData;
    state: QcSampleState | undefined;
    busy: boolean;
    canChangeStatus: boolean;
    canDelete: boolean;
}

/** Who decided, when, and why for a rejection. Nothing for a pending sample: nobody has decided. */
const Decision: React.FC<{ sample: SampleData }> = ({ sample }) => {
    const status = visualQcStatusOf(sample);
    if (status === "PENDING" || !sample.visual_qc_validation_utc_date_time) return null;
    const who = stripEmail(sample.visual_qc_validator_user);
    return (
        <Typography variant="body2" color="text.secondary" sx={{ flexBasis: '100%' }}>
            {status === "VALIDATED" ? "Validated" : "Rejected"}
            {who && ` by ${who}`}, {formatUtcDateTime(sample.visual_qc_validation_utc_date_time)}
            {sample.visual_qc_comment && <>: <Box component="span" sx={{ color: 'text.primary' }}>{sample.visual_qc_comment}</Box></>}
        </Typography>
    );
};

/** The status changes the tab offers: through PENDING, never straight from VALIDATED to REJECTED or back. */
const Actions: React.FC<CardProps> = ({ sample, state, busy, canChangeStatus, canDelete, onValidate, onReject, onBackToPending, onDelete }) => {
    if (!canChangeStatus) return null;
    const name = sample.sample_name;
    const status = visualQcStatusOf(sample);
    const button = (label: string, color: "success" | "error" | "warning" | "inherit", onClick: () => void, disabled = false) => (
        <Button key={label} size="small" color={color} onClick={onClick} disabled={busy || disabled} sx={{ fontWeight: 'bold' }}>
            {label}
        </Button>
    );
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 1 }}>
            {busy && <CircularProgress size={18} aria-label={`Updating ${name}`} />}
            {status === "PENDING" && [
                // Validating certifies the graphs were seen: not without them.
                button("VALIDATE", "success", () => onValidate(name), state?.status !== "done"),
                button("REJECT", "error", () => onReject(name)),
            ]}
            {status !== "PENDING" && button("BACK TO PENDING", "warning", () => onBackToPending(name))}
            {status === "REJECTED" && canDelete && button("DELETE", "error", () => onDelete(name))}
        </Box>
    );
};

const Body: React.FC<{ name: string; pending: boolean; state: QcSampleState | undefined; onRetry: (name: string) => void }> = ({ name, pending, state, onRetry }) => {
    if (state?.status === "done") return <QcSampleGraphs sample={state.graphs} />;
    if (state?.status === "error" || state?.status === "notImportable") {
        const message = state.status === "error" ? state.message : "The graphs could not be computed.";
        return (
            <Alert
                severity="warning"
                action={<Button color="inherit" size="small" onClick={() => onRetry(name)} sx={{ fontWeight: 'bold' }}>RETRY</Button>}
            >
                <AlertTitle>QC graphs unavailable</AlertTitle>
                {message}
                {pending && (
                    <Typography variant="body2" sx={{ mt: 1 }}>
                        Without its graphs the sample can't be validated: retry, or reject it if its files are to be redone.
                    </Typography>
                )}
            </Alert>
        );
    }
    // A fixed height whether it is computing or waiting, so that the cards below do not move when its turn comes.
    return (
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
    );
};

const ProjectQcCard: React.FC<CardProps> = (props) => {
    const { projectId, sample, state } = props;
    const status = QC_STATUS_DISPLAY[visualQcStatusOf(sample)];
    const failed = state?.status === "error" || state?.status === "notImportable";
    return (
        <SectionCard sx={{ mb: 3, ...(failed ? { borderColor: 'warning.main' } : {}) }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, mb: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5 }}>
                    <Typography variant="subtitle2" fontWeight="bold">
                        Sample : <Link component={RouterLink} to={`/projects/${projectId}/samples/${sample.sample_id}`} underline="hover">{sample.sample_name}</Link>
                    </Typography>
                    <Chip label={status.label} color={status.color} size="small" />
                    {sample.ecotaxa_sample_imported && <Chip label="In EcoTaxa" size="small" variant="outlined" />}
                </Box>
                <Actions {...props} />
                <Decision sample={sample} />
            </Box>
            <Body name={sample.sample_name} pending={visualQcStatusOf(sample) === "PENDING"} state={state} onRetry={props.onRetry} />
        </SectionCard>
    );
};

/** Same wrapper as the pre-import review: `flow-root` keeps the card's bottom margin inside the measured height. */
const WRAPPER_STYLE: React.CSSProperties = { display: "flow-root", position: "relative" };

/** In the gap under a pending card seen with its graphs: what VALIDATE N REVIEWED counts. */
const ReviewedMark: React.FC = () => (
    <Box sx={{ position: 'absolute', right: 0, bottom: 0, height: (theme) => theme.spacing(3), display: 'flex', alignItems: 'center', gap: 0.5, color: 'success.main' }}>
        <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />
        <Typography variant="caption" sx={{ lineHeight: 1 }}>Reviewed</Typography>
    </Box>
);

interface ProjectQcItemProps extends CardProps {
    reviewed: boolean;
    store: QcCardStore;
}

/**
 * One sample of the QC tab: its card while it is in or near the visible area, an empty box of the
 * card's height otherwise. Memoised, so that an answer or a status change re-renders that sample only.
 */
export const ProjectQcItem = React.memo(function ProjectQcItem({ reviewed, store, ...card }: ProjectQcItemProps) {
    const name = card.sample.sample_name;
    const subscribe = React.useCallback((listener: () => void) => store.subscribe(name, listener), [store, name]);
    const mounted = React.useSyncExternalStore(subscribe, () => store.isMounted(name));

    if (!mounted) {
        return <div data-sample-name={name} style={{ ...WRAPPER_STYLE, height: store.placeholderHeight(name, qcCardKind(card.state)) }} />;
    }
    const showMark = reviewed && card.state?.status === "done" && visualQcStatusOf(card.sample) === "PENDING";
    return (
        <div data-sample-name={name} style={WRAPPER_STYLE}>
            <ProjectQcCard {...card} />
            {showMark && <ReviewedMark />}
        </div>
    );
});
