import { useState } from "react";
import { Checkbox, FormControlLabel, Typography } from "@mui/material";

/** Body of the confirmation, with the choice to also rebuild the pivots already up to date. */
export default function PivotRegenerationMessage({ scope, onForceChange }: { scope: string; onForceChange: (force: boolean) => void }) {
    const [force, setForce] = useState(false);
    return (
        <>
            <Typography>
                This rebuilds the particle pivot of {scope} from their raw UVP5 data, and their particle
                statistics, in a background task. A pivot already at the current converter version is kept
                unless the box below is checked. It can take a long time.
            </Typography>
            <FormControlLabel
                sx={{ mt: 1 }}
                control={
                    <Checkbox
                        checked={force}
                        onChange={(event) => {
                            setForce(event.target.checked);
                            onForceChange(event.target.checked);
                        }}
                    />
                }
                label="Also rebuild the pivots already up to date"
            />
        </>
    );
}
