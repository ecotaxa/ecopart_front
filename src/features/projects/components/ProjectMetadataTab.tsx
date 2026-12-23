import React, { useEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import { Box, Button, Snackbar, Alert, CircularProgress, Typography } from "@mui/material";

import SectionCard from "@/shared/components/SectionCard";
import Grid from "@mui/material/Grid";

// Import all our reusable Dumb Components
import { RootFolderSection } from "./RootFolderSection";
import { InstrumentMetadataSection } from "./InstrumentMetadataSection";
import { ProjectMetadataSection } from "./ProjectMetadataSection";
import { ProjectPeopleSection } from "./ProjectPeopleSection";
import { ImportSettingsSection } from "./ImportSettingsSection";
import { QualityControlPreferencesSection } from "./QualityControlPreferencesSection";
import { EcoTaxaLinkSection } from "./EcoTaxaLinkSection";

import { useProjectMetadataTab } from "@/features/projects/hooks/useProjectMetadataTab";
import type { Project } from "@/features/projects/api/projects.api";
import { formatUtcDateTime } from "@/features/projects/utils/sampleFormat";
import { useProjectFormHandlers } from "@/features/projects/hooks/useProjectFormHandlers";

interface ProjectMetadataTabProps {
    // The ID of the project we are currently viewing
    projectId: number;
    /** Show the metadata without any way to change it (the user may not manage the project). */
    readOnly?: boolean;
    /** The project shown, for its creation and modification dates. */
    project?: Pick<Project, "project_creation_utc_date_time" | "project_modification_utc_date_time">;
}

/**
 * ProjectMetadataTab Component
 * Displays and allows editing of a project's metadata.
 * Structure matches NewProjectPage exactly.
 */
export const ProjectMetadataTab: React.FC<ProjectMetadataTabProps> = ({ projectId, readOnly = false, project }) => {
    // 1. Connect to the "Brain" (Hook)
    const {
        values,
        errors,
        loading,
        saving,
        updateField,
        linkedEcoTaxaProject,
        ecoTaxaUnlinkWarning,
        handleUnlinkEcoTaxaProject,
        handleSave,
        handleCancel,
        hasRootFolder,
        checkingPeople,
        snackbar,
        closeSnackbar
    } = useProjectMetadataTab(projectId);

    const location = useLocation();
    const ecoTaxaLinkRef = useRef<HTMLDivElement>(null);

    // One stable `onChange` per section (and one error slice each), so the
    // memoized sections only re-render when their own values or errors change.
    const on = useProjectFormHandlers(updateField);
    const sectionErrors = useMemo(() => ({
        instrument: { model: errors.instrumentModel, serialNumber: errors.instrumentSerialNumber },
        metadata: {
            title: errors.projectTitle,
            acronym: errors.projectAcronym,
            ship: errors.ship,
            cruise: errors.cruise,
            description: errors.projectDescription,
        },
        people: {
            dataOwnerName: errors.dataOwnerName,
            dataOwnerEmail: errors.dataOwnerEmail,
            chiefScientistName: errors.chiefScientistName,
            chiefScientistEmail: errors.chiefScientistEmail,
            operatorName: errors.operatorName,
            operatorEmail: errors.operatorEmail,
        },
        ecoTaxa: { instance: errors.ecoTaxaInstance, account: errors.ecoTaxaAccount, project: errors.ecoTaxaProject },
    }), [errors]);

    // Scroll to the EcoTaxa link section when navigated here with the #ecotaxa-link anchor
    // (e.g. from the "LINK PROJECT" call-to-action on the Stats tab).
    useEffect(() => {
        if (!loading && location.hash === "#ecotaxa-link") {
            ecoTaxaLinkRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
    }, [loading, location.hash]);

    // Show a loading spinner while data is being fetched
    if (loading) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
                <CircularProgress />
            </Box>
        );
    }

    // 2. Render the assembled UI in the shared SectionCard (uniform card style
    // and width across all project tabs).
    return (
        <SectionCard>

                {project?.project_creation_utc_date_time && (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        Creation date: {formatUtcDateTime(project.project_creation_utc_date_time)}
                        {" · "}
                        Modification date: {formatUtcDateTime(project.project_modification_utc_date_time) || "—"}
                    </Typography>
                )}

                {/* No "Load metadata" button in edit mode: the folder metadata was applied at creation. */}
                {hasRootFolder && (
                    <RootFolderSection
                        value={values.rootFolderPath}
                        onChange={on.rootFolderPath}
                        error={errors.rootFolderPath}
                        readOnly={readOnly}
                    />
                )}

                <InstrumentMetadataSection
                    values={values.instrument}
                    onChange={on.instrument}
                    errors={sectionErrors.instrument}
                    readOnly={readOnly}
                />

                <ProjectMetadataSection
                    values={values.metadata}
                    onChange={on.metadata}
                    errors={sectionErrors.metadata}
                    readOnly={readOnly}
                />

                <ProjectPeopleSection
                    values={values.people}
                    onChange={on.people}
                    errors={sectionErrors.people}
                    checking={checkingPeople}
                    readOnly={readOnly}
                />


                <Grid container spacing={4}>
                    <Grid size={{ xs: 12, md: 6 }}>
                        <ImportSettingsSection
                            values={values.importSettings}
                            onChange={on.importSettings}
                            readOnly={readOnly}
                        />
                    </Grid>

                    <Grid size={{ xs: 12, md: 6 }} id="ecotaxa-link" ref={ecoTaxaLinkRef}>
                        <EcoTaxaLinkSection
                            values={values.ecoTaxa}
                            onChange={on.ecoTaxa}
                            projectTitle={values.metadata.title}
                            instrumentModel={values.instrument.model}
                            linkedProject={linkedEcoTaxaProject}
                            unlinkWarning={ecoTaxaUnlinkWarning ? "You will still need to click the save button to validate the changes. All samples in this project will be marked as not imported in EcoTaxa and their import history will be cleared." : null}
                            onUnlink={handleUnlinkEcoTaxaProject}
                            showCreateNewProjectToggle={!linkedEcoTaxaProject}
                            autoSelectLinkedAccount={false}
                            errors={sectionErrors.ecoTaxa}
                            readOnly={readOnly}
                        />
                    </Grid>
                </Grid>

                <QualityControlPreferencesSection
                    values={values.importSettings}
                    onChange={on.importSettings}
                    readOnly={readOnly}
                />

                {/* Action Buttons (Save / Cancel) matching the bottom of the mockup */}
                {!readOnly && (
                    <Box sx={{ mt: 6, pt: 3, display: 'flex', gap: 2 }}>
                        <Button
                            variant="contained"
                            color="primary"
                            onClick={handleSave}
                            disabled={saving}
                            sx={{ minWidth: 120, fontWeight: 'bold' }}
                        >
                            {saving ? "SAVING..." : "SAVE"}
                        </Button>
                        <Button
                            variant="outlined"
                            color="primary"
                            onClick={handleCancel}
                            disabled={saving}
                            sx={{ minWidth: 120, fontWeight: 'bold' }}
                        >
                            CANCEL
                        </Button>
                    </Box>
                )}

                {/* Shared Notification System */}
                <Snackbar
                    open={snackbar.open}
                    autoHideDuration={6000}
                    onClose={closeSnackbar}
                    anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                >
                    <Alert onClose={closeSnackbar} severity={snackbar.severity} variant="filled" sx={{ width: '100%' }}>
                        {snackbar.message}
                    </Alert>
                </Snackbar>

        </SectionCard>
    );
};