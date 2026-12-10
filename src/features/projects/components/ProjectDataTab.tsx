import React from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import {
    Box, Typography, Button, Divider, Snackbar, Alert, Stack, Tooltip, LinearProgress, Link, MenuItem, TextField
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close"; // Used for Delete based on mockup
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { DataGrid, type GridColDef, type GridRenderCellParams } from "@mui/x-data-grid";

import SectionCard from "@/shared/components/SectionCard";
import InfoTooltip from "@/shared/components/InfoTooltip";

// Scope of the destructive DELETE actions on this tab (user terms, no server internals).
const uvpDeleteInfoContent = (
    <Box>
        <Typography variant="caption" component="p">
            DELETE removes the selected UVP samples and their imported particle and image data from
            this EcoPart project, as well as the associated EcoTaxa samples. You are asked to confirm first. Samples still present in the source
            folder can be imported again from the Import tab.
        </Typography>
    </Box>
);

const ctdDeleteInfoContent = (
    <Box>
        <Typography variant="caption" component="p">
            DELETE removes the CTD file linked to the selected samples. The samples themselves are
            kept; only their attached CTD data is removed.
        </Typography>
    </Box>
);

const ecoTaxaDeleteInfoContent = (
    <Box>
        <Typography variant="caption" component="p" sx={{ mb: 1 }}>
            DELETE FROM ECOTAXA removes the selected samples from the linked EcoTaxa project, an
            external system, not only from EcoPart. You are asked to confirm first.
        </Typography>
        <Typography variant="caption" component="p">
            Click a sample to open it in EcoTaxa.
        </Typography>
    </Box>
);

import { UVP_SEARCH_ATTRIBUTES, useProjectDataTab, type UvpSearchAttribute } from "../hooks/useProjectDataTab";
import { QcValidationDialog } from "./QcValidationDialog";
import type { EcoTaxaSampleData, SampleData, CtdSampleData } from "../api/projects.api";
import { buildPageSizeOptions } from "@/shared/utils/pageSizeOptions";

interface ProjectDataTabProps {
    projectId: number;
    // Gates from useProjectAccess. The defaults (full access) keep the tab usable on its own.
    /** Samples may be listed at all; otherwise `hiddenDataNotice` is shown instead. */
    canSeeFigures?: boolean;
    /** The EcoTaxa and CTD lists are shown (members, managers, admins). */
    canImport?: boolean;
    /** The DELETE actions are offered (managers, admins). */
    canManage?: boolean;
    hiddenDataNotice?: React.ReactNode;
}

// Helper function to format YYYYMMDDHHMMSS strings into readable dates
const formatCompactDate = (dateString?: string) => {
    if (!dateString) return '—';
    // If it's already an ISO string (contains 'T')
    if (dateString.includes('T')) return dateString.split('T')[0];

    // If it's a compact string like 20200806221349
    if (dateString.length >= 8) {
        const year = dateString.substring(0, 4);
        const month = dateString.substring(4, 6);
        const day = dateString.substring(6, 8);
        return `${year}-${month}-${day}`;
    }
    return dateString;
};

export const ProjectDataTab: React.FC<ProjectDataTabProps> = ({ canSeeFigures = true, hiddenDataNotice, ...props }) => {
    if (!canSeeFigures) {
        return (
            <SectionCard>
                {hiddenDataNotice ?? (
                    <Typography variant="body2" color="text.secondary">
                        The samples of this project are not visible yet.
                    </Typography>
                )}
            </SectionCard>
        );
    }
    return <ProjectDataTabContent {...props} />;
};

const ProjectDataTabContent: React.FC<Omit<ProjectDataTabProps, "canSeeFigures" | "hiddenDataNotice">> = ({
    projectId,
    canImport = true,
    canManage = true,
}) => {
    const {
        uvpSamples, loadingUvp, totalUvpRows, uvpPaginationModel, setUvpPaginationModel,
        uvpGridProps, uvpServerColumns,
        selectedUvpSamples, setSelectedUvpSamples, uvpSelectionCount,
        uvpSearchText, setUvpSearchText, uvpSearchAttribute, setUvpSearchAttribute,

        ecoTaxaSamples, loadingEcoTaxa, totalEcoTaxaRows, ecoTaxaPaginationModel, setEcoTaxaPaginationModel,
        ecoTaxaGridProps, ecoTaxaServerColumns,
        selectedEcoTaxaSamples, setSelectedEcoTaxaSamples, ecoTaxaSelectionCount,

        ctdSamples, visibleCtdSamples, ctdSearchText, setCtdSearchText,
        loadingCtd, ctdPaginationModel, setCtdPaginationModel,
        selectedCtdSamples, setSelectedCtdSamples, ctdSelectionCount,

        uvpError, ecoTaxaError, ctdError,

        isActionRunning,
        handleDeleteUvpSamples, handleDeleteEcoTaxaSamples, handleDeleteCtdSamples,
        qcValidation, selectedPendingUvpSamples, handleOpenQcValidation, handleValidateQc,
        selectedUvpSampleIds,
        buildEcoTaxaSampleUrl,
        snackbar, closeSnackbar
    } = useProjectDataTab(projectId, { withLinkedSamples: canImport });
    const navigate = useNavigate();

    // --- DATAGRID COLUMNS DEFINITIONS ---

    const uvpSamplesColumns: GridColDef<SampleData>[] = [
        {
            field: "sample_name", headerName: "Sample name", flex: 1.5, minWidth: 150,
            renderCell: (params: GridRenderCellParams<SampleData>) => (
                <Link component={RouterLink} to={`/projects/${projectId}/samples/${params.row.sample_id}`} underline="hover">
                    {params.row.sample_name}
                </Link>
            ),
        },
        {
            field: "sampling_utc_date_time",
            headerName: "Date",
            flex: 1,
            minWidth: 120,
            // Dates are formatted for readability
            valueGetter: (_value, row) => formatCompactDate(row.sampling_utc_date_time)
        },
        { field: "filename", headerName: "Raw file name", flex: 1.5, minWidth: 150, valueGetter: (_value, row) => row.filename || '—' },
        { field: "sample_type_label", headerName: "Type", flex: 1, minWidth: 100, valueGetter: (_value, row) => row.sample_type_label || '—' },
        { field: "comment", headerName: "Comment", flex: 1.5, minWidth: 150, valueGetter: (_value, row) => row.comment || '—' },
        {
            field: "ctd_imported", headerName: "Linked CTD", flex: 1, minWidth: 100, align: 'center', headerAlign: 'center', renderCell: (params) => (
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                    <Typography variant="body2" color={params.row.ctd_imported ? "textPrimary" : "error"}>
                        {params.row.ctd_imported ? "YES" : "NO"}
                    </Typography>
                </Box>
            )
        },
        {
            field: "visual_qc_status_label",
            headerName: "QC state",
            width: 90,
            align: 'center',
            renderCell: (params: GridRenderCellParams<SampleData>) => {
                const isWarning = params.row.visual_qc_status_label !== "VALIDATED";
                return isWarning ? (
                    <Tooltip title={params.row.visual_qc_status_label || "Warning"}>
                        <WarningAmberIcon color="warning" fontSize="small" />
                    </Tooltip>
                ) : (
                    <Tooltip title="Validated">
                        <CheckCircleIcon color="success" fontSize="small" />
                    </Tooltip>
                );
            },
        },
    ];

    const ctdSamplesColumns: GridColDef<CtdSampleData>[] = [
        { field: "sample_name", headerName: "Sample name", flex: 1.8, minWidth: 180 },
        { field: "ctd_import_utc_date_time", headerName: "Import date", flex: 1.4, minWidth: 150, valueGetter: (_value, row) => formatCompactDate(row.ctd_import_utc_date_time) },
        { field: "file_extension", headerName: "File type", flex: 1, minWidth: 100, valueGetter: (_value, row) => row.file_extension || "—" },
    ];

    const ecoTaxaSamplesColumns: GridColDef<EcoTaxaSampleData>[] = [
        { field: "sample_name", headerName: "Sample name", flex: 2, minWidth: 200 },
        { field: "ecotaxa_sample_id", headerName: "EcoTaxa sample ID", flex: 1.5, minWidth: 150, valueGetter: (_value, row) => row.ecotaxa_sample_id || '—' },
        { field: "nb_objects", headerName: "Number of objects", flex: 1, minWidth: 120, valueGetter: (_value, row) => row.nb_objects ?? 0 },
        {
            field: "progress",
            headerName: "Classification progress",
            flex: 2,
            minWidth: 200,
            renderCell: (params) => {
                // An object is "classified" once it leaves the unclassified state
                // (predicted, validated or dubious). nb_objects is the sum of the four counts.
                const total = params.row.nb_objects ?? 0;
                const classified = total - (params.row.nb_unclassified ?? 0);
                const progress = total > 0 ? Math.round((classified / total) * 100) : 0;
                return (
                    <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%' }}>
                        <Box sx={{ width: '100%', mr: 1 }}>
                            <LinearProgress variant="determinate" value={progress} color={progress === 100 ? "success" : "primary"} sx={{ height: 10, borderRadius: 1 }} />
                        </Box>
                        <Box sx={{ minWidth: 35 }}>
                            <Typography variant="body2" color="text.secondary">{`${progress}%`}</Typography>
                        </Box>
                    </Box>
                )
            }
        },
    ];

    // --- REUSABLE STYLES & COMPONENTS ---
    const renderEmptyState = (message: string, isError = false) => (
        <Box sx={{
            border: '1px dashed',
            borderColor: isError ? 'error.main' : '#e0e0e0',
            borderRadius: 1, py: 4, textAlign: 'center',
            color: isError ? 'error.main' : 'text.secondary', mb: 2,
        }}>
            {message}
        </Box>
    );

    return (
        <SectionCard>
            {/* UVP SAMPLES SECTION */}
            <Box sx={{ mb: 6 }}>
                <Box sx={{ mb: 2 }}>
                    <Typography variant="h6">
                        UVP samples
                        {canManage && <InfoTooltip title={uvpDeleteInfoContent} />}
                    </Typography>
                </Box>

                {(totalUvpRows > 0 || uvpSearchText !== "") && (
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2 }}>
                        <TextField
                            size="small"
                            label="Search"
                            value={uvpSearchText}
                            onChange={(e) => setUvpSearchText(e.target.value)}
                            sx={{ width: { xs: "100%", sm: 300 } }}
                        />
                        <TextField
                            select
                            size="small"
                            label="Attribute"
                            value={uvpSearchAttribute}
                            onChange={(e) => setUvpSearchAttribute(e.target.value as UvpSearchAttribute)}
                            sx={{ width: { xs: "100%", sm: 200 } }}
                        >
                            {UVP_SEARCH_ATTRIBUTES.map(({ value, label }) => (
                                <MenuItem key={value} value={value}>{label}</MenuItem>
                            ))}
                        </TextField>
                    </Stack>
                )}

                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'grey.100', p: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                    <Typography variant="body2" fontWeight="bold">{uvpSelectionCount} items selected</Typography>
                    <Stack direction="row" spacing={2}>
                        {/* Their QC graphs and status, in the QC tab: validated, rejected or put back to pending there. */}
                        <Button
                            variant="text"
                            color="primary"
                            disabled={selectedUvpSampleIds.length === 0}
                            onClick={() => navigate(`/projects/${projectId}/qc`, { state: { qcSampleIds: selectedUvpSampleIds } })}
                            startIcon={<FactCheckIcon />}
                            sx={{ fontWeight: 'bold' }}
                        >
                            REVIEW QC{selectedUvpSampleIds.length > 0 ? ` (${selectedUvpSampleIds.length})` : ""}
                        </Button>
                        {/* QC validation is member-level, like the Validate QC button of a sample. */}
                        {canImport && (
                            <Tooltip title={uvpSelectionCount > 0 && selectedPendingUvpSamples.length === 0 ? "The selected samples are already validated." : ""}>
                                <span>
                                    <Button variant="text" color="success" disabled={selectedPendingUvpSamples.length === 0 || isActionRunning} onClick={handleOpenQcValidation} startIcon={<FactCheckIcon />} sx={{ fontWeight: 'bold' }}>
                                        VALIDATE QC{selectedPendingUvpSamples.length > 0 ? ` (${selectedPendingUvpSamples.length})` : ""}
                                    </Button>
                                </span>
                            </Tooltip>
                        )}
                        {canManage && (
                            <Button variant="text" color="inherit" disabled={uvpSelectionCount === 0 || isActionRunning} onClick={handleDeleteUvpSamples} startIcon={<CloseIcon />} sx={{ fontWeight: 'bold', color: 'text.secondary' }}>
                                DELETE
                            </Button>
                        )}
                    </Stack>
                </Box>

                {uvpSamples.length === 0 ? (
                    renderEmptyState(
                        loadingUvp ? "Loading UVP samples..."
                            : uvpError ? `Failed to load UVP samples (${uvpError})`
                                : uvpSearchText.trim() !== "" ? "No sample matches the search."
                                    : "No samples imported.",
                        !loadingUvp && !!uvpError
                    )
                ) : (
                    <Box sx={{ width: '100%', mb: 1 }}>
                        <DataGrid<SampleData>
                            rows={uvpSamples}
                            columns={uvpServerColumns(uvpSamplesColumns)}
                            getRowId={(row) => row.sample_id}
                            checkboxSelection
                            disableRowSelectionExcludeModel
                            disableRowSelectionOnClick
                            loading={loadingUvp}
                            rowSelectionModel={selectedUvpSamples}
                            onRowSelectionModelChange={(newSelection) => setSelectedUvpSamples(newSelection)}
                            paginationMode="server"
                            rowCount={totalUvpRows}
                            paginationModel={uvpPaginationModel}
                            onPaginationModelChange={setUvpPaginationModel}
                            {...uvpGridProps}
                            pageSizeOptions={buildPageSizeOptions()}
                            autoHeight
                        />
                    </Box>
                )}
            </Box>

            {/* The EcoTaxa and CTD lists are member-level: a user without privilege gets the UVP samples only. */}
            {canImport && (
                <>
                    <Divider sx={{ my: 4 }} />

                    {/* CTD SAMPLES SECTION */}
                    <Box sx={{ mb: 6 }}>
                        <Box sx={{ mb: 2 }}>
                            <Typography variant="h6">
                                Links with CTD samples
                                {canManage && <InfoTooltip title={ctdDeleteInfoContent} />}
                            </Typography>
                        </Box>

                        {ctdSamples.length > 0 && (
                            <TextField
                                size="small"
                                label="Search by sample name"
                                value={ctdSearchText}
                                onChange={(e) => setCtdSearchText(e.target.value)}
                                sx={{ width: { xs: "100%", sm: 300 }, mb: 2 }}
                            />
                        )}

                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'grey.100', p: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                            <Typography variant="body2" fontWeight="bold">{ctdSelectionCount} items selected</Typography>
                            {canManage && (
                                <Button variant="text" color="inherit" disabled={ctdSelectionCount === 0 || isActionRunning} startIcon={<CloseIcon />} onClick={handleDeleteCtdSamples} sx={{ fontWeight: 'bold', color: 'text.secondary' }}>
                                    DELETE
                                </Button>
                            )}
                        </Box>
                        {visibleCtdSamples.length === 0 ? (
                            renderEmptyState(
                                loadingCtd ? "Loading CTD samples..."
                                    : ctdError ? `Failed to load CTD samples (${ctdError})`
                                        : ctdSamples.length > 0 ? "No sample matches the search."
                                            : "No CTD samples imported.",
                                !loadingCtd && !!ctdError
                            )
                        ) : (
                            <Box sx={{ width: '100%', mb: 1 }}>
                                <DataGrid<CtdSampleData>
                                    rows={visibleCtdSamples}
                                    columns={ctdSamplesColumns}
                                    getRowId={(row) => row.sample_name}
                                    checkboxSelection
                                    disableRowSelectionExcludeModel
                                    disableRowSelectionOnClick
                                    loading={loadingCtd}
                                    rowSelectionModel={selectedCtdSamples}
                                    onRowSelectionModelChange={(newSelection) => setSelectedCtdSamples(newSelection)}
                                    paginationModel={ctdPaginationModel}
                                    onPaginationModelChange={setCtdPaginationModel}
                                    pageSizeOptions={buildPageSizeOptions()}
                                    autoHeight
                                />
                            </Box>
                        )}
                    </Box>

                    <Divider sx={{ my: 4 }} />

                    {/* ECOTAXA SAMPLES SECTION */}
                    <Box sx={{ mb: 4 }}>
                        <Box sx={{ mb: 2 }}>
                            <Typography variant="h6">
                                Links with EcoTaxa samples
                                <InfoTooltip title={ecoTaxaDeleteInfoContent} />
                            </Typography>
                        </Box>

                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'grey.100', p: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                            <Typography variant="body2" fontWeight="bold">{ecoTaxaSelectionCount} items selected</Typography>
                            <Stack direction="row" spacing={2}>
                                {canManage && (
                                    <Button variant="text" color="inherit" disabled={ecoTaxaSelectionCount === 0 || isActionRunning} onClick={handleDeleteEcoTaxaSamples} startIcon={<CloseIcon />} sx={{ fontWeight: 'bold', color: 'text.secondary' }}>
                                        DELETE FROM ECOTAXA
                                    </Button>
                                )}
                            </Stack>
                        </Box>

                        {ecoTaxaSamples.length === 0 ? (
                            renderEmptyState(
                                loadingEcoTaxa ? "Loading EcoTaxa samples..."
                                    : ecoTaxaError ? `Failed to load EcoTaxa samples (${ecoTaxaError})`
                                        : "No samples imported into ecotaxa.",
                                !loadingEcoTaxa && !!ecoTaxaError
                            )
                        ) : (
                            <Box sx={{ width: '100%', mb: 1 }}>
                                <DataGrid<EcoTaxaSampleData>
                                    rows={ecoTaxaSamples}
                                    columns={ecoTaxaServerColumns(ecoTaxaSamplesColumns)}
                                    getRowId={(row) => row.sample_name} // Backend expects sample_name array for deletion
                                    onRowClick={(params) => {
                                        const url = buildEcoTaxaSampleUrl(params.row);
                                        if (url) window.open(url, "_blank", "noopener,noreferrer");
                                    }}
                                    checkboxSelection
                                    disableRowSelectionExcludeModel
                                    disableRowSelectionOnClick
                                    loading={loadingEcoTaxa}
                                    rowSelectionModel={selectedEcoTaxaSamples}
                                    onRowSelectionModelChange={(newSelection) => setSelectedEcoTaxaSamples(newSelection)}
                                    paginationMode="server"
                                    rowCount={totalEcoTaxaRows}
                                    paginationModel={ecoTaxaPaginationModel}
                                    onPaginationModelChange={setEcoTaxaPaginationModel}
                                    {...ecoTaxaGridProps}
                                    pageSizeOptions={buildPageSizeOptions()}
                                    autoHeight
                                    sx={{ '& .MuiDataGrid-row': { cursor: buildEcoTaxaSampleUrl(ecoTaxaSamples[0]!) ? 'pointer' : 'default' } }}
                                />
                            </Box>
                        )}
                    </Box>
                </>
            )}

            <QcValidationDialog
                open={qcValidation.isOpen}
                onClose={qcValidation.close}
                samples={qcValidation.samples}
                graphs={qcValidation.graphs}
                page={qcValidation.page}
                pageCount={qcValidation.pageCount}
                pageSamples={qcValidation.pageSamples}
                onPageChange={qcValidation.setPage}
                reviewedNames={qcValidation.reviewedNames}
                onSamplesReviewed={qcValidation.markReviewed}
                onRemoveSample={qcValidation.removeSample}
                onRetrySample={qcValidation.retrySample}
                isValidating={qcValidation.isValidating}
                validatedCount={qcValidation.validatedCount}
                onValidate={handleValidateQc}
            />

            <Snackbar open={snackbar.open} autoHideDuration={6000} onClose={closeSnackbar} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
                <Alert onClose={closeSnackbar} severity={snackbar.severity} variant="filled" sx={{ width: "100%" }}>
                    {snackbar.message}
                </Alert>
            </Snackbar>
        </SectionCard>
    );
};