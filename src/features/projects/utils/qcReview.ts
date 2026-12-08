import type { SampleQcGraphs } from "../api/projects.api";

/** QC preview of one sample of the pre-import review. Absent from the map = not requested yet. */
export type QcSampleState =
    | { status: "loading" }
    | { status: "done"; graphs: SampleQcGraphs }
    /** The graphs could not be computed (read failure, timeout…): importable, but only as pending. */
    | { status: "error"; message: string }
    /** The server refused the name as not importable: it must be removed before importing. */
    | { status: "notImportable" };

export const isQcSampleSettled = (state: QcSampleState | undefined): boolean =>
    state !== undefined && state.status !== "loading";

/** Samples per page the operator can choose in the review. "all": one continuous list. */
export const QC_PAGE_SIZE_OPTIONS = [5, 10, 20, 50, 100, "all"] as const;
export type QcPageSize = (typeof QC_PAGE_SIZE_OPTIONS)[number];

/**
 * Page size a review opens with. A short list is shown whole. Beyond that the size follows how long
 * the server takes per sample (11 to 17 s for a UVP5 sample, a second or two for a UVP6 profile, less
 * for the small samples of a mooring): 10 for UVP5, 20 for UVP6, 50 for the long UVP6 lists, which
 * are deployments cut into many small samples.
 */
export const defaultQcPageSize = (instrumentModel: string | null | undefined, sampleCount: number): QcPageSize => {
    if (sampleCount <= 20) return "all";
    if (instrumentModel?.toUpperCase().startsWith("UVP6")) return sampleCount > 200 ? 50 : 20;
    return 10;
};

export const chunkQcPages = (names: string[], pageSize: QcPageSize): string[][] => {
    if (pageSize === "all") return names.length > 0 ? [names] : [];
    const pages: string[][] = [];
    for (let i = 0; i < names.length; i += pageSize) pages.push(names.slice(i, i + pageSize));
    return pages;
};

/** Page (0-based) holding the sample at `index` of the list. */
export const qcPageOfSample = (index: number, pageSize: QcPageSize): number =>
    pageSize === "all" ? 0 : Math.floor(Math.max(index, 0) / pageSize);

/**
 * How many samples may be computed ahead of the operator: asked for and not reviewed yet. High on
 * purpose, the operator should never wait for a graph. It only bounds what a review left open and
 * unattended costs: the server computes one sample after the other for as long as the dialog asks
 * (two hours for 500 UVP5 samples), and every answer stays in the memory of the browser.
 */
export const QC_LOOK_AHEAD_LIMIT = 500;

/**
 * The sample whose graphs are asked for next, undefined when there is nothing to ask for now. The
 * samples on screen come first, whatever was computed ahead. Then those after them down to the end
 * of the list, then the ones before: the operator reads downwards, so what comes next is ready when
 * they get there, and the whole list ends up computed whatever the page. That look-ahead pauses once
 * {@link QC_LOOK_AHEAD_LIMIT} samples wait to be reviewed, and resumes as the operator reviews them.
 */
export const nextQcSampleToFetch = (
    sampleNames: string[],
    samples: Record<string, QcSampleState>,
    onScreen: string[],
    reviewedNames: ReadonlySet<string>,
    lookAheadLimit: number = QC_LOOK_AHEAD_LIMIT,
): string | undefined => {
    const notAskedYet = (name: string) => !(name in samples);
    const listed = new Set(sampleNames);
    const first = onScreen.find((name) => listed.has(name) && notAskedYet(name));
    if (first !== undefined) return first;
    const waitingForReview = sampleNames.filter((name) => !notAskedYet(name) && !reviewedNames.has(name)).length;
    if (waitingForReview >= lookAheadLimit) return undefined;
    const lastOnScreen = Math.max(-1, ...onScreen.map((name) => sampleNames.indexOf(name)));
    return sampleNames.slice(lastOnScreen + 1).find(notAskedYet) ?? sampleNames.find(notAskedYet);
};

/**
 * What an import does with the visual QC status of its samples. Whatever the choice, a sample the
 * operator explicitly kept pending stays pending.
 * - "reviewed": the samples whose graphs the operator went through are validated, the others stay pending
 * - "all": every sample is validated
 * - "none": every sample stays pending
 */
export type QcImportValidation = "reviewed" | "all" | "none";

/**
 * The samples an import marks VALIDATED (the others are imported as PENDING). The footer of the review
 * counts with it and the import sends it, so that the button says what the import does.
 */
export const qcSamplesToValidate = (
    validation: QcImportValidation,
    sampleNames: string[],
    samples: Record<string, QcSampleState>,
    reviewedNames: ReadonlySet<string>,
    keptPendingNames: ReadonlySet<string>,
): string[] => {
    if (validation === "none") return [];
    // A choice made on one sample wins over a choice made for all of them.
    const notKeptPending = sampleNames.filter((name) => !keptPendingNames.has(name));
    if (validation === "all") return notKeptPending;
    // Reviewed with its graphs on screen: a card that only showed an error has nothing to validate.
    return notKeptPending.filter((name) => reviewedNames.has(name) && samples[name]?.status === "done");
};
