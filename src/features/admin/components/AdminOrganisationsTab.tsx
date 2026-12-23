import { useState } from "react";
import {
    Alert, Box, Button, FormControlLabel, Link, MenuItem, Paper, Snackbar, Stack, Switch,
    TextField, Typography,
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import MergeTypeIcon from "@mui/icons-material/MergeType";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import { DataGrid, type GridColDef, type GridRowParams, type GridRowSelectionModel } from "@mui/x-data-grid";
import { useNavigate } from "react-router-dom";

import InfoTooltip from "@/shared/components/InfoTooltip";
import { buildPageSizeOptions } from "@/shared/utils/pageSizeOptions";
import { type AdminOrganisation, EDMO_REPORT_URL, ROR_URL } from "../api/adminOrganisations.api";
import { useAdminOrganisationsTable } from "../hooks/useAdminOrganisationsTable";
import OrganisationEditDialog from "./OrganisationEditDialog";
import OrganisationMergeDialog from "./OrganisationMergeDialog";

/** The search box hint per searched attribute; the ids not listed are matched exactly. */
const SEARCH_PLACEHOLDERS: Record<string, string> = {
    organisation_name: "Name...",
    organisation_ror_id: "ROR id...",
};

/**
 * Admin ORGANISATIONS tab: the organisation referential the users choose from
 * (register, profile). Organisations typed by users are normalised here, as in
 * EcoTaxa: official name and EDMO id, or ROR id when not in EDMO (row click),
 * duplicates merged, unused ones deleted. New organisations are looked up in EDMO
 * then ROR by the backend when users type them.
 */
export default function AdminOrganisationsTab() {
    const navigate = useNavigate();
    const [unidentifiedOnly, setUnidentifiedOnly] = useState(false);
    const [editing, setEditing] = useState<AdminOrganisation | null>(null);
    const [merging, setMerging] = useState<AdminOrganisation[] | null>(null);

    const {
        rows, loading, totalRows, error,
        paginationModel, setPaginationModel,
        gridProps, serverColumns,
        selectionModel, setSelectionModel, selectedIds, selectionCount,
        searchText, setSearchText, searchAttribute, setSearchAttribute,
        isActionRunning,
        handleDeleteOrganisations, refreshAfterChange,
        snackbar, showSnackbar, closeSnackbar,
    } = useAdminOrganisationsTable(unidentifiedOnly);

    // The selection can span pages: its rows are kept as they were selected, for the merge dialog.
    const [selectedRowsById, setSelectedRowsById] = useState<Map<number, AdminOrganisation>>(() => new Map());
    const handleSelectionChange = (model: GridRowSelectionModel) => {
        setSelectionModel(model);
        setSelectedRowsById((previous) => {
            const next = new Map<number, AdminOrganisation>();
            model.ids.forEach((id) => {
                const row = rows.find((r) => r.organisation_id === Number(id)) ?? previous.get(Number(id));
                if (row) next.set(row.organisation_id, row);
            });
            return next;
        });
    };
    const selectedRows = selectedIds
        .map((id) => selectedRowsById.get(id))
        .filter((row): row is AdminOrganisation => row !== undefined);

    const clearSelection = () => handleSelectionChange({ type: "include", ids: new Set() });

    const openUsers = () => {
        const names = selectedRows.map((row) => row.organisation_name);
        if (names.length === 0) return;
        navigate(`/admin/users?${new URLSearchParams({ organisation: JSON.stringify(names) }).toString()}`);
    };

    const columns: GridColDef<AdminOrganisation>[] = [
        { field: "organisation_id", headerName: "Id", width: 80 },
        { field: "organisation_name", headerName: "Name", flex: 2, minWidth: 220 },
        {
            field: "organisation_edmo_id",
            headerName: "EDMO id",
            width: 110,
            renderCell: (params) => params.row.organisation_edmo_id !== null
                ? (
                    <Link
                        href={`${EDMO_REPORT_URL}${params.row.organisation_edmo_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {params.row.organisation_edmo_id}
                    </Link>
                )
                : "—",
        },
        {
            field: "organisation_ror_id",
            headerName: "ROR id",
            width: 120,
            renderCell: (params) => params.row.organisation_ror_id !== null
                ? (
                    <Link
                        href={`${ROR_URL}${params.row.organisation_ror_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {params.row.organisation_ror_id}
                    </Link>
                )
                : "—",
        },
        { field: "user_count", headerName: "Users", width: 90, align: "center", headerAlign: "center" },
        {
            field: "organisation_creation_utc_date_time",
            headerName: "Creation date",
            width: 130,
            valueGetter: (_value, row) =>
                row.organisation_creation_utc_date_time
                    ? new Date(row.organisation_creation_utc_date_time).toLocaleDateString()
                    : "",
        },
        {
            field: "organisation_modification_utc_date_time",
            headerName: "Modification date",
            width: 150,
            valueGetter: (_value, row) =>
                row.organisation_modification_utc_date_time
                    ? new Date(row.organisation_modification_utc_date_time).toLocaleDateString()
                    : "—",
        },
    ];

    const actionsDisabled = selectionCount === 0 || isActionRunning;

    return (
        <Box>
            {error && (
                <Box sx={{ mb: 2 }}>
                    <Alert severity="error" variant="outlined">
                        Failed to load organisations: <strong>{error}</strong>
                    </Alert>
                </Box>
            )}

            <Paper variant="outlined" sx={{ width: "100%", overflow: "hidden" }}>
                {/* 1. HEADER + FILTER CONTROLS */}
                <Box sx={{ p: 3, borderBottom: "1px solid #e0e0e0" }}>
                    <Typography variant="h6">Organisation list</Typography>

                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mt: 3, alignItems: "center" }}>
                        <TextField
                            size="small"
                            label="Search"
                            placeholder={SEARCH_PLACEHOLDERS[searchAttribute] ?? "Id (exact)"}
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            sx={{ width: 300 }}
                        />
                        <TextField
                            select
                            size="small"
                            label="Attribute"
                            value={searchAttribute}
                            onChange={(e) => setSearchAttribute(e.target.value)}
                            sx={{ width: 200 }}
                        >
                            <MenuItem value="organisation_name">Name</MenuItem>
                            <MenuItem value="organisation_edmo_id">EDMO id</MenuItem>
                            <MenuItem value="organisation_ror_id">ROR id</MenuItem>
                            <MenuItem value="organisation_id">Id</MenuItem>
                        </TextField>
                        <FormControlLabel
                            control={<Switch checked={unidentifiedOnly} onChange={(e) => setUnidentifiedOnly(e.target.checked)} />}
                            label="Without EDMO or ROR id only"
                        />
                    </Stack>
                </Box>

                {/* 2. SELECTION ACTIONS BAR */}
                <Box sx={{ p: 1.5, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1, backgroundColor: "#f5f5f5" }}>
                    <Typography variant="body2" fontWeight="bold">
                        {selectionCount} items selected
                        <InfoTooltip
                            title={
                                <Typography variant="caption" component="p">
                                    Click a row to rename the organisation or set its EDMO or ROR id. MERGE moves the users
                                    of the selected organisations to the one you keep and deletes the others. DELETE
                                    only removes organisations without users. USERS lists their users.
                                </Typography>
                            }
                        />
                    </Typography>
                    <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                        <Button
                            variant="text" color="inherit"
                            disabled={actionsDisabled || selectedRows.length < 2}
                            onClick={() => setMerging(selectedRows)}
                            startIcon={<MergeTypeIcon />}
                            sx={{ fontWeight: "bold" }}
                        >
                            MERGE
                        </Button>
                        <Button
                            variant="text" color="inherit"
                            disabled={actionsDisabled || selectedRows.length === 0}
                            onClick={openUsers}
                            startIcon={<PeopleAltIcon />}
                            sx={{ fontWeight: "bold" }}
                        >
                            USERS
                        </Button>
                        <Button
                            variant="text" color="error"
                            disabled={actionsDisabled}
                            onClick={handleDeleteOrganisations}
                            startIcon={<DeleteIcon />}
                            sx={{ fontWeight: "bold" }}
                        >
                            DELETE
                        </Button>
                    </Stack>
                </Box>

                {/* 3. TABLE */}
                <Box sx={{ width: "100%" }}>
                    <DataGrid
                        rows={rows}
                        columns={serverColumns(columns)}
                        getRowId={(row) => row.organisation_id}
                        checkboxSelection
                        disableRowSelectionExcludeModel
                        disableRowSelectionOnClick
                        onRowClick={(params: GridRowParams<AdminOrganisation>) => setEditing(params.row)}
                        getRowClassName={() => "row-clickable"}
                        loading={loading}
                        rowSelectionModel={selectionModel}
                        onRowSelectionModelChange={handleSelectionChange}
                        paginationMode="server"
                        {...gridProps}
                        rowCount={totalRows}
                        paginationModel={paginationModel}
                        onPaginationModelChange={setPaginationModel}
                        pageSizeOptions={buildPageSizeOptions()}
                        autoHeight
                        sx={{ "& .MuiDataGrid-row.row-clickable": { cursor: "pointer" } }}
                    />
                </Box>
            </Paper>

            <OrganisationEditDialog
                organisation={editing}
                onClose={() => setEditing(null)}
                onSaved={async (saved) => {
                    setEditing(null);
                    setSelectedRowsById((previous) => previous.has(saved.organisation_id)
                        ? new Map(previous).set(saved.organisation_id, saved)
                        : previous);
                    await refreshAfterChange();
                    showSnackbar(`Organisation "${saved.organisation_name}" saved.`, "success");
                }}
            />

            <OrganisationMergeDialog
                organisations={merging}
                onClose={() => setMerging(null)}
                onMerged={async (kept) => {
                    setMerging(null);
                    clearSelection();
                    await refreshAfterChange();
                    showSnackbar(`Organisations merged into "${kept.organisation_name}".`, "success");
                }}
            />

            <Snackbar open={snackbar.open} autoHideDuration={6000} onClose={closeSnackbar} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
                <Alert onClose={closeSnackbar} severity={snackbar.severity} variant="filled" sx={{ width: "100%" }}>
                    {snackbar.message}
                </Alert>
            </Snackbar>
        </Box>
    );
}
