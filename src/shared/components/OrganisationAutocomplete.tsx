import { Autocomplete, CircularProgress, TextField } from "@mui/material";

import { useOrganisations } from "@/shared/api/referenceData.hooks";

interface OrganisationAutocompleteProps {
    /** The organisation as typed or picked: free text is allowed. */
    value: string;
    onChange: (value: string) => void;
    label: string;
    required?: boolean;
}

/**
 * Organisation field of the sign-up form, the profile and the admin user creation: the known
 * organisations are suggested, any other name can be typed.
 */
export function OrganisationAutocomplete({ value, onChange, label, required }: OrganisationAutocompleteProps) {
    // An empty list on failure leaves the free text input usable.
    const { data: options = [], isPending: loading } = useOrganisations();

    return (
        <Autocomplete
            freeSolo
            fullWidth
            options={options}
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
