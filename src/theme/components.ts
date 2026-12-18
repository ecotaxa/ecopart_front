import type { Components, Theme } from "@mui/material/styles";
// Registers `MuiDataGrid` in the theme's `components` map.
import type {} from "@mui/x-data-grid/themeAugmentation";

import { ecotaxaColors } from "./palette";

const { secondblue, stone } = ecotaxaColors;

/**
 * Laptop screens under 16" (up to a 15.6" 1920px panel at 125% scaling, i.e. 1536 CSS px): the
 * header, tabs and page headings are tightened there so the content starts higher.
 * Usable as an `sx` key: `{ [compactScreen]: { mb: 2 } }`.
 */
export const compactScreen = "@media (max-width: 1599.95px)";

/**
 * MUI component overrides reproducing EcoTaxa's UI signature — but tuned to
 * EcoPart's teal-led variant: a teal gradient header (EcoTaxa uses marine
 * blue), soft-shadowed rounded buttons with the Dosis label font, teal-focused
 * form fields and a lightly tinted text selection.
 */
export const components: Components<Theme> = {
    MuiCssBaseline: {
        styleOverrides: {
            "::selection": {
                backgroundColor: secondblue[100],
                color: stone[600],
            },
        },
    },

    MuiAppBar: {
        defaultProps: {
            color: "primary",
            elevation: 0,
        },
        styleOverrides: {
            root: {
                // Ends on 600, not 500: the user name and the bell sit on the right end, and white
                // on 500 is 4.1:1, under the 4.5:1 of WCAG AA.
                backgroundImage: `linear-gradient(90deg, ${secondblue[800]} 0%, ${secondblue[600]} 100%)`,
                color: "#ffffff",
                boxShadow: "0 1px 3px 0 rgba(0, 0, 0, 0.12)",
            },
        },
    },

    MuiButton: {
        defaultProps: {
            disableElevation: false,
        },
        styleOverrides: {
            root: {
                // Every button label in capitals (the charte graphique rule, tabs too), whatever
                // the case typed in the code: screen readers still read the typed text.
                textTransform: "uppercase",
                borderRadius: 4,
                boxShadow: "none",
                transition: "all 0.3s ease-in-out",
            },
            contained: {
                boxShadow: "0 1px 2px rgba(0, 0, 0, 0.1), 0 1px 1px rgba(0, 0, 0, 0.06)",
                "&:hover": {
                    boxShadow: "none",
                },
            },
        },
    },

    MuiPaper: {
        styleOverrides: {
            root: {
                backgroundImage: "none",
            },
            rounded: {
                borderRadius: 8,
            },
        },
    },

    MuiOutlinedInput: {
        styleOverrides: {
            root: {
                "& .MuiOutlinedInput-notchedOutline": {
                    borderColor: stone[300],
                },
                "&:hover .MuiOutlinedInput-notchedOutline": {
                    borderColor: secondblue[300],
                },
                "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                    borderColor: secondblue[400],
                    borderWidth: 2,
                },
            },
        },
    },

    // Icon tabs are 72px tall by default; 48px like text-only tabs on compact screens.
    MuiTab: {
        styleOverrides: {
            root: {
                textTransform: "uppercase",
                [compactScreen]: { minHeight: 48 },
            },
        },
    },

    MuiLink: {
        defaultProps: {
            underline: "hover",
        },
    },

    // The one look of every data grid in the app (projects, tasks, samples,
    // admin lists): borderless, quiet header, striped rows, teal selection.
    // Screens only add per-grid deltas through `sx` (e.g. a pointer cursor on
    // clickable rows) instead of re-declaring this block.
    MuiDataGrid: {
        styleOverrides: {
            root: {
                border: "none",
                "& .MuiDataGrid-columnHeaders": {
                    backgroundColor: "#ffffff",
                    borderTop: "none",
                    borderBottom: `1px solid ${stone[200]}`,
                    color: "rgba(0, 0, 0, 0.6)",
                    fontWeight: 400,
                },
                "& .MuiDataGrid-columnHeaderTitle": {
                    fontWeight: 500,
                },
                "& .MuiDataGrid-cell": {
                    borderBottom: `1px solid ${stone[100]}`,
                    // Vertically center every cell's content (custom renderCell content
                    // otherwise sticks to the top of the row).
                    display: "flex",
                    alignItems: "center",
                },
                "& .MuiDataGrid-row:nth-of-type(even)": {
                    backgroundColor: stone[50],
                },
                "& .MuiDataGrid-row.Mui-selected": {
                    backgroundColor: secondblue[100],
                    "&:hover": { backgroundColor: secondblue[200] },
                },
                "& .MuiCheckbox-root": { color: stone[400] },
                "& .MuiCheckbox-root.Mui-checked": { color: secondblue[600] },
                "& .MuiDataGrid-footerContainer": {
                    borderTop: `1px solid ${stone[200]}`,
                    minHeight: 40,
                },
                // Focus ring for keyboard users only: clicking a cell or header with
                // the mouse doesn't outline it, Tab / arrow keys do. Controls inside a
                // cell (checkbox, buttons) keep their own MUI focus-visible indicator.
                "& .MuiDataGrid-cell:focus, & .MuiDataGrid-cell:focus-within, & .MuiDataGrid-columnHeader:focus, & .MuiDataGrid-columnHeader:focus-within": {
                    outline: "none",
                },
                "& .MuiDataGrid-cell:focus-visible, & .MuiDataGrid-columnHeader:focus-visible": {
                    outline: `2px solid ${secondblue[500]}`,
                    outlineOffset: -2,
                },
            },
        },
    },
};
