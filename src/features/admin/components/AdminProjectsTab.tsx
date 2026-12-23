import { useMemo, useState } from "react";
import {
    Box, Typography, Button, TextField, MenuItem,
    Snackbar, Alert, Stack, IconButton, Tooltip, Paper, Chip
} from "@mui/material";

import FilterListIcon from "@mui/icons-material/FilterList";
import CloseIcon from "@mui/icons-material/Close";
import InfoTooltip from "@/shared/components/InfoTooltip";
import PrivacyStatusInfo from "@/shared/components/PrivacyStatusInfo";
import { BusyOverlay } from "@/shared/components/BusyOverlay";
import { countColumn } from "@/shared/components/countColumn";
import AssignmentIcon from "@mui/icons-material/Assignment";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import RefreshIcon from "@mui/icons-material/Refresh";

import { useNavigate, useSearchParams } from "react-router-dom";
import { DataGrid, type GridColDef, type GridRenderCellParams } from "@mui/x-data-grid";

import type { MinimalUserModel, Project, SearchFilter } from "@/features/projects/api/projects.api";
import { privacyLabel, privacySearchFilters, toPrivacyStatus, type PrivacyFilterValue } from "@/features/projects/utils/projectAccess";
import PrivacyFilterSelect from "@/features/projects/components/PrivacyFilterSelect";
import { useAdminProjectsTable } from "../hooks/useAdminProjectsTable";
import { buildPageSizeOptions } from "@/shared/utils/pageSizeOptions";
import { parseUserIdsParam } from "../utils/userFilterParams";

/** Comma-separated user names for a privilege array; "—" when empty. */
const renderPeopleCell = (users: MinimalUserModel[] | undefined) => {
    const names = (users ?? [])
        .map((user) => {
            // The backend builds user_name from the user's first/last name and can
            // return "undefined undefined" / "null null" when those are missing.
            // Strip those tokens, then fall back to the email, then a "#id" label,
            // so a nameless account never renders as "undefined undefined" or blank.
            const cleaned = user.user_name
                ?.replace(/\b(?:undefined|null)\b/g, "")
                .replace(/\s+/g, " ")
                .trim();
            if (cleaned) return cleaned;
            if (user.email?.trim()) return user.email.trim();
            return user.user_id != null ? `#${user.user_id}` : "";
        })
        .filter((name): name is string => Boolean(name));

    if (names.length === 0) {
        return <Typography variant="caption" color="text.secondary">—</Typography>;
    }

    return (
        <Tooltip title={names.join(", ")}>
            <Typography variant="body2" noWrap>{names.join(", ")}</Typography>
        </Tooltip>
    );
};

/**
 * AdminProjectsTab — the "PROJECTS" panel of the EcoPart administration page.
 *
 * Lists EVERY project (the admin scope, unlike the user-facing "My projects"
 * page) with server-side search + pagination through `useAdminProjectsTable`.
 * Bulk actions: DELETE, RECOMPUTE PIVOTS (one admin task for the selected UVP5
 * projects), plus the TASKS / USERS shortcuts that jump to the
 * matching admin tab pre-scoped to the selected project(s) — mirroring the
 * USERS tab's TASKS / PROJECTS shortcuts.
 */
export default function AdminProjectsTab() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();

    // When opened from the USERS tab (?users=1,2,3), scope the list to projects
    // where those users are manager OR member (backend `granted_users` filter).
    const userIds = useMemo(() => parseUserIdsParam(searchParams.get("users")), [searchParams]);
    // When opened from the TASKS tab (?project=1,2,3), scope the list to those
    // projects directly (the projects the selected task(s) belong to).
    const projectIds = useMemo(() => parseUserIdsParam(searchParams.get("project")), [searchParams]);
    const [privacyFilter, setPrivacyFilter] = useState<PrivacyFilterValue>("any");
    const extraFilters = useMemo<SearchFilter[]>(() => {
        const filters: SearchFilter[] = privacySearchFilters(privacyFilter);
        if (userIds.length > 0) {
            filters.push(userIds.length === 1
                ? { field: "granted_users", operator: "=", value: userIds[0] }
                : { field: "granted_users", operator: "IN", value: userIds });
        }
        if (projectIds.length > 0) {
            filters.push(projectIds.length === 1
                ? { field: "project_id", operator: "=", value: projectIds[0] }
                : { field: "project_id", operator: "IN", value: projectIds });
        }
        return filters;
    }, [userIds, projectIds, privacyFilter]);

    const clearFilter = (key: "users" | "project") => {
        const next = new URLSearchParams(searchParams);
        next.delete(key);
        setSearchParams(next, { replace: true });
    };

    const {
        projects, loading, totalRows, error,
        paginationModel, setPaginationModel,
        gridProps, serverColumns,
        selectedProjects, setSelectedProjects, selectedProjectIds, selectionCount,
        searchText, setSearchText,
        searchAttribute, setSearchAttribute,
        isActionRunning,
        handleDeleteProjects,
        isPivotStarting, handleRecomputePivots,
        snackbar, closeSnackbar
    } = useAdminProjectsTable(extraFilters);

    // TASKS / USERS bulk shortcuts: jump to the matching admin tab, scoped to the
    // selected project(s). The target tab reads the `?project=` query param and
    // applies the filter (task_project_id for tasks; for users it resolves the
    // projects to their manager + member user ids since the user search has no
    // project filter).
    const openFilteredTab = (tab: "tasks" | "users") => {
        if (selectedProjectIds.length === 0) return;
        navigate(`/admin/${tab}?project=${selectedProjectIds.join(",")}`);
    };

    const columns: GridColDef<Project>[] = [
        { field: "project_id", headerName: "ID", width: 80 },
        { field: "project_title", headerName: "Title", flex: 1.4, minWidth: 160 },
        { field: "instrument_model", headerName: "Instrument", width: 120 },
        {
            field: "ecotaxa_project_name",
            headerName: "EcoTaxa project",
            flex: 1.2,
            minWidth: 150,
            renderCell: (params: GridRenderCellParams<Project>) =>
                params.value ? (
                    <Typography variant="body2" noWrap>{params.value as string}</Typography>
                ) : (
                    <Chip
                        label="Not linked"
                        size="small"
                        variant="outlined"
                        sx={{ color: "text.secondary", borderColor: "divider" }}
                    />
                ),
        },
        { field: "root_folder_path", headerName: "Root path", flex: 1.2, minWidth: 150 },
        {
            field: "privacy_status",
            headerName: "Privacy",
            width: 130,
            renderHeader: () => (
                <Box component="span" sx={{ fontWeight: 500 }}>
                    Privacy
                    <PrivacyStatusInfo />
                </Box>
            ),
            renderCell: (params: GridRenderCellParams<Project>) => (
                <Chip label={privacyLabel(toPrivacyStatus(params.row.privacy_status))} size="small" variant="outlined" />
            ),
        },
        countColumn<Project>("nbr_sample", "Samples"),
        countColumn<Project>("nbr_ctd_sample", "Samples with CTD"),
        {
            field: "project_creation_utc_date_time",
            headerName: "Creation date",
            width: 130,
            valueGetter: (_value, row) =>
                row.project_creation_utc_date_time
                    ? new Date(row.project_creation_utc_date_time).toLocaleDateString()
                    : "",
        },
        {
            field: "project_modification_utc_date_time",
            headerName: "Modification date",
            width: 150,
            valueGetter: (_value, row) =>
                row.project_modification_utc_date_time
                    ? new Date(row.project_modification_utc_date_time).toLocaleDateString()
                    : "—",
        },
        {
            field: "managers",
            headerName: "Managers",
            flex: 1,
            minWidth: 140,
            sortable: false,
            renderCell: (params: GridRenderCellParams<Project>) => renderPeopleCell(params.row.managers),
        },
        {
            field: "members",
            headerName: "Members",
            flex: 1,
            minWidth: 140,
            sortable: false,
            renderCell: (params: GridRenderCellParams<Project>) => renderPeopleCell(params.row.members),
        },
    ];

    // Numeric exact-match attributes (project id, manager / member user id) get an
    // "id (exact)" placeholder; the LIKE text attributes get the generic one.
    const isNumericAttribute = ["project_id", "managers", "members"].includes(searchAttribute);

    const actionsDisabled = selectionCount === 0 || isActionRunning || isPivotStarting;

    return (
        <Box>
            {error && (
                <Box sx={{ mb: 2 }}>
                    <Alert severity="error" variant="outlined">
                        Failed to load projects: <strong>{error}</strong>
                    </Alert>
                </Box>
            )}

            <Paper variant="outlined" sx={{ width: "100%", overflow: "hidden" }}>
                {/* 1. HEADER + FILTER CONTROLS */}
                <Box sx={{ p: 3, borderBottom: "1px solid #e0e0e0" }}>
                    <Typography variant="h6">Project list</Typography>

                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mt: 3, alignItems: "center" }}>
                        <TextField
                            size="small"
                            label="Search"
                            placeholder={isNumericAttribute ? "Search by id (exact)" : "Title, acronym, etc..."}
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
                            <MenuItem value="project_title">Title</MenuItem>
                            <MenuItem value="project_acronym">Acronym</MenuItem>
                            <MenuItem value="project_description">Description</MenuItem>
                            <MenuItem value="instrument_model">Instrument model</MenuItem>
                            <MenuItem value="serial_number">Serial number</MenuItem>
                            <MenuItem value="ecotaxa_project_name">EcoTaxa project</MenuItem>
                            <MenuItem value="cruise">Cruise</MenuItem>
                            <MenuItem value="ship">Ship</MenuItem>
                            {/* Filtering on the import folder is refused to non-admins only. */}
                            <MenuItem value="root_folder_path">Root path</MenuItem>
                            <MenuItem value="project_id">Project id</MenuItem>
                            {/* managers / members resolve a user id to the projects where
                                that user holds the privilege (backend-side). */}
                            <MenuItem value="managers">Manager (user id)</MenuItem>
                            <MenuItem value="members">Member (user id)</MenuItem>
                        </TextField>
                        <PrivacyFilterSelect value={privacyFilter} onChange={setPrivacyFilter} />
                        <Tooltip title="Advanced filters (coming soon)">
                            <span>
                                <IconButton disabled>
                                    <FilterListIcon />
                                </IconButton>
                            </span>
                        </Tooltip>
                        {userIds.length > 0 && (
                            <Chip
                                color="primary"
                                variant="outlined"
                                onDelete={() => clearFilter("users")}
                                label={
                                    userIds.length === 1
                                        ? `User #${userIds[0]}`
                                        : `${userIds.length} users`
                                }
                            />
                        )}
                        {projectIds.length > 0 && (
                            <Chip
                                color="primary"
                                variant="outlined"
                                onDelete={() => clearFilter("project")}
                                label={
                                    projectIds.length === 1
                                        ? `Project #${projectIds[0]}`
                                        : `${projectIds.length} projects`
                                }
                            />
                        )}
                    </Stack>
                </Box>

                {/* 2. SELECTION ACTIONS BAR */}
                <Box sx={{ p: 1.5, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1, backgroundColor: "#f5f5f5" }}>
                    <Typography variant="body2" fontWeight="bold">
                        {selectionCount} items selected
                        <InfoTooltip
                            title={
                                <Typography variant="caption" component="p">
                                    DELETE permanently deletes the selected projects, including their samples and any
                                    linked EcoTaxa project (this cannot be undone). RECOMPUTE PIVOTS rebuilds the particle
                                    pivot of every sample of the selected UVP5 projects, in one background task. TASKS / USERS
                                    open the matching admin tab filtered to the selected project(s).
                                </Typography>
                            }
                        />
                    </Typography>
                    <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
                        <Button
                            variant="text" color="inherit"
                            disabled={actionsDisabled}
                            onClick={handleDeleteProjects}
                            startIcon={<CloseIcon />}
                            sx={{ fontWeight: "bold" }}
                        >
                            DELETE
                        </Button>
                        <Button
                            variant="text" color="inherit"
                            disabled={actionsDisabled}
                            onClick={handleRecomputePivots}
                            startIcon={<RefreshIcon />}
                            sx={{ fontWeight: "bold" }}
                        >
                            RECOMPUTE PIVOTS
                        </Button>
                        {/* TASKS / USERS: jump to the matching admin tab, scoped to the
                            selected project(s). Disabled while nothing is selected. */}
                        <Button
                            variant="text" color="inherit"
                            disabled={actionsDisabled}
                            onClick={() => openFilteredTab("tasks")}
                            startIcon={<AssignmentIcon />}
                            sx={{ fontWeight: "bold" }}
                        >
                            TASKS
                        </Button>
                        <Button
                            variant="text" color="inherit"
                            disabled={actionsDisabled}
                            onClick={() => openFilteredTab("users")}
                            startIcon={<PeopleAltIcon />}
                            sx={{ fontWeight: "bold" }}
                        >
                            USERS
                        </Button>
                    </Stack>
                </Box>

                {/* 3. TABLE */}
                <Box sx={{ width: "100%" }}>
                    <DataGrid
                        rows={projects}
                        columns={serverColumns(columns)}
                        getRowId={(row) => row.project_id}
                        onRowClick={(params) => navigate(`/projects/${params.row.project_id}/stats`)}
                        checkboxSelection
                        disableRowSelectionExcludeModel
                        disableRowSelectionOnClick
                        loading={loading}
                        rowSelectionModel={selectedProjects}
                        onRowSelectionModelChange={setSelectedProjects}
                        paginationMode="server"
                        {...gridProps}
                        rowCount={totalRows}
                        paginationModel={paginationModel}
                        onPaginationModelChange={setPaginationModel}
                        pageSizeOptions={buildPageSizeOptions()}
                        autoHeight
                        sx={{ "& .MuiDataGrid-row": { cursor: "pointer" } }}
                    />
                </Box>
            </Paper>

            <BusyOverlay open={isActionRunning} message="Deleting project(s)…" />

            <Snackbar open={snackbar.open} autoHideDuration={6000} onClose={closeSnackbar} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
                <Alert onClose={closeSnackbar} severity={snackbar.severity} variant="filled" sx={{ width: "100%" }}>
                    {snackbar.message}
                </Alert>
            </Snackbar>
        </Box>
    );
}
