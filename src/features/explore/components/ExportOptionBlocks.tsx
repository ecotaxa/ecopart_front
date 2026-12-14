import type { ReactNode } from "react";
import { Box, Checkbox, Chip, FormControlLabel, Paper, Radio, Stack, Typography } from "@mui/material";

/** Numbered title of one step of the export page ("1 Export product"). */
export function StepTitle({ step, title, detail, children }: { step: number; title: string; detail?: string; children?: ReactNode }) {
    return (
        <Box sx={{ mb: 2.5 }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                <Box
                    aria-hidden
                    sx={{
                        width: 28, height: 28, borderRadius: "50%", flexShrink: 0,
                        bgcolor: "primary.main", color: "primary.contrastText",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontWeight: 700, fontSize: 14,
                    }}
                >
                    {step}
                </Box>
                <Typography variant="h5" component="h2">{title}</Typography>
                {detail && <Typography variant="h6" component="span" color="text.secondary">{detail}</Typography>}
            </Stack>
            {children && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{children}</Typography>}
        </Box>
    );
}

/** A titled group of options inside a step. */
export function OptionGroup({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
    return (
        <Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: "baseline", flexWrap: "wrap", mb: 0.5 }}>
                <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>{title}</Typography>
                {hint && <Typography variant="body2" color="text.secondary">{hint}</Typography>}
            </Stack>
            {children}
        </Box>
    );
}

interface ChoiceText {
    label: string;
    description?: ReactNode;
    /** Short note beside the label ("Next version", "12 samples"). */
    tag?: string;
}

function ChoiceLabel({ label, description, tag }: ChoiceText) {
    return (
        <Box sx={{ py: 0.75 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                <Typography variant="body1" component="span">{label}</Typography>
                {tag && <Chip label={tag} size="small" variant="outlined" />}
            </Stack>
            {description && (
                <Typography variant="body2" component="span" color="text.secondary" sx={{ display: "block" }}>
                    {description}
                </Typography>
            )}
        </Box>
    );
}

// The control stays on the first line of a label that runs over several.
const choiceSx = { alignItems: "flex-start", mx: 0, "& .MuiFormControlLabel-label": { flex: 1, minWidth: 0 } };

/** One choice of a `RadioGroup`: a label, what it means, a tag. */
export function RadioChoice({ value, disabled, ...text }: ChoiceText & { value: string; disabled?: boolean }) {
    return (
        <FormControlLabel
            value={value}
            disabled={disabled}
            control={<Radio size="small" slotProps={{ input: { "aria-label": text.label } }} />}
            label={<ChoiceLabel {...text} />}
            sx={choiceSx}
        />
    );
}

interface CheckChoiceProps extends ChoiceText {
    checked: boolean;
    onChange?: (checked: boolean) => void;
    disabled?: boolean;
    /** Depends on the choice above it. */
    nested?: boolean;
}

export function CheckChoice({ checked, onChange, disabled, nested, ...text }: CheckChoiceProps) {
    return (
        <FormControlLabel
            disabled={disabled}
            control={(
                <Checkbox
                    size="small"
                    checked={checked}
                    onChange={(_event, value) => onChange?.(value)}
                    slotProps={{ input: { "aria-label": text.label } }}
                />
            )}
            label={<ChoiceLabel {...text} />}
            sx={{ ...choiceSx, display: "flex", ml: nested ? 4 : 0 }}
        />
    );
}

interface ProductChoiceProps extends ChoiceText {
    value: string;
    selected: boolean;
    disabled?: boolean;
    /** What sets the product apart, under its description. */
    note?: ReactNode;
}

/** One export product of the product `RadioGroup`, as a card. */
export function ProductChoice({ value, selected, disabled, note, ...text }: ProductChoiceProps) {
    return (
        <Paper
            variant="outlined"
            sx={{
                px: 1.5, py: 0.5, borderRadius: 2, height: "100%",
                borderColor: selected ? "primary.main" : "divider",
                borderWidth: selected ? 2 : 1,
                // The thicker border of the selected card must not move its content.
                m: selected ? 0 : "1px",
                opacity: disabled ? 0.7 : 1,
            }}
        >
            <RadioChoice
                value={value}
                disabled={disabled}
                {...text}
                description={(
                    <>
                        {text.description}
                        {note && <Box component="span" sx={{ display: "block", mt: 0.75, fontStyle: "italic" }}>{note}</Box>}
                    </>
                )}
            />
        </Paper>
    );
}
