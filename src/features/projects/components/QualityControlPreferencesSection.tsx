import React from "react";
import { Box, Divider, FormControlLabel, FormHelperText, Switch, Typography } from "@mui/material";
import Grid from "@mui/material/Grid";

import type { NewProjectFormValues } from "../types/newProject.types";

type ImportSettings = NewProjectFormValues["importSettings"];

interface QualityControlPreferencesSectionProps {
    // The checks are stored with the import settings of the form (same project fields, same handler).
    values: ImportSettings;
    onChange: (data: Partial<ImportSettings>) => void;
    readOnly?: boolean;
}

type CheckKey = "timeDurationCheck" | "ctdCheck";

/** The quality checks of the STATS tab a project may disable. */
const CHECKS: { key: CheckKey; label: string; hint: string }[] = [
    {
        key: "timeDurationCheck",
        label: "Time duration check",
        hint: "The STATS tab warns when the samples span more than a year. Disable it on a project longer than a year.",
    },
    {
        key: "ctdCheck",
        label: "CTD check",
        hint: "The STATS tab warns about the samples without an imported CTD file. Disable it on a project without CTD.",
    },
];

/**
 * DUMB COMPONENT (Presenter)
 * The quality control preferences of the project: which checks of the STATS tab apply to it.
 */
const QualityControlPreferencesSectionImpl: React.FC<QualityControlPreferencesSectionProps> = ({
    values,
    onChange,
    readOnly = false,
}) => (
    <Box sx={{ mb: 4 }}>
        <Typography variant="h6" gutterBottom>
            Quality control preferences
        </Typography>
        <Divider sx={{ mb: 3 }} />

        <Grid container columnSpacing={4} rowSpacing={2}>
            {CHECKS.map(({ key, label, hint }) => (
                <Grid key={key} size={{ xs: 12, md: 6 }}>
                    <FormControlLabel
                        control={
                            <Switch
                                checked={values[key]}
                                onChange={(e) => onChange({ [key]: e.target.checked })}
                                color="primary"
                                disabled={readOnly}
                            />
                        }
                        label={label}
                    />
                    <FormHelperText sx={{ mt: 0 }}>{hint}</FormHelperText>
                </Grid>
            ))}
        </Grid>
    </Box>
);

/** Memoized like the other sections: the form keeps their handlers stable. */
export const QualityControlPreferencesSection = React.memo(QualityControlPreferencesSectionImpl);
