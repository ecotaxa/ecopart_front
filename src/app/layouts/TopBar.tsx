import { useState, type MouseEvent } from "react";
import {
    AppBar,
    Box,
    Toolbar,
    Typography,
    Stack,
    Menu,
    MenuItem,
    Divider,
    IconButton,
    Button
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import LogoutIcon from "@mui/icons-material/Logout";
import CloudIcon from "@mui/icons-material/Cloud";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import { compactScreen, ecotaxaColors } from "@/theme";
import { COMPACT_APP_BAR_HEIGHT } from "@/shared/layout/pageLayout";
import { queryClient } from "@/shared/api/queryClient";

import { Link as RouterLink, useLocation, useNavigate } from "react-router-dom";

import { useAuthStore } from "@/features/auth";
import { logoutRequest } from "@/features/auth/api/auth.api";
import { NotificationBell } from "@/features/notifications";

export default function TopBar() {
    const navigate = useNavigate();
    const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
    const user = useAuthStore((s) => s.user);
    const clearUser = useAuthStore((s) => s.clearUser);

    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
    const open = Boolean(anchorEl);

    const handleOpen = (event: MouseEvent<HTMLElement>) =>
        setAnchorEl(event.currentTarget);

    const handleClose = () => setAnchorEl(null);

    const handleLogout = async () => {
        handleClose();
        try {
            await logoutRequest();
        } catch (error) {
            // The server session may already be gone; the client side is cleared regardless.
            console.warn("[TopBar] Logout request failed", error);
        } finally {
            clearUser();
            // Forget every cached server response so the next user never sees
            // data fetched for the previous one.
            queryClient.clear();
            navigate("/");
        }
    };


    return (
        <AppBar position="static">
            <Toolbar sx={{ justifyContent: "space-between", [compactScreen]: { minHeight: COMPACT_APP_BAR_HEIGHT } }}>
                {/* Logo */}
                <Box
                    component={RouterLink}
                    to="/"
                    sx={{
                        display: "flex",
                        alignItems: "stretch",
                        height: "100%",
                        textDecoration: "none",
                    }}
                >
                    <Box
                        component="img"
                        // White variant of the logo (transparent background) so
                        // it reads on the teal gradient header. The default
                        // dark-on-white logo is kept for light surfaces
                        // (auth pages, EcoTaxa login form). SVG: the 140 px wide PNG
                        // was blurred once stretched to the header height.
                        src="/logo_ecopart_white.svg"
                        alt="EcoPart"
                        sx={{
                            height: "100%",
                            maxHeight: "64px", // default MUI AppBar height
                            objectFit: "contain",
                            [compactScreen]: { maxHeight: "44px" },
                        }}
                    />
                </Box>


                {/* Navigation */}
                <Stack direction="row" sx={{ gap: 3, [compactScreen]: { gap: 2 } }}>
                    <NavLink to="/about" label="About" />
                    <NavLink to="/explore" label="Explore" />
                    <NavLink to="https://ecotaxa.obs-vlfr.fr/" label="EcoTaxa" />
                    {isAuthenticated && (
                        <>
                            <NavLink to="/projects" label="Projects" />
                            <NavLink to="/tasks" label="Tasks" />

                            {user?.is_admin && (
                                <NavLink to="/admin" label="Admin" />
                            )}
                        </>
                    )}

                </Stack>

                {/* User */}
                {isAuthenticated && user ? (
                    <Stack direction="row" alignItems="center" spacing={1}>
                        <NotificationBell />

                        <Stack
                            direction="row"
                            spacing={1}
                            alignItems="center"
                            onClick={handleOpen}
                            sx={{ cursor: "pointer", color: "common.white" }}
                        >
                            <Typography sx={{ [compactScreen]: { fontSize: "0.9rem" } }}>
                                {user.first_name} {user.last_name}
                            </Typography>

                            <IconButton size="large" sx={{ color: "common.white" }} aria-label="Open account menu">
                                <AccountCircleIcon fontSize="large" sx={{ [compactScreen]: { fontSize: 28 } }} />
                            </IconButton>
                        </Stack>

                        <Menu
                            anchorEl={anchorEl}
                            open={open}
                            onClose={handleClose}
                            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                            transformOrigin={{ vertical: "top", horizontal: "right" }}
                        >
                            <Box sx={{ px: 2, py: 1 }}>
                                <Typography fontWeight={600}>
                                    {user.first_name} {user.last_name}
                                </Typography>
                                <Typography variant="body2" color="text.secondary">
                                    {user.email}
                                </Typography>
                            </Box>

                            <Divider />

                            {/* Navigate to the EcoPart account tab. The user's own id is
                                part of the settings URL (/settings/:userId/:tabName). */}
                            <MenuItem onClick={() => {
                                handleClose();
                                navigate(`/settings/${user.user_id}/ecopart_account`);
                            }}>
                                <SettingsIcon fontSize="small" sx={{ mr: 1 }} />
                                Settings
                            </MenuItem>

                            {/* Navigate straight to the EcoTaxa accounts tab */}
                            <MenuItem onClick={() => {
                                handleClose();
                                navigate(`/settings/${user.user_id}/ecotaxa_account`);
                            }}>
                                <CloudIcon fontSize="small" sx={{ mr: 1 }} />
                                EcoTaxa account
                            </MenuItem>

                            <Divider />

                            <MenuItem onClick={handleLogout}>
                                <LogoutIcon fontSize="small" sx={{ mr: 1 }} />
                                Log out
                            </MenuItem>
                        </Menu>
                    </Stack>
                ) : (
                    <Stack direction="row" spacing={2}>
                        <Button
                            variant="outlined"
                            onClick={() => navigate("/login")}
                            sx={{
                                minWidth: 110,
                                color: "common.white",
                                borderColor: "rgba(255, 255, 255, 0.6)",
                                "&:hover": {
                                    borderColor: "common.white",
                                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                                },
                            }}
                        >
                            Log in
                        </Button>
                        <Button
                            variant="contained"
                            onClick={() => navigate("/register")}
                            sx={{
                                minWidth: 110,
                                backgroundColor: "common.white",
                                color: "primary.main",
                                "&:hover": {
                                    backgroundColor: ecotaxaColors.secondblue[50],
                                },
                            }}
                        >
                            Register
                        </Button>
                    </Stack>
                )}

            </Toolbar>
        </AppBar>
    );
}

function NavLink({ to, label }: { to: string; label: string }) {
    const { pathname } = useLocation();
    const isExternal = to.startsWith("http");
    // Active when on the exact route or a nested route (e.g. /projects stays
    // active on /projects/:id/...). External links are never "active".
    const active =
        !isExternal && (pathname === to || pathname.startsWith(to + "/"));

    return (
        <Typography
            component={RouterLink}
            to={to}
            sx={{
                textDecoration: "none",
                color: "common.white",
                fontWeight: 500,
                // Same padding and (transparent) border on top as the underline below, so the
                // label sits on the toolbar's vertical centre like the logo and the account menu.
                py: 0.5,
                [compactScreen]: { fontSize: "0.9rem" },
                borderTop: "2px solid transparent",
                borderBottom: "2px solid",
                borderBottomColor: active ? "common.white" : "transparent",
                transition: "color 0.2s ease-in-out, border-color 0.2s ease-in-out",
                "&:hover": {
                    color: active ? "common.white" : ecotaxaColors.secondblue[200],
                },
            }}
        >
            {label}
        </Typography>
    );
}