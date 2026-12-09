/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Backend URL baked into the production bundle. */
    readonly VITE_BACKEND_URL?: string;
}
