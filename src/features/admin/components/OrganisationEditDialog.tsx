import { useEffect, useState } from "react";
import {
    Alert, Autocomplete, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent,
    DialogTitle, Link, Stack, TextField, Typography,
} from "@mui/material";
import { useQuery } from "@tanstack/react-query";

import { useDebounce } from "@/shared/hooks/useDebounce";
import { extractErrorMessage } from "@/shared/utils/errorMessage";
import {
    type AdminOrganisation, type EdmoOrganisation, EDMO_MAX_RESULTS, EDMO_REPORT_URL,
    searchEdmoOrganisations, updateOrganisation,
} from "../api/adminOrganisations.api";

/** EDMO is searched from 3 characters, or with an EDMO id. */
const isEdmoSearchable = (text: string) => /^\d+$/.test(text) || text.length >= 3;

const EDMO_TRUNCATED_HINT =`Only ${EDMO_MAX_RESULTS} matches are shown: type more of the name, or the EDMO id.`;

interface OrganisationEditDialogProps {
    /** The organisation edited; the dialog is open while it is set. */
    organisation: AdminOrganisation | null;
    onClose: () => void;
    /** Called once the organisation is saved. */
    onSaved: (organisation: AdminOrganisation) => void;
}

/**
 * Rename an organisation and set its EDMO id, as EcoTaxa does for its organisations:
 * search EDMO by name (or id), pick the official entry, and take its name if wanted.
 * The users of the organisation follow the new name.
 */
export default function OrganisationEditDialog({ organisation, onClose, onSaved }: OrganisationEditDialogProps) {
    const [name, setName] = useState("");
    const [edmo, setEdmo] = useState<EdmoOrganisation | null>(null);
    const [edmoInput, setEdmoInput] = useState("");
    // What the admin typed: the text shown also changes when an option is picked, which must not search again
    const [edmoTyped, setEdmoTyped] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // A new organisation to edit: start from its current values.
    useEffect(() => {
        if (!organisation) return;
        setName(organisation.organisation_name);
        setEdmo(organisation.organisation_edmo_id !== null
            ? { edmo_id: organisation.organisation_edmo_id, name: "" }
            : null);
        setEdmoInput("");
        setEdmoTyped("");
        setError(null);
    }, [organisation]);

    const searched = useDebounce(edmoTyped.trim(), 400);
    const edmoQuery = useQuery({
        queryKey: ["admin", "edmo", searched],
        queryFn: () => searchEdmoOrganisations(searched),
        enabled: organisation !== null && isEdmoSearchable(searched),
        staleTime: 10 * 60 * 1000,
        // EDMO down answers after the backend's 5 s timeout: say so at once rather than after a retry
        retry: false,
    });

    if (!organisation) return null;

    const trimmedName = name.trim();
    const newEdmoId = edmo?.edmo_id ?? null;
    const nameChanged = trimmedName !== organisation.organisation_name;
    const edmoChanged = newEdmoId !== organisation.organisation_edmo_id;
    const canSave = trimmedName !== "" && (nameChanged || edmoChanged) && !saving;

    const handleSave = async () => {
        setSaving(true);
        setError(null);
        try {
            const saved = await updateOrganisation(organisation.organisation_id, {
                ...(nameChanged ? { organisation_name: trimmedName } : {}),
                ...(edmoChanged ? { organisation_edmo_id: newEdmoId } : {}),
            });
            onSaved(saved);
        } catch (err) {
            setError(extractErrorMessage(err, "The organisation could not be saved."));
        } finally {
            setSaving(false);
        }
    };

    const options = edmoQuery.data ?? [];
    const truncated = options.length >= EDMO_MAX_RESULTS;
    const noOptionsText = !isEdmoSearchable(edmoTyped.trim())
        ? "Type at least 3 characters, or an EDMO id"
        : edmoQuery.isError ? "EDMO cannot be searched now" : "No EDMO organisation found";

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

                    <Box>
                        <Autocomplete<EdmoOrganisation>
                            options={options}
                            value={edmo}
                            onChange={(_, value) => setEdmo(value)}
                            inputValue={edmoInput}
                            onInputChange={(_, value, reason) => {
                                setEdmoInput(value);
                                if (reason === "input" || reason === "clear") setEdmoTyped(value);
                            }}
                            // The backend searches: no extra client-side filtering
                            filterOptions={(x) => x}
                            // One group whose header says the list is cut: the open list hides the helper text
                            groupBy={truncated ? () => EDMO_TRUNCATED_HINT : undefined}
                            isOptionEqualToValue={(option, value) => option.edmo_id === value.edmo_id}
                            getOptionLabel={(option) => option.name ? `${option.name} (EDMO ${option.edmo_id})` : `EDMO ${option.edmo_id}`}
                            loading={edmoQuery.isFetching}
                            noOptionsText={noOptionsText}
                            renderInput={(params) => (
                                <TextField
                                    {...params}
                                    label="EDMO organisation"
                                    placeholder="Search EDMO by name or id"
                                    helperText="European Directory of Marine Organisations: the official name and id of the institution."
                                    slotProps={{
                                        input: {
                                            ...params.InputProps,
                                            endAdornment: (
                                                <>
                                                    {edmoQuery.isFetching ? <CircularProgress size={20} /> : null}
                                                    {params.InputProps.endAdornment}
                                                </>
                                            ),
                                        },
                                    }}
                                />
                            )}
                        />
                        {edmo && (
                            <Stack direction="row" spacing={2} sx={{ mt: 1, alignItems: "center", flexWrap: "wrap" }}>
                                <Link href={`${EDMO_REPORT_URL}${edmo.edmo_id}`} target="_blank" rel="noopener noreferrer" variant="body2">
                                    EDMO page of {edmo.edmo_id}
                                </Link>
                                {edmo.name && edmo.name !== trimmedName && (
                                    <Button size="small" onClick={() => setName(edmo.name)}>
                                        Use the EDMO name
                                    </Button>
                                )}
                                <Button size="small" color="inherit" onClick={() => setEdmo(null)}>
                                    Remove the EDMO id
                                </Button>
                            </Stack>
                        )}
                    </Box>

                    <Typography variant="caption" color="text.secondary">
                        Two organisations cannot share a name or an EDMO id: merge them from the list instead.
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
