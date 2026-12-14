import { useEffect, useState } from "react";
import {
    Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
    FormControlLabel, Radio, RadioGroup, Typography,
} from "@mui/material";

import { extractErrorMessage } from "@/shared/utils/errorMessage";
import { type AdminOrganisation, mergeOrganisations } from "../api/adminOrganisations.api";
import { defaultMergeTarget } from "../utils/organisationMerge";

interface OrganisationMergeDialogProps {
    /** The organisations to merge (at least 2); the dialog is open while they are set. */
    organisations: AdminOrganisation[] | null;
    onClose: () => void;
    /** Called once merged, with the organisation kept. */
    onMerged: (organisation: AdminOrganisation) => void;
}

/**
 * Merge organisations of the same institution, as the EDMO normalisation does: the
 * organisation kept keeps its name, the users of the others move to it, the others
 * are deleted. Organisations with different EDMO ids, or different ROR ids, are
 * different institutions: the backend refuses them.
 */
export default function OrganisationMergeDialog({ organisations, onClose, onMerged }: OrganisationMergeDialogProps) {
    const [targetId, setTargetId] = useState<number | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!organisations) return;
        setTargetId(defaultMergeTarget(organisations)?.organisation_id ?? null);
        setError(null);
    }, [organisations]);

    if (!organisations) return null;

    const target = organisations.find((organisation) => organisation.organisation_id === targetId);
    const merged = organisations.filter((organisation) => organisation.organisation_id !== targetId);
    const movedUsers = merged.reduce((total, organisation) => total + organisation.user_count, 0);

    const handleMerge = async () => {
        if (!target) return;
        setSaving(true);
        setError(null);
        try {
            onMerged(await mergeOrganisations(target.organisation_id, merged.map((organisation) => organisation.organisation_id)));
        } catch (err) {
            setError(extractErrorMessage(err, "The organisations could not be merged."));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>Merge organisations</DialogTitle>
            <DialogContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                <Typography variant="body2" sx={{ mb: 1 }}>
                    Organisation to keep:
                </Typography>
                <RadioGroup value={targetId ?? ""} onChange={(e) => setTargetId(Number(e.target.value))}>
                    {organisations.map((organisation) => (
                        <FormControlLabel
                            key={organisation.organisation_id}
                            value={organisation.organisation_id}
                            control={<Radio />}
                            label={`${organisation.organisation_name} — ${organisation.user_count} user(s)${organisation.organisation_edmo_id !== null ? `, EDMO ${organisation.organisation_edmo_id}` : ""}${organisation.organisation_ror_id !== null ? `, ROR ${organisation.organisation_ror_id}` : ""}`}
                        />
                    ))}
                </RadioGroup>
                {target && (
                    <Alert severity="warning" sx={{ mt: 2 }}>
                        {merged.length} organisation(s) will be deleted and their {movedUsers} user(s) moved to
                        "{target.organisation_name}". This cannot be undone.
                    </Alert>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={saving}>Cancel</Button>
                <Button variant="contained" color="warning" onClick={handleMerge} disabled={!target || saving}>
                    {saving ? <CircularProgress size={20} /> : "Merge"}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
