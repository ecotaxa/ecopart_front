// vite.config.ts
import { defineConfig, loadEnv } from 'vite';
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');

    // Make sure there is no trailing slash at the end of the backend URL
    const backendUrl = (env.VITE_BACKEND_URL || 'http://localhost:4000').replace(/\/$/, '');
    return {
        plugins: [react()],
        resolve: {
            alias: {
                "@": path.resolve(__dirname, "src"),
            },
        },

        build: {
            rollupOptions: {
                output: {
                    // Split the heavy vendor libraries into their own long-lived chunks so a
                    // release of app code does not invalidate them in the browser cache, and
                    // the per-route chunks (React.lazy in app/router.tsx) stay small.
                    manualChunks: {
                        react: ["react", "react-dom", "react-router-dom"],
                        mui: ["@mui/material", "@mui/icons-material", "@emotion/react", "@emotion/styled"],
                        // The grid is used by most list screens, the charts only by the admin
                        // statistics and the QC preview: keep them apart so a page pulls only
                        // what it renders.
                        "mui-x-grid": ["@mui/x-data-grid"],
                        "mui-x-charts": ["@mui/x-charts"],
                    },
                },
            },
        },

        server: {
            proxy: {
                "/auth": {
                    target: backendUrl,
                    changeOrigin: true,
                },
                "/users": {
                    target: backendUrl,
                    changeOrigin: true,
                    bypass: (req) => {
                        // Let the browser navigate to /users/*/welcome/* via React Router
                        if (req.headers.accept?.includes('text/html') && req.url?.includes('/welcome/')) {
                            return '/index.html';
                        }
                        return null;
                    },
                },
                // Proxy for EcoTaxa instances endpoint
                "/ecotaxa_instances": {
                    target: backendUrl,
                    changeOrigin: true,
                },
                // Proxy for instrument models endpoint
                "/instrument_models": {
                    target: backendUrl,
                    changeOrigin: true,
                },
                // Proxy for the site-wide broadcast message endpoint (admin UPDATES)
                "/broadcast_messages": {
                    target: backendUrl,
                    changeOrigin: true,
                },
                /// Smartly intercept "/projects"
                "/projects": {
                    target: backendUrl,
                    changeOrigin: true,
                    // The bypass function decides whether the request should go to the backend or the React frontend
                    bypass: (req) => {
                        // If the request comes from the browser (address bar, refresh) -> "text/html"
                        if (req.headers.accept?.includes('text/html')) {
                            // Cancel the proxy and let React Router display <ProjectsPage />
                            return '/index.html';
                        }
                        // If it is a fetch() or axios from your code -> "application/json"
                        // Return null, so the proxy activates and sends it to the Backend (localhost:4000)
                        return null;
                    }
                },

                // Proxy for backend task APIs (search, delete, status updates)
                "/tasks": {
                    target: backendUrl,
                    changeOrigin: true,
                    bypass: (req) => {
                        // If the browser tries to open /tasks directly, keep the SPA behavior.
                        if (req.headers.accept?.includes('text/html')) {
                            return '/index.html';
                        }
                        return null;
                    }
                },

                // Backend Swagger UI, linked from the About page ("API access").
                "/api-docs": {
                    target: backendUrl,
                    changeOrigin: true,
                },

                // Add the file_system route so Vite routes it to Node.js
                "/file_system": {
                    target: backendUrl,
                    changeOrigin: true,
                },

                // Explore APIs (/explore/projects, /explore/map, ...). "/explore/:mode?/:tabName?"
                // is also a client-side route: a browser navigation falls back to the SPA.
                "/explore": {
                    target: backendUrl,
                    changeOrigin: true,
                    bypass: (req) => {
                        if (req.headers.accept?.includes('text/html')) {
                            return '/index.html';
                        }
                        return null;
                    }
                },

                // Organisation APIs (admin ORGANISATIONS tab, EDMO and ROR searches).
                // Not a client-side route, so everything is proxied.
                "/organisations": {
                    target: backendUrl,
                    changeOrigin: true,
                },

                // OpenStreetMap coast of the maps, once zoomed in (GET /map/land, /map/land/:level).
                "/map/land": {
                    target: backendUrl,
                    changeOrigin: true,
                },

                // Admin APIs (e.g. /admin/stats). "/admin/:tabName?" is also a
                // client-side route, so a browser navigation must fall back to
                // the SPA while fetch()/XHR calls are proxied to the backend.
                "/admin": {
                    target: backendUrl,
                    changeOrigin: true,
                    bypass: (req) => {
                        if (req.headers.accept?.includes('text/html')) {
                            return '/index.html';
                        }
                        return null;
                    }
                },
            },
        },

        // --- TEST CONFIGURATION ---
        test: {
            globals: true,                // Allows using describe, it, expect without importing them
            environment: "jsdom",         // Simulates a browser environment (window, document)
            setupFiles: "./src/test/setup.ts", // Path to the test initialization file
            testTimeout: 30000,           // 30s per test: full form-fill flows (userEvent + waitFor) can exceed the 5s default under parallel CPU load
            css: true,                    // Processes CSS files (useful if components depend on styles)
            coverage: {
                provider: "v8",
                reporter: ["text", "html", "json"],
                exclude: [
                    'node_modules/',
                    'src/test/setup.ts',
                ],
            },
        },
    }
});