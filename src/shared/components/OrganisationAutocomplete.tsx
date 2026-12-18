import { useMemo } from "react";
import { Autocomplete, Box, CircularProgress, TextField, Typography, createFilterOptions } from "@mui/material";
import { useQuery } from "@tanstack/react-query";

import { useOrganisations } from "@/shared/api/referenceData.hooks";
import { ROR_SUGGESTION_MIN_LENGTH, suggestRorOrganisations, type RorSuggestion } from "@/shared/api/referenceData.api";
import { useDebounce } from "@/shared/hooks/useDebounce";

interface OrganisationAutocompleteProps {
    /** The organisation as typed or picked: free text is allowed. */
    value: string;
    onChange: (value: string) => void;
    label: string;
    required?: boolean;
}

/** A suggestion: a known organisation, or one found in ROR (with its id and where it is). */
interface OrganisationOption {
    name: string;
    ror_id?: string;
    /** Shown after the name of a ROR organisation, to tell it apart from those of the same name. */
    place?: string;
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * The ROR suggestions with their country, preceded by the city when a suggestion of the same name is
 * in the same country ("St Mary's Hospital", London or Manchester), followed by the ROR id when it is in
 * the same city too (a few ROR organisations, e.g. two "Razi Hospital" in Tehran).
 */
function rorOptions(suggestions: RorSuggestion[]): OrganisationOption[] {
    return suggestions.map((suggestion) => {
        const sameCountry = suggestions.filter((other) => other !== suggestion
            && sameName(other.name, suggestion.name) && other.country_name === suggestion.country_name);
        const sameCity = sameCountry.some((other) => other.city === suggestion.city);
        const place = [
            sameCountry.length > 0 ? suggestion.city : null,
            suggestion.country_name,
            sameCity ? `ROR ${suggestion.ror_id}` : null,
        ].filter(Boolean).join(", ");
        return { name: suggestion.name, ror_id: suggestion.ror_id, place: place || undefined };
    });
}

// The default filter of MUI: the names containing the text, without case or accents.
const filterKnown = createFilterOptions<string>();

/** Whether some known organisation contains the text (MUI's filter, so the list shown agrees). */
const knownMatches = (known: string[], text: string) =>
    filterKnown(known, { inputValue: text, getOptionLabel: (name) => name });

/**
 * Organisation field of the sign-up form, the profile and the admin user creation: the known
 * organisations are suggested, any other name can be typed. When no known organisation contains the
 * text, ROR is searched: its organisations are listed with their country (and city or ROR id when
 * needed to tell homonyms apart); picking one saves its official name, which gives the organisation
 * its ROR id when that name is unique in ROR. ROR down or slow only leaves the free text.
 */
export function OrganisationAutocomplete({ value, onChange, label, required }: OrganisationAutocompleteProps) {
    // An empty list on failure leaves the free text input usable.
    const { data: known = [], isPending: loadingKnown } = useOrganisations();

    const text = value.trim();
    const localOptions = useMemo(() => knownMatches(known, text), [known, text]);

    // ROR is searched once the typing pauses, for a text that no known organisation contains.
    const searched = useDebounce(text, 400);
    const searchRor = !loadingKnown && searched.length >= ROR_SUGGESTION_MIN_LENGTH && knownMatches(known, searched).length === 0;
    const ror = useQuery({
        queryKey: ["reference", "ror-suggestions", searched],
        queryFn: () => suggestRorOrganisations(searched),
        enabled: searchRor,
        staleTime: 10 * 60 * 1000,
        // ROR down answers after the backend's timeout: no retry, the free text stays usable.
        retry: false,
    });

    // The ROR suggestions are those of the text shown, not of an earlier one still being typed.
    const rorShown = localOptions.length === 0 && searchRor && searched === text;
    const options: OrganisationOption[] = localOptions.length > 0
        ? localOptions.map((name) => ({ name }))
        : rorShown ? rorOptions(ror.data ?? []) : [];
    const loading = loadingKnown || (localOptions.length === 0 && text.length >= ROR_SUGGESTION_MIN_LENGTH
        && (searched !== text || (searchRor && ror.isFetching)));

    return (
        <Autocomplete<OrganisationOption, false, false, true>
            freeSolo
            fullWidth
            options={options}
            // Already filtered: the known names above, and ROR's own matches, which need not contain the text.
            filterOptions={(shown) => shown}
            getOptionLabel={(option) => (typeof option === "string" ? option : option.name)}
            getOptionKey={(option) => (typeof option === "string" ? option : option.ror_id ?? option.name)}
            // Picking one fills the field with its name only: the place is not part of it.
            renderOption={({ key, ...props }, option) => (
                <li key={key} {...props}>
                    {option.name}
                    {option.place && (
                        <Typography component="span" variant="body2" color="text.secondary">
                            {`, ${option.place}`}
                        </Typography>
                    )}
                </li>
            )}
            groupBy={(option) => (option.ror_id ? "Found in ROR" : "")}
            renderGroup={(params) => (
                <li key={params.key}>
                    {params.group && (
                        <Typography component="div" variant="caption" color="text.secondary" sx={{ px: 2, pt: 1 }}>
                            {params.group}
                        </Typography>
                    )}
                    <Box component="ul" sx={{ p: 0 }}>{params.children}</Box>
                </li>
            )}
            // The text is the field's value, so no option is ever "selected": passing the text as
            // `value` made MUI take it for a picked option and list every organisation, unfiltered,
            // each time the user came back to the field.
            value={null}
            inputValue={value}
            onInputChange={(_, newValue) => onChange(newValue)}
            loading={loading}
            renderInput={(params) => (
                <TextField
                    {...params}
                    required={required}
                    label={label}
                    slotProps={{
                        input: {
                            ...params.InputProps,
                            endAdornment: (
                                <>
                                    {loading ? <CircularProgress size={20} /> : null}
                                    {params.InputProps.endAdornment}
                                </>
                            ),
                        },
                    }}
                />
            )}
        />
    );
}
