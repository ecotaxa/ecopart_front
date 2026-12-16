import { useState } from "react";
import {
    Box,
    Typography,
    Button,
    TextField,
    Stack,
    Chip,
    InputAdornment,
    Menu,
    MenuItem,
    IconButton,
    Alert,
    Snackbar,
    Tooltip
} from "@mui/material";
import {
    DataGrid,
    type GridColDef,
    type GridRenderCellParams,
    type GridRowParams,
} from "@mui/x-data-grid";

import AddIcon from "@mui/icons-material/Add";
import SearchIcon from "@mui/icons-material/Search";
import FilterListIcon from "@mui/icons-material/FilterList";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import FileDownloadIcon from "@mui/icons-material/FileDownload";

import { useNavigate } from "react-router-dom";
import SectionCard from "@/shared/components/SectionCard";
import PrivacyStatusInfo from "@/shared/components/PrivacyStatusInfo";
import { countColumn } from "@/shared/components/countColumn";
import { BusyOverlay } from "@/shared/components/BusyOverlay";
import type { Project } from "../api/projects.api";
import { type ProjectsScope, useProjectsTable } from "../hooks/useProjectsTable";
import { getProjectAccess, getProjectRole, privacyLabel, roleLabel, toPrivacyStatus } from "../utils/projectAccess";
import PrivacyFilterSelect from "../components/PrivacyFilterSelect";
import ProjectQcStateCell from "../components/ProjectQcStateCell";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { buildPageSizeOptions } from "@/shared/utils/pageSizeOptions";
import { pageHeaderSx } from "@/shared/layout/pageLayout";
import AppPageContainer from "@/shared/layout/AppPageContainer";
import { projectsExportSelection, saveExploreSelection, type ExportPageOrigin } from "@/features/explore/utils/exportSelection";

/**
 * ProjectsPage Component
 *
 * Displays a paginated list of projects with filtering, searching, and selection capabilities.
 * It integrates with the `useProjectsTable` hook for server-side data fetching.
 */
export default function ProjectsPage() {
    const navigate = useNavigate();

    // ---------------------------------------------------------------------------
    // Auth State
    // ---------------------------------------------------------------------------
    const currentUser = useAuthStore((s) => s.user);

    // ---------------------------------------------------------------------------
    // State Management (via Custom Hook)
    // ---------------------------------------------------------------------------
    const {
        projects,
        loading,
        totalRows,
        error,
        searchText,
        setSearchText,
        searchAttribute,
        setSearchAttribute,
        selectedFilter,
        setSelectedFilter,
        privacyFilter,
        setPrivacyFilter,
        paginationModel,
        setPaginationModel,
        gridProps,
        serverColumns,
        rowSelectionModel,
        setRowSelectionModel,
        isActionRunning,
        handleDeleteProjects,
        snackbar,
        closeSnackbar
    } = useProjectsTable();

    // ---------------------------------------------------------------------------
    // Local UI State
    // ---------------------------------------------------------------------------
    const [filterAnchorEl, setFilterAnchorEl] = useState<HTMLButtonElement | null>(null);
    const openFilter = Boolean(filterAnchorEl);

    // ---------------------------------------------------------------------------
    // Event Handlers
    // ---------------------------------------------------------------------------
    const handleFilterClick = (event: React.MouseEvent<HTMLButtonElement>) => {
        setFilterAnchorEl(event.currentTarget);
    };

    const handleFilterClose = (filterValue?: ProjectsScope) => {
        setFilterAnchorEl(null);
        if (filterValue) {
            setSelectedFilter(filterValue);
        }
    };

    const handleExploreSelection = () => {
        const joinedIds = Array.from(rowSelectionModel.ids).join(",");
        navigate(`/explore?projects=${joinedIds}`);
    };

    // Straight to the export page, on every sample of the selected projects; the page tells
    // which projects the user may not export and how to ask for access.
    const handleExportSelection = () => {
        saveExploreSelection(projectsExportSelection(selectedProjectIds));
        const backTo: ExportPageOrigin = { path: "/projects", label: "Back to projects" };
        navigate("/explore/export", { state: { backTo } });
    };

    const handleClearSelection = () => {
        setRowSelectionModel({ type: "include", ids: new Set() });
    };

    const handleRowClick = (params: GridRowParams<Project>) => {
        navigate(`/projects/${params.row.project_id}/stats`);
    };

    const selectedProjectIds =
        rowSelectionModel.type === "exclude" ? [] : Array.from(rowSelectionModel.ids).map(Number);

    // Deleting a project is a manager-only action server-side (admins aside), so
    // DELETE stays disabled while the selection holds a project the current user
    // may not manage. Selected ids whose row is no longer loaded (picked on an
    // earlier page) are left for the server to accept or reject.
    const canDeleteSelection =
        selectedProjectIds.length > 0 &&
        selectedProjectIds.every((projectId) => {
            const project = projects.find((candidate) => candidate.project_id === projectId);
            return !project || getProjectAccess(project, currentUser).can.manage;
        });

    // EXPORT SELECTION needs one project the user may export at least; as for DELETE, a
    // selected project not loaded here is left for the export page to judge.
    const canExportSelection = selectedProjectIds.some((projectId) => {
        const project = projects.find((candidate) => candidate.project_id === projectId);
        return !project || getProjectAccess(project, currentUser).can.export_particles;
    });

    // ---------------------------------------------------------------------------
    // DataGrid Columns Configuration
    // ---------------------------------------------------------------------------
    const columns: GridColDef[] = [
        {
            field: "project_title",
            headerName: "Title",
            flex: 1.5,
            renderCell: (params: GridRenderCellParams<Project>) => (
                <span style={{ fontWeight: 500 }}>
                    {params.value} <span style={{ color: "#888" }}>[{params.row.project_id}]</span>
                </span>
            ),
        },
        { field: "instrument_model", headerName: "Instrument", flex: 1 },
        {
            field: "ecotaxa_project_name",
            headerName: "EcoTaxa Project",
            flex: 1.5,
            align: "center",
            headerAlign: "center",
            renderCell: (params) =>
                params.value ? (
                    <Typography variant="body2">{params.value}</Typography>
                ) : (
                    <Chip
                        label="Not linked"
                        size="small"
                        variant="outlined"
                        color="default"
                        sx={{ color: "text.secondary", borderColor: "divider" }}
                    />
                ),
        },
        { field: "root_folder_path", headerName: "Root folder", flex: 2 },
        countColumn<Project>("nbr_sample", "Samples"),
        countColumn<Project>("nbr_ctd_sample", "Samples with CTD"),
        {
            field: "privilege",
            headerName: "Privilege",
            width: 120,
            renderCell: (params: GridRenderCellParams<Project>) => {
                const privilege = roleLabel(getProjectRole(params.row, currentUser));
                return privilege ? (
                    <Chip
                        label={privilege}
                        size="small"
                        sx={{
                            backgroundColor: "#e0e0e0",
                            fontWeight: "bold",
                        }}
                    />
                ) : (
                    <Typography variant="caption" color="text.secondary">
                        -
                    </Typography>
                );
            },
        },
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
        {
            field: "qc_state",
            headerName: "QC state",
            width: 150,
            renderCell: (params: GridRenderCellParams<Project>) => (
                <ProjectQcStateCell projectId={params.row.project_id} qcState={params.row.qc_state} warnings={params.row.qc_warnings} />
            ),
        },
    ];

    // ---------------------------------------------------------------------------
    // Render
    // ---------------------------------------------------------------------------
    return (
        <>
            <AppPageContainer>
                <Box sx={{ ...pageHeaderSx, textAlign: "center" }}>
                    <Typography variant="h4" gutterBottom>
                        My projects
                    </Typography>
                </Box>

                {error && (
                    <Box sx={{ mb: 2 }}>
                        <Alert severity="error" variant="outlined">
                            Failed to load projects from server: <strong>{error}</strong>
                        </Alert>
                    </Box>
                )}

                {/* SINGLE CARD: header + controls, then the table */}
                <SectionCard sx={{ p: 0, overflow: "hidden" }}>
                    {/* HEADER + FILTER CONTROLS */}
                    <Box sx={{ p: 3, borderBottom: "1px solid", borderColor: "divider" }}>
                        <Typography variant="body2" color="text.secondary">
                            {selectedFilter === "Everything"
                                ? "Every project; data access depends on the privacy status and your privilege"
                                : "Projects in which you have privilege"}
                        </Typography>

                        <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mt: 3, alignItems: "center" }}>
                            <TextField
                                size="small"
                                sx={{ flexGrow: 1 }}
                                placeholder={searchAttribute === "project_id" ? "Search by ID (exact)" : "Search..."}
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                                slotProps={{
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchIcon color="action" />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />

                            <TextField
                                select
                                label="Attribute"
                                value={searchAttribute}
                                onChange={(e) => setSearchAttribute(e.target.value)}
                                size="small"
                                sx={{ width: 210 }}
                            >
                                {/* Labels mirror the real backend field they filter on
                                (see PublicProjectResponse). */}
                                <MenuItem value="project_id">ID</MenuItem>
                                <MenuItem value="project_title">Title</MenuItem>
                                <MenuItem value="project_acronym">Acronym</MenuItem>
                                <MenuItem value="project_description">Description</MenuItem>
                                <MenuItem value="cruise">Cruise</MenuItem>
                                <MenuItem value="ship">Ship</MenuItem>
                                <MenuItem value="instrument_model">Instrument model</MenuItem>
                                <MenuItem value="serial_number">Serial number</MenuItem>
                                <MenuItem value="data_owner_name">Owner name</MenuItem>
                                <MenuItem value="data_owner_email">Owner email</MenuItem>
                                <MenuItem value="operator_name">Operator name</MenuItem>
                                <MenuItem value="operator_email">Operator email</MenuItem>
                                <MenuItem value="chief_scientist_name">Chief scientist name</MenuItem>
                                <MenuItem value="chief_scientist_email">Chief scientist email</MenuItem>
                                <MenuItem value="ecotaxa_project_name">EcoTaxa project</MenuItem>
                            </TextField>

                            <PrivacyFilterSelect value={privacyFilter} onChange={setPrivacyFilter} />

                            <Button startIcon={<FilterListIcon />} color="inherit" onClick={handleFilterClick} sx={{ whiteSpace: 'nowrap' }}>
                                {selectedFilter === "All" ? "All My Projects" :
                                    selectedFilter === "Manager" ? "My Managed Projects" :
                                        selectedFilter === "Everything" ? "All projects" :
                                            `Filter: ${selectedFilter}`}
                            </Button>

                            <Menu anchorEl={filterAnchorEl} open={openFilter} onClose={() => handleFilterClose()}>
                                <MenuItem onClick={() => handleFilterClose("All")}>All My Projects</MenuItem>
                                <MenuItem onClick={() => handleFilterClose("Manager")}>My Managed Projects</MenuItem>
                                <MenuItem onClick={() => handleFilterClose("Validated")}>Validated QC</MenuItem>
                                <MenuItem onClick={() => handleFilterClose("Everything")}>All projects</MenuItem>
                            </Menu>

                            <Button variant="contained" startIcon={<AddIcon />} onClick={() => navigate("/new-project")} sx={{ whiteSpace: 'nowrap' }}>
                                NEW PROJECT
                            </Button>
                        </Stack>
                    </Box>

                    <Box
                        sx={{
                            p: 2,
                            backgroundColor: "grey.100",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            borderBottom: "1px solid",
                            borderColor: "divider",
                        }}
                    >
                        <Stack direction="row" alignItems="center" spacing={2}>
                            <IconButton
                                size="small"
                                onClick={handleClearSelection}
                                title="Clear selection"
                                disabled={rowSelectionModel.ids.size === 0}
                            >
                                <CloseIcon fontSize="small" />
                            </IconButton>
                            <Typography fontWeight="bold">{rowSelectionModel.ids.size} items selected</Typography>
                        </Stack>

                        <Stack direction="row" alignItems="center" spacing={1}>
                            {/* DELETE is a manager-only action: the tooltip says why it is
                                greyed out when the selection is not deletable. */}
                            <Tooltip
                                title={
                                    rowSelectionModel.ids.size === 0
                                        ? "Select at least one project"
                                        : canDeleteSelection
                                            ? "Permanently delete the selected project(s), their samples and any linked EcoTaxa project"
                                            : "Only a project manager can delete a project"
                                }
                            >
                                <span>
                                    <Button
                                        color="inherit"
                                        startIcon={<DeleteOutlineIcon />}
                                        onClick={handleDeleteProjects}
                                        disabled={!canDeleteSelection || isActionRunning}
                                        sx={{ fontWeight: "bold" }}
                                    >
                                        DELETE
                                    </Button>
                                </span>
                            </Tooltip>

                            <Button
                                color="inherit"
                                endIcon={<ArrowForwardIcon />}
                                onClick={handleExploreSelection}
                                disabled={rowSelectionModel.ids.size === 0}
                                sx={{ fontWeight: "bold" }}
                            >
                                EXPLORE SELECTION
                            </Button>

                            <Tooltip
                                title={
                                    selectedProjectIds.length === 0
                                        ? "Select at least one project"
                                        : canExportSelection
                                            ? "Export the samples of the selected project(s): binned export or archive recovery"
                                            : "None of the selected projects can be exported yet: they are private or visible, and you are not a member"
                                }
                            >
                                <span>
                                    <Button
                                        color="inherit"
                                        startIcon={<FileDownloadIcon />}
                                        onClick={handleExportSelection}
                                        disabled={!canExportSelection}
                                        sx={{ fontWeight: "bold" }}
                                    >
                                        EXPORT SELECTION
                                    </Button>
                                </span>
                            </Tooltip>
                        </Stack>
                    </Box>

                    <Box sx={{ height: 600 }}>
                        <DataGrid
                            rows={projects}
                            columns={serverColumns(columns)}
                            getRowId={(row) => row.project_id}
                            pagination
                            paginationMode="server"
                            {...gridProps}
                            rowCount={totalRows}
                            paginationModel={paginationModel}
                            onPaginationModelChange={setPaginationModel}
                            checkboxSelection
                            disableRowSelectionExcludeModel
                            rowSelectionModel={rowSelectionModel}
                            onRowSelectionModelChange={setRowSelectionModel}
                            loading={loading}
                            pageSizeOptions={buildPageSizeOptions()}
                            disableRowSelectionOnClick
                            onRowClick={handleRowClick}
                            sx={{ "& .MuiDataGrid-row": { cursor: "pointer" } }}
                        />
                    </Box>
                </SectionCard>
            </AppPageContainer>

            <BusyOverlay open={isActionRunning} message="Deleting project(s)…" />

            <Snackbar
                open={snackbar.open}
                autoHideDuration={6000}
                onClose={closeSnackbar}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
            >
                <Alert onClose={closeSnackbar} severity={snackbar.severity} variant="filled" sx={{ width: "100%" }}>
                    {snackbar.message}
                </Alert>
            </Snackbar>
        </>
    );
}