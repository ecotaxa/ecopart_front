import type { ReactNode } from "react";
import { Container } from "@mui/material";

import { appPageContainerSx } from "./pageLayout";

/**
 * The container of every application page (lists, project, sample, task, admin, Explore, export).
 *
 * Pages do not choose their own width: when each one did (1200, 1100, 900 px, 66 % of the screen),
 * the content jumped sideways when going from the project list to a project, then to a sample.
 * The account forms (login, register, settings) keep their narrow `sm` container, and the home and
 * about pages their own full-bleed layout.
 */
export default function AppPageContainer({ children }: { children: ReactNode }) {
    return (
        <Container maxWidth="lg" sx={appPageContainerSx}>
            {children}
        </Container>
    );
}
