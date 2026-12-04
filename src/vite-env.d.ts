/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** Backend URL baked into the production bundle. */
    readonly VITE_BACKEND_URL?: string;
    /** Samples per page of the pre-import QC review (default 100, see getQcPageSize). */
    readonly VITE_QC_PAGE_SIZE?: string;
}
