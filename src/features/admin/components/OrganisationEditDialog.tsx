import { useEffect, useState } from "react";
import {
    Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack,
    TextField, Typography,
} from "@mui/material";

import { extractErrorMessage } from "@/shared/utils/errorMessage";
import {
    type AdminOrganisation, EDMO_MAX_RESULTS, EDMO_REPORT_URL, ROR_MAX_RESULTS, ROR_URL,
    searchEdmoOrganisations, searchRorOrganisations, updateOrganisation,
} from "../api/adminOrganisations.api";
import OrganisationDirectoryField, { type DirectoryEntry, type OrganisationDirectory } from "./OrganisationDirectoryField";

/** A ROR id (e.g. 05r5y6641) or its https://ror.org/ URL. */
const ROR_ID_OR_URL = /^(https?:\/\/ror\.org\/)?0[a-z0-9]{6}[0-9]{2}$/i;

const EDMO: OrganisationDirectory = {
    name: "EDMO",
    queryKey: "edmo",
    helperText: "European Directory of Marine Organisations: the official name and id of the institution.",
    // From 3 characters, or an EDMO id
    isSearchable: (text) => /^\d+$/.test(text) || text.length >= 3,
    searchHint: "Type at least 3 characters, or an EDMO id",
    search: async (text) => (await searchEdmoOrganisations(text)).map(({ edmo_id, name }) => ({ id: String(edmo_id), name })),
    maxResults: EDMO_MAX_RESULTS,
    truncatedHint: `Only ${EDMO_MAX_RESULTS} matches are shown: type more of the name, or the EDMO id.`,
    pageUrl: (id) => `${EDMO_REPORT_URL}${id}`,
    notFoundText: "No EDMO organisation found: search ROR below",
};

const ROR: OrganisationDirectory = {
    name: "ROR",
    queryKey: "ror",
    helperText: "Research Organization Registry: the official name and id of an institution that is not in EDMO.",
    isSearchable: (text) => text.length >= 3 || ROR_ID_OR_URL.test(text),
    searchHint: "Type at least 3 characters, or a ROR id",
    search: async (text) => (await searchRorOrganisations(text)).map(({ ror_id, name }) => ({ id: ror_id, name })),
    maxResults: ROR_MAX_RESULTS,
    truncatedHint: `Only the ${ROR_MAX_RESULTS} best matches are shown: type more of the name, or the ROR id.`,
    pageUrl: (id) => `${ROR_URL}${id}`,
    notFoundText: "No ROR organisation found",
};

interface OrganisationEditDialogProps {
    /** The organisation edited; the dialog is open while it is set. */
    organisation: AdminOrganisation | null;
    onClose: () => void;
    /** Called once the organisation is saved. */
    onSaved: (organisation: AdminOrganisation) => void;
}

/**
 * Rename an organisation and set its EDMO id or, for an institution not in EDMO, its ROR id, as
 * EcoTaxa does for its organisations: search the directory by name (or id), pick the official entry,
 * and take its name if wanted. The users of the organisation follow the new name.
 */
export default function OrganisationEditDialog({ organisation, onClose, onSaved }: OrganisationEditDialogProps) {
    const [name, setName] = useState("");
    const [edmo, setEdmo] = useState<DirectoryEntry | null>(null);
    const [ror, setRor] = useState<DirectoryEntry | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // A new organisation to edit: start from its current values.
    useEffect(() => {
        if (!organisation) return;
        setName(organisation.organisation_name);
        setEdmo(organisation.organisation_edmo_id !== null ? { id: String(organisation.organisation_edmo_id), name: "" } : null);
        setRor(organisation.organisation_ror_id !== null ? { id: organisation.organisation_ror_id, name: "" } : null);
        setError(null);
    }, [organisation]);

    if (!organisation) return null;

    const trimmedName = name.trim();
    const newEdmoId = edmo ? Number(edmo.id) : null;
    const newRorId = ror?.id ?? null;
    const nameChanged = trimmedName !== organisation.organisation_name;
    const edmoChanged = newEdmoId !== organisation.organisation_edmo_id;
    const rorChanged = newRorId !== organisation.organisation_ror_id;
    const canSave = trimmedName !== "" && (nameChanged || edmoChanged || rorChanged) && !saving;

    const handleSave = async () => {
        setSaving(true);
        setError(null);
        try {
            const saved = await updateOrganisation(organisation.organisation_id, {
                ...(nameChanged ? { organisation_name: trimmedName } : {}),
                ...(edmoChanged ? { organisation_edmo_id: newEdmoId } : {}),
                ...(rorChanged ? { organisation_ror_id: newRorId } : {}),
            });
            onSaved(saved);
        } catch (err) {
            setError(extractErrorMessage(err, "The organisation could not be saved."));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>Edit organisation</DialogTitle>
            <DialogContent>
                <Stack spacing={3} sx={{ mt: 1 }}>
                    {error && <Alert severity="error">{error}</Alert>}

                    <TextField
                        label="Name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                        fullWidth
                        helperText={`${organisation.user_count} user(s) will have the new name.`}
                    />

                    <OrganisationDirectoryField
                        key={`edmo-${organisation.organisation_id}`}
                        directory={EDMO}
                        value={edmo}
                        onChange={setEdmo}
                        currentName={trimmedName}
                        onUseName={setName}
                    />

                    <OrganisationDirectoryField
                        key={`ror-${organisation.organisation_id}`}
                        directory={ROR}
                        value={ror}
                        onChange={setRor}
                        currentName={trimmedName}
                        onUseName={setName}
                    />

                    <Typography variant="caption" color="text.secondary">
                        Two organisations cannot share a name, an EDMO id or a ROR id: merge them from the list instead.
                    </Typography>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={saving}>Cancel</Button>
                <Button variant="contained" onClick={handleSave} disabled={!canSave}>
                    {saving ? <CircularProgress size={20} /> : "Save"}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
