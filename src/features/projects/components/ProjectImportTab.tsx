import React from "react";
import {
    Box, Typography, Button, Switch, FormControlLabel,
    TextField, Divider, Snackbar, Alert, InputAdornment, Tooltip,
} from "@mui/material";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorIcon from "@mui/icons-material/Error";
import { DataGrid, type GridColDef, type GridRenderCellParams } from "@mui/x-data-grid";

import { ecotaxaColors } from "@/theme";
import SectionCard from "@/shared/components/SectionCard";
import InfoTooltip from "@/shared/components/InfoTooltip";

import { useProjectImportTab } from "../hooks/useProjectImportTab";
import type { ImportableRawSample, ImportableCtdSample } from "../api/projects.api";
import { QcReviewDialog } from "./QcReviewDialog";
import { buildPageSizeOptions } from "@/shared/utils/pageSizeOptions";
import { pageSelectionCheckboxColumn } from "@/shared/components/pageSelectionColumn";

interface ProjectImportTabProps {
    projectId: number;
}

// What a sample import does and which data/options apply (user terms, no server internals).
const sampleImportInfoContent = (
    <Box>
        <Typography variant="caption" component="p" sx={{ mb: 1 }}>
            Imports the selected samples into the project. A sample can only be imported if its
            source data is present and passes basic quality checks; any missing or invalid sample
            stops the import (nothing is imported).
        </Typography>
        <Typography variant="caption" component="p" sx={{ fontWeight: 600 }}>
            What is imported, per instrument:
        </Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            <li>
                <strong>UVP5:</strong> for each sample, the processed cast data plus its metadata
                and configuration (instrument header, cruise info, UVP5 settings, install configuration).
            </li>
            <li>
                <strong>UVP6:</strong> for each sample, the particle data and the images/vignettes.
            </li>
        </Box>
        <Typography variant="caption" component="p" sx={{ mt: 1, fontWeight: 600 }}>
            Options:
        </Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            <li>
                In the import QC preview, the samples whose graphs you went through can be imported as
                visually QC-validated right away; the others stay pending, and <strong>"Import &amp; pending"</strong>
                {" "}leaves them all pending. A pending sample is reviewed later in its Quality checks tab.
            </li>
            <li>
                <strong>"Enable automatic backup of the raw project at every import":</strong> also run a
                project backup once the import succeeds (skipped if the import fails).
            </li>
            <li>
                <strong>"Skip already imported":</strong> incremental toggle for that backup. On: only new
                raw acquisitions are added. Off: everything is backed up again.
            </li>
        </Box>
    </Box>
);

// What a CTD import does (attaches CTD files to existing samples; no backup, no options).
const ctdImportInfoContent = (
    <Box>
        <Typography variant="caption" component="p" sx={{ mb: 1 }}>
            Attaches CTD (hydrological cast) files to samples that already exist in the project. It
            does not re-import the samples themselves and does not run a backup.
        </Typography>
        <Typography variant="caption" component="p" sx={{ fontWeight: 600 }}>
            What is imported:
        </Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            <li>
                For each selected sample, its CTD file (provided alongside the acquisition data) is
                added to the sample. UVP5 and UVP6 datasets store these files in their respective CTD folders.
            </li>
        </Box>
        <Typography variant="caption" component="p" sx={{ mt: 1 }}>
            A CTD file can be imported only if it is present and valid for the sample (correct format,
            expected columns); otherwise the import stops. No options.
        </Typography>
    </Box>
);

// What an EcoTaxa import does (sends validated samples to the linked EcoTaxa instance).
const ecoTaxaImportInfoContent = (
    <Box>
        <Typography variant="caption" component="p" sx={{ mb: 1 }}>
            Sends the selected samples (images and classification file) to the project's linked EcoTaxa
            instance. It works on samples already imported into the project.
        </Typography>
        <Typography variant="caption" component="p" sx={{ fontWeight: 600 }}>
            Requirements:
        </Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            <li>
                Only samples that have passed visual QC (status VALIDATED) can be sent to EcoTaxa; any
                non-validated sample stops the import (nothing is sent).
            </li>
        </Box>
        <Typography variant="caption" component="p" sx={{ mt: 1, fontWeight: 600 }}>
            Options:
        </Typography>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            <li>
                <strong>"Enable automatic backup of the raw project at every import":</strong> also run a
                project backup once the import succeeds (skipped if the import fails).
            </li>
            <li>
                <strong>"Skip already imported":</strong> incremental toggle for that backup. On: only new
                raw acquisitions are added. Off: everything is backed up again.
            </li>
        </Box>
    </Box>
);


export const ProjectImportTab: React.FC<ProjectImportTabProps> = ({ projectId }) => {
    const {
        rootFolderPath,
        rawSamples, loadingRaw, rawError, retryRawSamples, selectedRawSamples, setSelectedRawSamples, rawSelectionCount,
        ecoTaxaSamples, loadingEcoTaxa, ecoTaxaError, retryEcoTaxaSamples, selectedEcoTaxaSamples, setSelectedEcoTaxaSamples, ecoTaxaSelectionCount,
        ctdSamples, loadingCtd, ctdError, retryCtdSamples, selectedCtdSamples, setSelectedCtdSamples, ctdSelectionCount,
        enableAutoBackup, setEnableAutoBackup,
        skipAlreadyImported, setSkipAlreadyImported,
        isImporting,
        isQcModalOpen, setIsQcModalOpen,
        qcSampleNames, qcSamples, qcPage, qcPageCount, qcPageNames, setQcPage,
        qcPageSize, setQcPageSize, setQcVisibleNames,
        qcReviewedNames, markQcSamplesReviewed, retryQcSample, removeQcSample,
        qcKeptPendingNames, keepQcSamplePending,
        handlePreImportRawSamples, confirmAndExecuteRawImport, handleImportEcoTaxaSamples, handleImportCtdSamples,
        snackbar, closeSnackbar, hasEcoTaxaProject
    } = useProjectImportTab(projectId);

    // `hasEcoTaxaProject` is null while the project loads: EcoTaxa actions stay
    // disabled and the "not linked" warning only shows once the answer is known.
    const ecoProjectLinked = hasEcoTaxaProject === true;
    const ecoTaxaActionsDisabled = !ecoProjectLinked;


    // --- DATAGRID COLUMNS DEFINITIONS ---
    // The header checkbox of each grid selects the samples of the current page only.
    const rawSamplesColumns: GridColDef<ImportableRawSample>[] = [
        pageSelectionCheckboxColumn<ImportableRawSample>(),
        {
            field: "qc_lvl1",
            headerName: "QC",
            width: 60,
            renderCell: (params: GridRenderCellParams<ImportableRawSample>) => {
                if (params.row.qc_lvl1 === undefined) return null;
                return params.row.qc_lvl1 ? (
                    <Tooltip title="Data valid">
                        <CheckCircleIcon color="success" fontSize="small" />
                    </Tooltip>
                ) : (
                    <Tooltip title={params.row.qc_lvl1_comment || "Data invalid"}>
                        <ErrorIcon color="error" fontSize="small" />
                    </Tooltip>
                );
            },
        },
        { field: "sample_name", headerName: "Name", flex: 1.5, minWidth: 150 },
        { field: "raw_file_name", headerName: "Raw file name", flex: 1.5, minWidth: 150, valueGetter: (_value, row) => row.raw_file_name ?? "—" },
        { field: "station_id", headerName: "Station ID", flex: 1, minWidth: 100, valueGetter: (_value, row) => row.station_id ?? "—" },
        { field: "first_image", headerName: "First image frame", flex: 1, minWidth: 100, valueGetter: (_value, row) => row.first_image ?? "—" },
        { field: "last_image", headerName: "Last image frame", flex: 1, minWidth: 100, valueGetter: (_value, row) => row.last_image ?? "—" },
        {
            field: "images_count",
            headerName: "Images",
            flex: 0.8,
            minWidth: 100,
            renderCell: (params: GridRenderCellParams<ImportableRawSample>) => {
                const first = params.row.first_image;
                const last = params.row.last_image;

                // Both values present and numeric -> compute count
                if (typeof first === 'number' && typeof last === 'number') {
                    const count = Math.max(0, last - first + 1);
                    if (count === 0) {
                        return (
                            <Box sx={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <Tooltip title="No images">
                                    <ErrorIcon color="error" fontSize="small" />
                                </Tooltip>
                            </Box>
                        );
                    }

                    return (
                        <Box sx={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Typography sx={{ textAlign: 'center', width: '100%' }}>{count}</Typography>
                        </Box>
                    );
                }

                // If either is missing treat as no images
                return (
                    <Box sx={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Tooltip title="No images">
                            <ErrorIcon color="error" fontSize="small" />
                        </Tooltip>
                    </Box>
                );
            },
        },
        { field: "comment", headerName: "Comment", flex: 2, minWidth: 150, valueGetter: (_value, row) => row.comment ?? "—" },
    ];

    const ecoTaxaSamplesColumns: GridColDef[] = [
        pageSelectionCheckboxColumn(),
        { field: "sample_name", headerName: "Sample name", flex: 2, minWidth: 200 },
        { field: "tsv_file_name", headerName: "TSV file name", flex: 2, minWidth: 200 },
        {
            field: "images",
            headerName: "Images",
            flex: 1,
            minWidth: 100,
            renderCell: (params: GridRenderCellParams) => {
                const images = params.row.images;

                // If no images or zero, show error icon
                if (images === undefined || images === null || images === 0) {
                    return (
                        <Box sx={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Tooltip title="No images">
                                <ErrorIcon color="error" fontSize="small" />
                            </Tooltip>
                        </Box>
                    );
                }

                // Otherwise show the number
                return (
                    <Box sx={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Typography sx={{ textAlign: 'center', width: '100%' }}>{images}</Typography>
                    </Box>
                );
            },
        },
    ];

    const ctdSamplesColumns: GridColDef[] = [
        pageSelectionCheckboxColumn(),
        { field: "sample_name", headerName: "Sample name", flex: 2, minWidth: 180 },
        { field: "ctd_sample_id", headerName: "CTD sample ID", flex: 1.5, minWidth: 160, valueGetter: (_value, row) => row.ctd_sample_id ?? row.sample_name },
        { field: "file_extension", headerName: "File extension", flex: 1, minWidth: 120, valueGetter: (_value, row) => row.file_extension ?? "ctd" },
        { field: "station_id", headerName: "Station ID", flex: 1, minWidth: 120, valueGetter: (_value, row) => row.station_id ?? "—" },
    ];

    const renderSelectionBar = (count: number, onImport: () => void, disabled: boolean, isEcoTaxa: boolean = false) => (
        <Box sx={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            backgroundColor: 'grey.100', p: 1.5, borderTop: '1px solid', borderBottom: '1px solid', borderColor: 'divider'
        }}>
            <Typography variant="body2" fontWeight="bold">
                {count} items selected
            </Typography>
            <Button
                variant="text"
                color="inherit"
                disabled={disabled}
                onClick={onImport}
                startIcon={isEcoTaxa ? <CloudUploadIcon /> : <AddIcon />}
                sx={{ fontWeight: 'bold', color: 'text.primary', '&.Mui-disabled': { color: 'text.disabled' } }}
            >
                {isEcoTaxa ? "IMPORT SELECTION IN ECOTAXA" : "IMPORT SELECTION"}
            </Button>
        </Box>
    );

    const renderEmptyState = (message: string) => (
        <Box sx={{ border: '1px dashed', borderColor: 'divider', borderRadius: 1, p: 3, textAlign: 'center', color: 'text.secondary', mb: 2 }}>
            {message}
        </Box>
    );

    // The lists are read from the project source folder: the first one of a large project reads
    // every sample archive, which takes minutes.
    const LOADING_MESSAGE = "Loading samples... The first listing of a large project can take a few minutes.";

    // A failed listing is not an empty one: say why, and let the operator ask again.
    const renderListError = (message: string, onRetry: () => void) => (
        <Box role="alert" sx={{ border: '1px dashed', borderColor: 'error.main', borderRadius: 1, p: 3, textAlign: 'center', color: 'error.main', mb: 2 }}>
            <Typography variant="body2">{message}</Typography>
            <Button variant="outlined" color="inherit" size="small" onClick={onRetry} sx={{ mt: 1.5 }}>
                RETRY
            </Button>
        </Box>
    );

    // The empty grid: loading, failed, or really nothing to import.
    const renderNoRows = (loading: boolean, error: string | null, onRetry: () => void) =>
        loading ? renderEmptyState(LOADING_MESSAGE)
            : error ? renderListError(error, onRetry)
                : renderEmptyState("0 samples found.");

    return (
        <>
            <SectionCard>
                <Box sx={{ mb: 6 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ ml: 1.5, position: 'relative', top: '10px', backgroundColor: 'white', px: 0.5, zIndex: 1 }}>
                        Root folder path*
                    </Typography>
                    <TextField
                        fullWidth
                        value={rootFolderPath}
                        disabled
                        slotProps={{
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <FolderOpenIcon color="disabled" />
                                    </InputAdornment>
                                ),
                            },
                        }}
                        size="small"
                        sx={{ '& .Mui-disabled': { WebkitTextFillColor: 'rgba(0, 0, 0, 0.6) !important' } }}
                    />
                </Box>

                {/* 2. NEW UVP SAMPLES */}
                <Box sx={{ mb: 2 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                        <Box>
                            <Typography variant="h6">
                                New UVP samples
                                <InfoTooltip title={sampleImportInfoContent} />
                            </Typography>
                        </Box>
                        <Button
                            variant="outlined"
                            color="inherit"
                            disabled={rawSamples.length === 0 || isImporting}
                            onClick={() => handlePreImportRawSamples(true)}
                            sx={{ borderColor: 'divider', color: 'text.secondary' }}
                        >
                            IMPORT ALL
                        </Button>
                    </Box>

                    {/* Empty state: loading, failed listing, or "0 samples found." */}
                    {rawSamples.length === 0 ? (
                        renderNoRows(loadingRaw, rawError, retryRawSamples)
                    ) : (
                        <Box sx={{ width: '100%', mb: 1 }}>
                            {renderSelectionBar(rawSelectionCount, () => handlePreImportRawSamples(false), rawSelectionCount === 0 || isImporting)}
                            <DataGrid
                                rows={rawSamples}
                                columns={rawSamplesColumns}
                                getRowId={(row) => row.sample_name}
                                checkboxSelection
                                disableRowSelectionExcludeModel
                                disableRowSelectionOnClick
                                isRowSelectable={(params) => params.row.qc_lvl1 !== false}
                                loading={loadingRaw}
                                rowSelectionModel={selectedRawSamples}
                                onRowSelectionModelChange={(newSelection) => setSelectedRawSamples(newSelection)}
                                initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                                pageSizeOptions={buildPageSizeOptions()}
                                autoHeight
                            />
                        </Box>
                    )}
                </Box>

                <Divider sx={{ my: 4 }} />

                {/* 4. NEW CTD SAMPLES */}
                <Box sx={{ mb: 4 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                        <Box>
                            <Typography variant="h6">
                                New CTD samples
                                <InfoTooltip title={ctdImportInfoContent} />
                            </Typography>
                        </Box>
                        <Button
                            variant="outlined"
                            color="inherit"
                            disabled={ctdSamples.length === 0 || isImporting}
                            onClick={() => handleImportCtdSamples(true)}
                            sx={{ borderColor: 'divider', color: 'text.secondary' }}
                        >
                            IMPORT ALL
                        </Button>
                    </Box>

                    {ctdSamples.length === 0 ? (
                        renderNoRows(loadingCtd, ctdError, retryCtdSamples)
                    ) : (
                        <Box sx={{ width: '100%', mb: 1 }}>
                            {renderSelectionBar(ctdSelectionCount, () => handleImportCtdSamples(false), ctdSelectionCount === 0 || isImporting)}
                            <DataGrid<ImportableCtdSample>
                                rows={ctdSamples}
                                columns={ctdSamplesColumns}
                                getRowId={(row) => row.sample_name}
                                checkboxSelection
                                disableRowSelectionExcludeModel
                                disableRowSelectionOnClick
                                loading={loadingCtd}
                                rowSelectionModel={selectedCtdSamples}
                                onRowSelectionModelChange={(newSelection) => setSelectedCtdSamples(newSelection)}
                                initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                                pageSizeOptions={buildPageSizeOptions()}
                                autoHeight
                            />
                        </Box>
                    )}
                </Box>

                <Divider sx={{ my: 4 }} />

                {/* 5. BACKUP OPTIONS */}
                <Box sx={{ mb: 4 }}>
                    <FormControlLabel
                        control={<Switch checked={enableAutoBackup} onChange={(e) => setEnableAutoBackup(e.target.checked)} disabled={isImporting} />}
                        label="Enable automatic backup of the raw project at every import"
                    />

                    <Box sx={{ ml: 4, mt: 1 }}>
                        <Typography variant="subtitle2" color="text.secondary">Options</Typography>
                        <FormControlLabel
                            control={<Switch checked={skipAlreadyImported} onChange={(e) => setSkipAlreadyImported(e.target.checked)} disabled={!enableAutoBackup || isImporting} />}
                            label="Skip already imported"
                            sx={{ mt: 1 }}
                        />
                        <Typography variant="caption" color="text.secondary" display="block" sx={{ ml: 4, mt: 0.5 }}>
                            Imports all items or only new ones based on this option. Missing samples are not deleted in any case.
                        </Typography>
                    </Box>
                </Box>

                <Divider sx={{ my: 4 }} />

                {/* 6. NEW ECOTAXA SAMPLES */}
                <Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, opacity: ecoTaxaActionsDisabled ? 0.65 : 1 }}>
                        <Box>
                            <Typography variant="h6">
                                New EcoTaxa samples
                                <InfoTooltip title={ecoTaxaImportInfoContent} />
                            </Typography>
                        </Box>
                        <Button
                            variant="outlined"
                            color="inherit"
                            disabled={!ecoProjectLinked || ecoTaxaSamples.length === 0 || isImporting}
                            onClick={() => handleImportEcoTaxaSamples(true)}
                            sx={{ borderColor: 'divider', color: ecoProjectLinked ? 'text.secondary' : 'text.disabled' }}
                        >
                            IMPORT ALL IN ECOTAXA
                        </Button>
                    </Box>

                    {/* If there is no linked EcoTaxa project show an error message and disable import actions */}
                    {
                        hasEcoTaxaProject === null ? (
                            renderEmptyState("Loading samples...")
                        ) : !ecoProjectLinked ? (
                            <Box sx={{ border: `1px dashed ${ecotaxaColors.danger[500]}`, borderRadius: 1, p: 3, textAlign: 'center', color: 'error.main', mb: 2 }}>
                                <Typography variant="body2" color="error" fontWeight="bold">
                                    No EcoTaxa project linked
                                </Typography>
                            </Box>
                        ) : ecoTaxaSamples.length === 0 ? (
                            // Empty state: loading, failed listing, or "0 samples found."
                            renderNoRows(loadingEcoTaxa, ecoTaxaError, retryEcoTaxaSamples)
                        ) : (
                            <Box sx={{ width: '100%', mb: 1 }}>
                                {renderSelectionBar(ecoTaxaSelectionCount, () => handleImportEcoTaxaSamples(false), !ecoProjectLinked || ecoTaxaSelectionCount === 0 || isImporting, true)}
                                <DataGrid
                                    rows={ecoTaxaSamples}
                                    columns={ecoTaxaSamplesColumns}
                                    getRowId={(row) => row.sample_id}
                                    checkboxSelection
                                    disableRowSelectionExcludeModel
                                    disableRowSelectionOnClick
                                    loading={loadingEcoTaxa}
                                    rowSelectionModel={selectedEcoTaxaSamples}
                                    onRowSelectionModelChange={(newSelection) => setSelectedEcoTaxaSamples(newSelection)}
                                    initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                                    pageSizeOptions={buildPageSizeOptions()}
                                    autoHeight
                                />
                            </Box>
                        )
                    }
                </Box>
            </SectionCard>

            <QcReviewDialog
                open={isQcModalOpen}
                onClose={() => setIsQcModalOpen(false)}
                sampleNames={qcSampleNames}
                samples={qcSamples}
                page={qcPage}
                pageCount={qcPageCount}
                pageNames={qcPageNames}
                onPageChange={setQcPage}
                pageSize={qcPageSize}
                onPageSizeChange={setQcPageSize}
                reviewedNames={qcReviewedNames}
                onSamplesReviewed={markQcSamplesReviewed}
                onVisibleSamplesChange={setQcVisibleNames}
                isImporting={isImporting}
                onRemoveSample={removeQcSample}
                onRetrySample={retryQcSample}
                keptPendingNames={qcKeptPendingNames}
                onKeepSamplePending={keepQcSamplePending}
                onImport={confirmAndExecuteRawImport}
            />

            <Snackbar open={snackbar.open} autoHideDuration={6000} onClose={closeSnackbar} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
                <Alert onClose={closeSnackbar} severity={snackbar.severity} variant="filled" sx={{ width: "100%" }}>
                    {snackbar.message}
                </Alert>
            </Snackbar>
        </>
    );
};