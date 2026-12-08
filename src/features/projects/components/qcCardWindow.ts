import React from "react";

import { isQcSampleSettled, type QcPageSize, type QcSampleState } from "../utils/qcReview";

/**
 * Slack (px) below the visible area within which the bottom edge of a card still counts as seen:
 * sub-pixel rounding and the margin of the last card would otherwise make the exact bottom
 * unreachable.
 */
const QC_BOTTOM_TOLERANCE_PX = 24;

/**
 * A card is mounted while it lies within this many heights of the scroll container from the visible
 * area, so that normal scrolling finds it already drawn.
 */
const QC_MOUNT_BAND = 1.5;

/**
 * Height (px) of a card that has to show under the bar of the page controls for the card to count as
 * on screen: the last pixels of a card, or the gap under it, are not what the operator is reading.
 */
const QC_MIN_SHOWN_PX = 40;

export type QcCardKind = QcSampleState["status"];

/** A sample not asked for yet is shown as computing. */
export const qcCardKind = (state: QcSampleState | undefined): QcCardKind => state?.status ?? "loading";

/**
 * Height given to a card never measured, until a card of the same kind has been: a card with graphs
 * on a desktop screen (two rows of 420 px charts), and the short frameless cards.
 */
const QC_ESTIMATED_HEIGHT: Record<QcCardKind, number> = { done: 1100, error: 260, notImportable: 200, loading: 200 };

/** What a sample wrapper reads: whether its card is mounted, and the height of its placeholder otherwise. */
export interface QcCardStore {
    isMounted(name: string): boolean;
    subscribe(name: string, listener: () => void): () => void;
    placeholderHeight(name: string, kind: QcCardKind): number;
}

interface QcCardWindowInputs {
    open: boolean;
    samples: Record<string, QcSampleState>;
    reviewedNames: ReadonlySet<string>;
    onSamplesReviewed: (names: string[]) => void;
    onVisibleSamplesChange: (names: string[]) => void;
}

interface QcCardMeasure {
    /** Names of the cards in or near the visible area, in list order: the ones to mount. */
    near: string[];
    /**
     * Names of the cards that show on screen, in list order: the ones reported to the parent, which
     * computes them first. Not `near`: after a jump down a long list, the cards mounted above the
     * screen would be computed before the one the operator is looking at (11 to 17 s each for UVP5).
     */
    onScreen: string[];
    /** Settled, mounted cards whose bottom edge is inside the visible area. */
    reviewed: string[];
}

/**
 * Decides which cards of the review are mounted and which ones have been seen, from the layout of the
 * scroll container. It lives outside React state: a scroll changes the mounted set of a few cards, and
 * only those re-render (each wrapper subscribes to its own name), not the dialog nor the other cards.
 */
class QcCardWindow implements QcCardStore {
    private scroller: HTMLElement | null = null;
    private content: HTMLElement | null = null;
    private list: HTMLElement | null = null;
    /** The bar of the page controls, which sticks to the top of the scroll container and hides what scrolls under it. */
    private header: HTMLElement | null = null;
    /** The cards on screen at the last measurement, in list order. */
    private onScreen: string[] = [];
    /**
     * The first card on screen at the last measurement and its offset in the scrolled content: when
     * the content above it changes height, the scroll follows (see keepInPlace).
     */
    private anchor: { wrapper: HTMLElement; offset: number } | null = null;
    private inputs: QcCardWindowInputs | null = null;
    private mounted: ReadonlySet<string> = new Set();
    private readonly listeners = new Map<string, Set<() => void>>();
    /** Wrappers of the mounted cards, kept to measure a card one last time before it unmounts. */
    private readonly wrappers = new Map<string, HTMLElement>();
    private readonly measured = new Map<string, { kind: QcCardKind; height: number }>();
    private readonly typical: Partial<Record<QcCardKind, number>> = {};
    private visibleKey: string | null = null;
    /** Reported but not yet in `reviewedNames`: the parent re-renders after the next frame at best. */
    private reported = new Set<string>();
    private frame: number | null = null;

    isMounted(name: string): boolean {
        return this.mounted.has(name);
    }

    subscribe(name: string, listener: () => void): () => void {
        let listeners = this.listeners.get(name);
        if (!listeners) {
            listeners = new Set();
            this.listeners.set(name, listeners);
        }
        const own = listeners;
        own.add(listener);
        return () => {
            own.delete(listener);
            if (own.size === 0 && this.listeners.get(name) === own) this.listeners.delete(name);
        };
    }

    placeholderHeight(name: string, kind: QcCardKind): number {
        const last = this.measured.get(name);
        if (last && last.kind === kind) return last.height;
        return this.typical[kind] ?? QC_ESTIMATED_HEIGHT[kind];
    }

    attachScroller = (el: HTMLElement | null) => { this.scroller = el; };
    attachContent = (el: HTMLElement | null) => { this.content = el; };
    attachList = (el: HTMLElement | null) => { this.list = el; };
    attachHeader = (el: HTMLElement | null) => { this.header = el; };

    setInputs(inputs: QcCardWindowInputs) {
        this.inputs = inputs;
    }

    /** A new page or a reopened dialog reports its visible cards once, even if they are the same names. */
    startSession() {
        this.visibleKey = null;
        this.reported = new Set();
        this.anchor = null;
        this.onScreen = [];
    }

    /** `reviewedNames` has changed: it is up to date again, and it may have lost a sample (RETRY). */
    forgetReported() {
        this.reported = new Set();
    }

    /** Top edge of the visible area of the scroll container, in viewport coordinates. */
    private scrollerTop(scroller: HTMLElement): number {
        return scroller.getBoundingClientRect().top + scroller.clientTop;
    }

    /**
     * A new page starts at its first card. When the operator was further down, the bar of the page
     * controls stays stuck where it was (the pagination must not leave the pointer that clicks it
     * again), with the first card under it; nearer the top, nothing moves.
     */
    scrollToPageTop() {
        const { scroller, list, header } = this;
        this.anchor = null;
        if (!scroller) return;
        if (!list || !header || scroller.clientHeight === 0) {
            scroller.scrollTop = 0;
            return;
        }
        const listOffset = list.getBoundingClientRect().top - this.scrollerTop(scroller) + scroller.scrollTop;
        scroller.scrollTop = Math.min(scroller.scrollTop, Math.max(0, listOffset - header.offsetHeight));
    }

    /**
     * After a change of page size: the card the operator was looking at is brought back under the bar
     * of the page controls, in the page that now holds it. The top of the page when it is not there.
     */
    scrollToLookedAt() {
        const { scroller, list } = this;
        const lookedAt = this.onScreen[0];
        this.anchor = null;
        if (!scroller) return;
        const wrapper = lookedAt === undefined || !list
            ? undefined
            : Array.from(list.children).find((child) => (child as HTMLElement).dataset.sampleName === lookedAt);
        if (!wrapper || scroller.clientHeight === 0) {
            scroller.scrollTop = 0;
            return;
        }
        const offset = wrapper.getBoundingClientRect().top - this.scrollerTop(scroller) + scroller.scrollTop;
        scroller.scrollTop = Math.max(0, offset - (this.header?.offsetHeight ?? 0));
    }

    /**
     * Cards above the screen change height when their graphs arrive or when they are mounted at
     * another height than their placeholder, and the card being read would jump by the height of a
     * card. The scroll anchoring of the browsers does not prevent it here: Safari has none, and the
     * others anchor on the card hidden under the bar of the page controls, the very one that grows.
     * It is switched off on the scroll container (see the dialog), and the scroll follows the offset
     * of the first card on screen instead: a scroll of the operator does not change that offset, only
     * what is above the card does. Only once the bar sticks: before that the top of the dialog is on
     * screen, and what grows there (the list of names) is meant to push the cards.
     */
    keepInPlace = () => {
        const { scroller, list, anchor, header } = this;
        if (!scroller || !list || !anchor || !header || scroller.clientHeight === 0) return;
        if (!anchor.wrapper.isConnected) return;
        if (list.getBoundingClientRect().top >= header.getBoundingClientRect().bottom - 0.5) return;
        const offset = anchor.wrapper.getBoundingClientRect().top + scroller.scrollTop;
        const moved = offset - anchor.offset;
        if (Math.abs(moved) < 1) return;
        scroller.scrollTop += moved;
        this.anchor = { wrapper: anchor.wrapper, offset };
    };

    /** At most one measurement per frame, however many scroll and resize events arrive. */
    schedule = () => {
        if (this.frame !== null) return;
        if (typeof requestAnimationFrame === "undefined") {
            this.measure();
            return;
        }
        this.frame = requestAnimationFrame(() => {
            this.frame = null;
            this.measure();
        });
    };

    cancelScheduled() {
        if (this.frame === null) return;
        cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    /**
     * The charts mount asynchronously (MUI X measures its container first), so the content keeps
     * growing after a card is mounted; the scroll container itself changes with the window.
     */
    observeResizes(): (() => void) | undefined {
        if (typeof ResizeObserver === "undefined" || !this.scroller) return undefined;
        // Put back in place at once, before the browser paints the shifted content; measured next frame.
        const observer = new ResizeObserver(() => {
            this.keepInPlace();
            this.schedule();
        });
        observer.observe(this.scroller);
        if (this.content) observer.observe(this.content);
        return () => observer.disconnect();
    }

    measure() {
        const { scroller, list, inputs } = this;
        if (!inputs?.open || !scroller || !list) return;

        this.keepInPlace();

        // Without layout (JSDOM), every size is 0: every card counts as on screen.
        const { near, onScreen, reviewed } = scroller.clientHeight === 0
            ? this.measureWithoutLayout(list, inputs.samples)
            : this.measureLayout(scroller, list, inputs.samples);

        const changed = this.setMounted(near);

        this.onScreen = onScreen;
        const key = onScreen.join("\n");
        if (key !== this.visibleKey) {
            this.visibleKey = key;
            inputs.onVisibleSamplesChange(onScreen);
        }

        const fresh = reviewed.filter((name) => !inputs.reviewedNames.has(name) && !this.reported.has(name));
        if (fresh.length > 0) {
            fresh.forEach((name) => this.reported.add(name));
            inputs.onSamplesReviewed(fresh);
        }

        // The cards this pass mounts are drawn by the next frame: measure them, and check them, then.
        if (changed) this.schedule();
    }

    private measureWithoutLayout(list: HTMLElement, samples: Record<string, QcSampleState>): QcCardMeasure {
        const near: string[] = [];
        const reviewed: string[] = [];
        for (const wrapper of Array.from(list.children)) {
            const name = (wrapper as HTMLElement).dataset.sampleName;
            if (name === undefined) continue;
            near.push(name);
            if (isQcSampleSettled(samples[name])) reviewed.push(name);
        }
        return { near, onScreen: near, reviewed };
    }

    private measureLayout(scroller: HTMLElement, list: HTMLElement, samples: Record<string, QcSampleState>): QcCardMeasure {
        const scrollerTop = this.scrollerTop(scroller);
        const viewBottom = scrollerTop + scroller.clientHeight;
        // The cards show below the bar of the page controls, whether it sticks to the top of the
        // scroll container or still sits above the list.
        const viewTop = this.header
            ? Math.min(Math.max(scrollerTop, this.header.getBoundingClientRect().bottom), viewBottom)
            : scrollerTop;
        const band = QC_MOUNT_BAND * scroller.clientHeight;
        const wrappers = list.children;

        // The wrappers are stacked in list order: a binary search finds the first one reaching the
        // band, so that a pass reads a handful of rectangles however long the list is.
        let low = 0;
        let high = wrappers.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (wrappers[middle].getBoundingClientRect().bottom < viewTop - band) low = middle + 1;
            else high = middle;
        }

        const near: string[] = [];
        const onScreen: string[] = [];
        const reviewed: string[] = [];
        this.anchor = null;
        for (let i = low; i < wrappers.length; i++) {
            const wrapper = wrappers[i] as HTMLElement;
            const rect = wrapper.getBoundingClientRect();
            if (rect.top > viewBottom + band) break;
            const name = wrapper.dataset.sampleName;
            if (name === undefined) continue;
            near.push(name);
            // The card itself, without the gap that separates it from the next one.
            const card = (wrapper.firstElementChild ?? wrapper).getBoundingClientRect();
            if (card.top < viewBottom && card.bottom - viewTop >= Math.min(QC_MIN_SHOWN_PX, card.height)) {
                if (onScreen.length === 0) this.anchor = { wrapper, offset: rect.top + scroller.scrollTop };
                onScreen.push(name);
            }
            // A placeholder shows nothing: neither its height nor its position says anything yet.
            if (!this.mounted.has(name)) continue;
            this.wrappers.set(name, wrapper);
            this.record(name, qcCardKind(samples[name]), rect.height);
            if (isQcSampleSettled(samples[name]) && card.bottom >= viewTop && card.bottom <= viewBottom + QC_BOTTOM_TOLERANCE_PX) {
                reviewed.push(name);
            }
        }
        return { near, onScreen, reviewed };
    }

    private setMounted(near: string[]): boolean {
        const next = new Set(near);
        const previous = this.mounted;
        const leaving = Array.from(previous).filter((name) => !next.has(name));
        const entering = near.filter((name) => !previous.has(name));
        if (leaving.length === 0 && entering.length === 0) return false;

        // Measured while still mounted, so that its placeholder takes exactly its place.
        for (const name of leaving) {
            const wrapper = this.wrappers.get(name);
            if (wrapper?.isConnected) this.record(name, qcCardKind(this.inputs?.samples[name]), wrapper.getBoundingClientRect().height);
            this.wrappers.delete(name);
        }
        this.mounted = next;
        leaving.forEach(this.notify);
        entering.forEach(this.notify);
        return true;
    }

    private record(name: string, kind: QcCardKind, height: number) {
        if (height <= 0) return;
        this.measured.set(name, { kind, height });
        this.typical[kind] = height;
    }

    private notify = (name: string) => {
        this.listeners.get(name)?.forEach((listener) => listener());
    };
}

export interface QcCardWindowOptions extends QcCardWindowInputs {
    page: number;
    pageSize: QcPageSize;
    pageNames: string[];
}

/**
 * Mounts only the cards in or near the visible area of the review, reports the ones on screen to the
 * parent, and reports the cards seen: settled, with their bottom edge inside the visible area. Returns
 * the refs to put on the scroll container, its content, the bar of the page controls and the list of
 * wrappers, the scroll handler, and the store each wrapper reads.
 */
export const useQcCardWindow = (options: QcCardWindowOptions) => {
    const [win] = React.useState(() => new QcCardWindow());
    // MUI renders the dialog in a portal one commit after it opens: keeping the scroll container in
    // state runs the first measurement once it is there.
    const [scroller, setScroller] = React.useState<HTMLElement | null>(null);
    const scrollRef = React.useCallback((el: HTMLElement | null) => {
        win.attachScroller(el);
        setScroller(el);
    }, [win]);

    const { open, page, pageSize, pageNames, samples, reviewedNames } = options;
    const pageKey = pageNames.join("\n");

    // Measurements run outside render (scroll, frames, observers): they read the latest props.
    React.useLayoutEffect(() => { win.setInputs(options); });
    React.useLayoutEffect(() => { win.forgetReported(); }, [win, reviewedNames]);
    // Before the measurements below, which then see the new page where it is shown: from its first
    // card after a change of page, at the card that was being looked at after a change of page size.
    const shownPageSize = React.useRef(pageSize);
    React.useLayoutEffect(() => {
        if (shownPageSize.current === pageSize) {
            win.scrollToPageTop();
        } else {
            shownPageSize.current = pageSize;
            win.scrollToLookedAt();
        }
    }, [win, page, pageSize]);
    // Synchronous, before the browser paints, so that a new page does not flash empty placeholders.
    React.useLayoutEffect(() => {
        if (!open) return;
        win.startSession();
        win.measure();
    }, [win, scroller, open, page]);
    React.useLayoutEffect(() => { win.measure(); }, [win, pageKey]);
    // A card that settles while its bottom edge is on screen is reviewed without any scroll.
    React.useEffect(() => { win.schedule(); }, [win, samples]);
    React.useEffect(() => win.observeResizes(), [win, scroller]);
    React.useEffect(() => () => win.cancelScheduled(), [win]);

    const store: QcCardStore = win;
    return { scrollRef, contentRef: win.attachContent, listRef: win.attachList, headerRef: win.attachHeader, onScroll: win.schedule, store };
};
