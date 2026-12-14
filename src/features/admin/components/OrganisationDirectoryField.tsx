import { useState } from "react";
import { Autocomplete, Box, Button, CircularProgress, Link, Stack, TextField } from "@mui/material";
import { useQuery } from "@tanstack/react-query";

import { useDebounce } from "@/shared/hooks/useDebounce";

/** An organisation of a directory (EDMO, ROR): its id there and its official name ("" when unknown). */
export interface DirectoryEntry {
    id: string;
    name: string;
}

/** What differs between the directories searched by the field. */
export interface OrganisationDirectory {
    /** Short name, in the texts: "EDMO", "ROR". */
    name: string;
    /** React Query key part of its searches. */
    queryKey: string;
    helperText: string;
    /** Whether the typed text can be searched: a name long enough, or an id. */
    isSearchable: (text: string) => boolean;
    /** Shown while the typed text cannot be searched. */
    searchHint: string;
    search: (text: string) => Promise<DirectoryEntry[]>;
    /** A list this long is cut by the backend or the directory. */
    maxResults: number;
    truncatedHint: string;
    /** The page of an organisation in the directory. */
    pageUrl: (id: string) => string;
    /** Shown when nothing matches. */
    notFoundText: string;
}

interface OrganisationDirectoryFieldProps {
    directory: OrganisationDirectory;
    /** The entry chosen, null for none. */
    value: DirectoryEntry | null;
    onChange: (value: DirectoryEntry | null) => void;
    /** The name typed for the organisation: "Use the <directory> name" is offered when it differs. */
    currentName: string;
    onUseName: (name: string) => void;
}

/**
 * Search a directory of organisations by name or id, pick the official entry, open its page, take
 * its name or remove it. The backend searches: the directory being down is said, not taken for "no
 * match". Mounted with the edit dialog, so a new organisation starts with an empty search.
 */
export default function OrganisationDirectoryField({ directory, value, onChange, currentName, onUseName }: OrganisationDirectoryFieldProps) {
    const [input, setInput] = useState("");
    // What the admin typed: the text shown also changes when an option is picked, which must not search again
    const [typed, setTyped] = useState("");

    const searched = useDebounce(typed.trim(), 400);
    const query = useQuery({
        queryKey: ["admin", directory.queryKey, searched],
        queryFn: () => directory.search(searched),
        enabled: directory.isSearchable(searched),
        staleTime: 10 * 60 * 1000,
        // A directory down answers after the backend's 5 s timeout: say so at once rather than after a retry
        retry: false,
    });

    const options = query.data ?? [];
    const truncated = options.length >= directory.maxResults;
    const noOptionsText = !directory.isSearchable(typed.trim())
        ? directory.searchHint
        : query.isError ? `${directory.name} cannot be searched now` : directory.notFoundText;
    const label = `${directory.name} organisation`;

    return (
        <Box>
            <Autocomplete<DirectoryEntry>
                options={options}
                value={value}
                onChange={(_, entry) => onChange(entry)}
                inputValue={input}
                onInputChange={(_, text, reason) => {
                    setInput(text);
                    if (reason === "input" || reason === "clear") setTyped(text);
                }}
                // The backend searches: no extra client-side filtering
                filterOptions={(x) => x}
                // One group whose header says the list is cut: the open list hides the helper text
                groupBy={truncated ? () => directory.truncatedHint : undefined}
                isOptionEqualToValue={(option, selected) => option.id === selected.id}
                getOptionLabel={(option) => option.name ? `${option.name} (${directory.name} ${option.id})` : `${directory.name} ${option.id}`}
                loading={query.isFetching}
                noOptionsText={noOptionsText}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={label}
                        placeholder={`Search ${directory.name} by name or id`}
                        helperText={directory.helperText}
                        slotProps={{
                            input: {
                                ...params.InputProps,
                                endAdornment: (
                                    <>
                                        {query.isFetching ? <CircularProgress size={20} /> : null}
                                        {params.InputProps.endAdornment}
                                    </>
                                ),
                            },
                        }}
                    />
                )}
            />
            {value && (
                <Stack direction="row" spacing={2} sx={{ mt: 1, alignItems: "center", flexWrap: "wrap" }}>
                    <Link href={directory.pageUrl(value.id)} target="_blank" rel="noopener noreferrer" variant="body2">
                        {directory.name} page of {value.id}
                    </Link>
                    {value.name && value.name !== currentName && (
                        <Button size="small" onClick={() => onUseName(value.name)}>
                            Use the {directory.name} name
                        </Button>
                    )}
                    <Button size="small" color="inherit" onClick={() => onChange(null)}>
                        Remove the {directory.name} id
                    </Button>
                </Stack>
            )}
        </Box>
    );
}
