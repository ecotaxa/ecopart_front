import { Link, Typography } from "@mui/material";

import PrivacyStatusInfo from "@/shared/components/PrivacyStatusInfo";
import type { ProjectStatsPrivacy } from "../../api/projectStats.api";
import { dataLicenseOption } from "../../utils/dataLicense";
import PrivacyTimeline from "../PrivacyTimeline";
import StatsSection from "./StatsSection";

/**
 * The privacy timeline of the project: the four statuses, the reached ones ticked,
 * each with the date it is (or will be) reached, counted from the oldest sample;
 * then the license of the data exported once the project is Public and Open.
 */
export default function ProjectPrivacyTimeline({ privacy, dataLicense }: { privacy: ProjectStatsPrivacy; dataLicense?: string }) {
    const license = dataLicenseOption(dataLicense);

    return (
        <StatsSection title="Data privacy status" info={<PrivacyStatusInfo />}>
            <PrivacyTimeline
                status={privacy.status}
                dates={{
                    private: privacy.oldest_sample_utc_date_time,
                    visible: privacy.visible_utc_date_time,
                    public: privacy.public_utc_date_time,
                    open: privacy.open_utc_date_time,
                }}
            />
            {dataLicense !== undefined && (
                <Typography variant="body2" sx={{ mt: 2 }}>
                    Data license (Public and Open):{" "}
                    <Link href={license.url} target="_blank" rel="noopener noreferrer" fontWeight="bold">
                        {license.label}
                    </Link>
                    {" "}<Typography component="span" variant="body2" color="text.secondary">{license.description}</Typography>
                </Typography>
            )}
        </StatsSection>
    );
}
