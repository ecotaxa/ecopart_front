import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import ConfirmDialogHost from '@/shared/components/ConfirmDialog';
import { mockQcGraphs } from '@/test/helpers/qcGraphs.fixtures';
import type { QcSampleState } from '../utils/qcReview';
import { QcReviewDialog } from './QcReviewDialog';

type DialogProps = React.ComponentProps<typeof QcReviewDialog>;

const sampleList = (count: number, from = 1) =>
    Array.from({ length: count }, (_, i) => `s-${String(from + i).padStart(2, '0')}`);
const done = (name: string): QcSampleState => ({ status: 'done', graphs: mockQcGraphs(name) });
const allDone = (names: string[]): Record<string, QcSampleState> =>
    Object.fromEntries(names.map((name) => [name, done(name)]));

const makeProps = (overrides: Partial<DialogProps> = {}): DialogProps => {
    const sampleNames = overrides.sampleNames ?? sampleList(3);
    return {
        open: true,
        onClose: vi.fn(),
        sampleNames,
        samples: {},
        page: 0,
        pageCount: 1,
        pageNames: sampleNames,
        onPageChange: vi.fn(),
        pageSize: 'all',
        onPageSizeChange: vi.fn(),
        reviewedNames: new Set(),
        onSamplesReviewed: vi.fn(),
        onVisibleSamplesChange: vi.fn(),
        isImporting: false,
        onRemoveSample: vi.fn(),
        onRetrySample: vi.fn(),
        keptPendingNames: new Set(),
        onKeepSamplePending: vi.fn(),
        onImport: vi.fn(),
        ...overrides,
    };
};

/** The import confirmation goes through the app-wide confirm dialog: its host is rendered too. */
const renderDialog = (props: DialogProps) => {
    const ui = (p: DialogProps) => <><QcReviewDialog {...p} /><ConfirmDialogHost /></>;
    const view = render(ui(props));
    return { ...view, rerenderDialog: (next: DialogProps) => view.rerender(ui(next)) };
};

const qcDialog = () => screen.getByRole('dialog', { name: /visual quality control and import/i });
const footerButtons = () =>
    within(qcDialog().querySelector('.MuiDialogActions-root') as HTMLElement).getAllByRole('button');
const footerLabels = () => footerButtons().map((button) => button.textContent);
const wrapperOf = (name: string) => document.querySelector(`[data-sample-name="${name}"]`) as HTMLElement;
const findConfirmation = () => screen.findByRole('dialog', { name: 'Not every sample has been reviewed' });
const confirmationClosed = () =>
    waitFor(() => expect(screen.queryByRole('dialog', { name: 'Not every sample has been reviewed' })).not.toBeInTheDocument());

/** Lets the measurements scheduled on animation frames run (a pass, then the follow-up once cards mount). */
const nextFrames = async (count = 3) => {
    for (let i = 0; i < count; i++) {
        await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    }
};

/**
 * JSDOM has no layout. This fakes one: the scroll container shows `viewport` px, the sample wrappers
 * are stacked from `listTop` px, each one a card of `cardHeight` px (or the height given to it with
 * `setCardHeight`) followed by a 24 px gap, and `scrollTo(y)` scrolls the dialog. With `header`, the
 * bar of the page controls is 60 px high just above the list and sticks to the top of the view.
 * `restore()` puts back the stubs of the test setup.
 */
const fakeCardLayout = ({ viewport = 600, listTop = 300, cardHeight = 400, gap = 24, header = false } = {}) => {
    const HEADER_HEIGHT = 60;
    let scrollTop = 0;
    let top = listTop;
    const heights = new Map<string, number>();
    const setupRect = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect')!;
    const box = (boxTop: number, height: number) =>
        ({ top: boxTop, bottom: boxTop + height, height, left: 0, right: 100, width: 100, x: 0, y: boxTop, toJSON: () => ({}) }) as DOMRect;
    const isScroller = (el: Element) => el.classList.contains('MuiDialogContent-root');
    const isWrapper = (el: Element | null | undefined): boolean => !!el?.hasAttribute('data-sample-name');
    // The bar of the page controls: the element just before the list of wrappers.
    const isHeader = (el: Element) => header && isWrapper(el.nextElementSibling?.firstElementChild);
    const heightOf = (wrapper: Element) => heights.get(wrapper.getAttribute('data-sample-name')!) ?? cardHeight;
    const wrapperTop = (wrapper: Element) => {
        let y = top - scrollTop;
        for (const sibling of Array.from(wrapper.parentElement!.children)) {
            if (sibling === wrapper) break;
            y += heightOf(sibling) + gap;
        }
        return y;
    };

    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        get(this: HTMLElement) { return isScroller(this) ? viewport : 0; },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
        configurable: true,
        get(this: HTMLElement) { return isHeader(this) ? HEADER_HEIGHT : 0; },
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
        configurable: true,
        get(this: HTMLElement) { return isScroller(this) ? scrollTop : 0; },
        set(this: HTMLElement, value: number) { if (isScroller(this)) scrollTop = Math.max(0, value); },
    });
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
        configurable: true,
        value(this: HTMLElement) {
            if (isScroller(this)) return box(0, viewport);
            if (isHeader(this)) return box(Math.max(0, top - HEADER_HEIGHT - scrollTop), HEADER_HEIGHT);
            // The list of wrappers: it starts where the first card does.
            if (isWrapper(this.firstElementChild)) return box(top - scrollTop, 0);
            if (isWrapper(this)) return box(wrapperTop(this), heightOf(this) + gap);
            const parent = this.parentElement;
            // The card itself: the first child of a wrapper, without the gap.
            if (parent && isWrapper(parent) && parent.firstElementChild === this) return box(wrapperTop(parent), heightOf(parent));
            return (setupRect.value as () => DOMRect).call(this);
        },
    });

    return {
        scrollTo: (y: number) => {
            scrollTop = y;
            fireEvent.scroll(document.querySelector('.MuiDialogContent-root')!);
        },
        scrollTop: () => scrollTop,
        setCardHeight: (name: string, height: number) => { heights.set(name, height); },
        /** What is above the list grows or shrinks (the list of names expanded, for instance). */
        moveList: (y: number) => { top = y; },
        restore: () => {
            for (const prop of ['clientHeight', 'offsetHeight', 'scrollTop']) {
                delete (HTMLElement.prototype as unknown as Record<string, unknown>)[prop];
            }
            Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', setupRect);
        },
    };
};

describe('components/QcReviewDialog', () => {
    let layout: ReturnType<typeof fakeCardLayout> | null = null;

    afterEach(() => {
        layout?.restore();
        layout = null;
    });

    describe('Page size and pagination', () => {
        it('TC-QCD1 - the samples per page selector lists the sizes and reports the choice', async () => {
            const names = sampleList(6);
            const props = makeProps({ sampleNames: names, pageNames: names.slice(0, 5), pageSize: 5, pageCount: 2 });
            const user = userEvent.setup();
            const { unmount } = renderDialog(props);

            const selector = screen.getByRole('combobox', { name: /samples per page/i });
            expect(selector).toHaveTextContent('5');

            await user.click(selector);
            const listbox = await screen.findByRole('listbox');
            expect(within(listbox).getAllByRole('option').map((option) => option.textContent))
                .toEqual(['5', '10', '20', '50', '100', 'All']);
            await user.click(within(listbox).getByRole('option', { name: '20' }));
            expect(props.onPageSizeChange).toHaveBeenLastCalledWith(20);

            await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
            await user.click(selector);
            await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'All' }));
            expect(props.onPageSizeChange).toHaveBeenLastCalledWith('all');
            unmount();

            // Five samples or fewer: reviewed whole, nothing to choose.
            renderDialog(makeProps({ sampleNames: sampleList(5) }));
            expect(screen.queryByRole('combobox', { name: /samples per page/i })).not.toBeInTheDocument();
        });

        it('TC-QCD2 - a long list shows where the page is, with the pagination above and below the cards', async () => {
            const names = sampleList(30);
            const props = makeProps({ sampleNames: names, pageNames: names.slice(10, 20), page: 1, pageCount: 3, pageSize: 10 });
            const user = userEvent.setup();
            const { rerenderDialog } = renderDialog(props);

            expect(screen.getByText('Page 2 of 3, samples 11 to 20 of 30')).toBeInTheDocument();

            const top = screen.getByRole('navigation', { name: 'QC review pages, top' });
            await user.click(within(top).getByRole('button', { name: 'Go to page 3' }));
            expect(props.onPageChange).toHaveBeenLastCalledWith(2);

            const bottom = screen.getByRole('navigation', { name: 'QC review pages, bottom' });
            await user.click(within(bottom).getByRole('button', { name: 'Go to previous page' }));
            expect(props.onPageChange).toHaveBeenLastCalledWith(0);

            // A new page starts at its top and reports its cards.
            const scroller = document.querySelector('.MuiDialogContent-root') as HTMLElement;
            scroller.scrollTop = 500;
            rerenderDialog({ ...props, page: 2, pageNames: names.slice(20) });
            expect(scroller.scrollTop).toBe(0);
            expect(screen.getByText('Page 3 of 3, samples 21 to 30 of 30')).toBeInTheDocument();
            expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(names.slice(20));

            // One page ("All"): no pagination at all.
            rerenderDialog({ ...props, page: 0, pageCount: 1, pageSize: 'all', pageNames: names });
            expect(screen.queryByRole('navigation', { name: /QC review pages/i })).not.toBeInTheDocument();
            expect(screen.queryByText(/^Page \d+ of \d+/)).not.toBeInTheDocument();
        });
    });

    describe('Footer', () => {
        it('TC-QCD3 - everything reviewed with graphs: IMPORT & VALIDATE and IMPORT & PENDING, no confirmation', async () => {
            const names = sampleList(3);
            const props = makeProps({ sampleNames: names, samples: allDone(names), reviewedNames: new Set(names) });
            const user = userEvent.setup();
            renderDialog(props);

            expect(footerLabels()).toEqual(['IMPORT & VALIDATE', 'IMPORT & PENDING', 'CANCEL IMPORT']);

            await user.click(screen.getByRole('button', { name: 'IMPORT & VALIDATE' }));
            expect(props.onImport).toHaveBeenLastCalledWith('all');
            await user.click(screen.getByRole('button', { name: 'IMPORT & PENDING' }));
            expect(props.onImport).toHaveBeenLastCalledWith('none');

            expect(props.onImport).toHaveBeenCalledTimes(2);
            expect(screen.queryByRole('dialog', { name: 'Not every sample has been reviewed' })).not.toBeInTheDocument();
        });

        it('TC-QCD4 - nothing reviewed: IMPORT & PENDING only, confirmed before importing', async () => {
            const names = sampleList(3);
            const props = makeProps({ sampleNames: names, samples: allDone(names) });
            const user = userEvent.setup();
            renderDialog(props);

            expect(footerLabels()).toEqual(['IMPORT & PENDING', 'CANCEL IMPORT']);

            await user.click(screen.getByRole('button', { name: 'IMPORT & PENDING' }));
            const confirmation = await findConfirmation();
            expect(confirmation).toHaveTextContent(
                '3 of 3 samples have not been reviewed. All 3 samples will be imported as pending: their visual quality '
                + 'control can be done later, in the Quality checks tab of each sample.',
            );

            // KEEP REVIEWING goes back to the graphs, nothing else.
            await user.click(within(confirmation).getByRole('button', { name: 'KEEP REVIEWING' }));
            await confirmationClosed();
            expect(props.onImport).not.toHaveBeenCalled();
            expect(qcDialog()).toBeInTheDocument();

            await user.click(screen.getByRole('button', { name: 'IMPORT & PENDING' }));
            await user.click(within(await findConfirmation()).getByRole('button', { name: 'IMPORT AS PENDING' }));
            await waitFor(() => expect(props.onImport).toHaveBeenCalledWith('none'));
            expect(props.onImport).toHaveBeenCalledTimes(1);
        });

        it('TC-QCD5 - partial review: three imports, each one confirmed, the mixed one counting both sides', async () => {
            const names = sampleList(5);
            const props = makeProps({ sampleNames: names, samples: allDone(names), reviewedNames: new Set(names.slice(0, 2)) });
            const user = userEvent.setup();
            const { rerenderDialog } = renderDialog(props);

            expect(footerLabels()).toEqual([
                'IMPORT : 2 VALIDATED, 3 PENDING', 'IMPORT & VALIDATE ALL', 'IMPORT & PENDING', 'CANCEL IMPORT',
            ]);

            const cases = [
                {
                    button: 'IMPORT : 2 VALIDATED, 3 PENDING',
                    text: '3 of 5 samples have not been reviewed. They will be imported as pending: their visual quality control '
                        + 'can be done later, in the Quality checks tab of each sample. The 2 reviewed samples will be imported as validated.',
                    confirm: 'IMPORT',
                    validation: 'reviewed',
                },
                {
                    button: 'IMPORT & VALIDATE ALL',
                    text: '3 of 5 samples have not been reviewed. IMPORT & VALIDATE ALL marks every sample as validated, '
                        + 'including those whose graphs you have not looked at.',
                    confirm: 'VALIDATE ALL AND IMPORT',
                    validation: 'all',
                },
                {
                    button: 'IMPORT & PENDING',
                    text: '3 of 5 samples have not been reviewed. All 5 samples will be imported as pending: their visual quality '
                        + 'control can be done later, in the Quality checks tab of each sample.',
                    confirm: 'IMPORT AS PENDING',
                    validation: 'none',
                },
            ];
            for (const { button, text, confirm, validation } of cases) {
                await user.click(screen.getByRole('button', { name: button }));
                const confirmation = await findConfirmation();
                expect(confirmation).toHaveTextContent(text);
                await user.click(within(confirmation).getByRole('button', { name: confirm }));
                await waitFor(() => expect(props.onImport).toHaveBeenLastCalledWith(validation));
                await confirmationClosed();
            }
            expect(props.onImport).toHaveBeenCalledTimes(3);

            // One sample left to review: the singular.
            rerenderDialog({ ...props, reviewedNames: new Set(names.slice(0, 4)) });
            await user.click(screen.getByRole('button', { name: 'IMPORT : 4 VALIDATED, 1 PENDING' }));
            expect(await findConfirmation()).toHaveTextContent(
                '1 of 5 samples has not been reviewed. It will be imported as pending: its visual quality control can be done '
                + 'later, in the Quality checks tab of the sample. The 4 reviewed samples will be imported as validated.',
            );
        });

        it('TC-QCD6 - a sample without graphs goes pending even when reviewed, and blocks VALIDATE ALL', async () => {
            const [withGraphs, failed, unreviewed] = sampleList(3);
            const props = makeProps({
                sampleNames: [withGraphs, failed, unreviewed],
                samples: { [withGraphs]: done(withGraphs), [failed]: { status: 'error', message: 'Request timed out (504)' }, [unreviewed]: done(unreviewed) },
                reviewedNames: new Set([withGraphs, failed]),
            });
            const user = userEvent.setup();
            renderDialog(props);

            expect(footerLabels()).toEqual([
                'IMPORT : 1 VALIDATED, 2 PENDING', 'IMPORT & VALIDATE ALL', 'IMPORT & PENDING', 'CANCEL IMPORT',
            ]);
            expect(screen.getByRole('button', { name: 'IMPORT & VALIDATE ALL' })).toBeDisabled();
            expect(screen.getByRole('button', { name: 'IMPORT : 1 VALIDATED, 2 PENDING' })).toBeEnabled();
            expect(screen.getByRole('button', { name: 'IMPORT & PENDING' })).toBeEnabled();
            expect(screen.getByText('1 sample has no QC graphs: import as pending, or remove it to validate.')).toBeInTheDocument();

            await user.click(screen.getByRole('button', { name: 'IMPORT : 1 VALIDATED, 2 PENDING' }));
            const confirmation = await findConfirmation();
            expect(confirmation).toHaveTextContent('The 1 reviewed sample will be imported as validated.');
            expect(confirmation).toHaveTextContent('1 reviewed sample has no QC graphs and will be imported as pending too.');
            await user.click(within(confirmation).getByRole('button', { name: 'IMPORT' }));
            await waitFor(() => expect(props.onImport).toHaveBeenCalledWith('reviewed'));
        });

        it('TC-QCD17 - KEEP PENDING on a card keeps a reviewed sample out of every validation, and the buttons say so', async () => {
            const names = sampleList(5);
            const [first, second, third, , last] = names;
            // s-05 is still computing: only a card with graphs can be kept pending.
            const samples = { ...allDone(names.slice(0, 4)), [last]: { status: 'loading' } as QcSampleState };
            const props = makeProps({ sampleNames: names, samples, reviewedNames: new Set([first, second, third]) });
            const user = userEvent.setup();
            const { rerenderDialog } = renderDialog(props);

            expect(within(wrapperOf(last)).queryByRole('button', { name: 'KEEP PENDING' })).not.toBeInTheDocument();
            await user.click(within(wrapperOf(second)).getByRole('button', { name: 'KEEP PENDING' }));
            expect(props.onKeepSamplePending).toHaveBeenLastCalledWith(second, true);

            // s-02 reviewed then kept pending, s-04 kept pending without its end having been on screen.
            const kept = { ...props, keptPendingNames: new Set([second, names[3]]) };
            rerenderDialog(kept);
            expect(within(wrapperOf(second)).getAllByText('Kept pending').length).toBeGreaterThan(0);
            expect(within(wrapperOf(second)).queryByText('Reviewed')).not.toBeInTheDocument();
            expect(within(wrapperOf(first)).getByText('Reviewed')).toBeInTheDocument();
            // Both count as dealt with; 2 samples left to validate among the reviewed, 3 with "all".
            expect(screen.getByText('4 of 5 samples reviewed')).toBeInTheDocument();
            expect(footerLabels()).toEqual([
                'IMPORT : 2 VALIDATED, 3 PENDING', 'IMPORT & VALIDATE ALL EXCEPT 2 KEPT PENDING', 'IMPORT & PENDING', 'CANCEL IMPORT',
            ]);

            await user.click(screen.getByRole('button', { name: 'IMPORT & VALIDATE ALL EXCEPT 2 KEPT PENDING' }));
            let confirmation = await findConfirmation();
            expect(confirmation).toHaveTextContent('1 of 5 samples has not been reviewed. This import marks every other sample as validated, including the one whose graphs you have not looked at. The 2 samples you kept pending stay pending.');
            await user.click(within(confirmation).getByRole('button', { name: 'VALIDATE THE OTHERS AND IMPORT' }));
            await waitFor(() => expect(props.onImport).toHaveBeenLastCalledWith('all'));
            await confirmationClosed();

            await user.click(screen.getByRole('button', { name: 'IMPORT : 2 VALIDATED, 3 PENDING' }));
            confirmation = await findConfirmation();
            expect(confirmation).toHaveTextContent('The 2 reviewed samples will be imported as validated. The 2 samples you kept pending stay pending.');
            await user.click(within(confirmation).getByRole('button', { name: 'KEEP REVIEWING' }));
            await confirmationClosed();

            await user.click(within(wrapperOf(second)).getByRole('button', { name: 'UNDO KEEP PENDING' }));
            expect(props.onKeepSamplePending).toHaveBeenLastCalledWith(second, false);

            // Every sample dealt with, one kept pending: the mixed button alone says what is validated,
            // "validate all" would do the same and is not offered. No confirmation.
            rerenderDialog({ ...props, samples: allDone(names), reviewedNames: new Set(names), keptPendingNames: new Set([second]) });
            expect(footerLabels()).toEqual(['IMPORT : 4 VALIDATED, 1 PENDING', 'IMPORT & PENDING', 'CANCEL IMPORT']);
            await user.click(screen.getByRole('button', { name: 'IMPORT : 4 VALIDATED, 1 PENDING' }));
            await waitFor(() => expect(props.onImport).toHaveBeenLastCalledWith('reviewed'));
            expect(screen.queryByRole('dialog', { name: 'Not every sample has been reviewed' })).not.toBeInTheDocument();

            // Every reviewed sample kept pending: nothing to validate, IMPORT & PENDING alone.
            rerenderDialog({ ...props, samples: allDone(names), reviewedNames: new Set(names), keptPendingNames: new Set(names) });
            expect(footerLabels()).toEqual(['IMPORT & PENDING', 'CANCEL IMPORT']);
        });

        it('TC-QCD7 - a not importable sample, or an import in flight, disables every import', () => {
            const [good, bad] = sampleList(2);
            const props = makeProps({
                sampleNames: [good, bad],
                samples: { [good]: done(good), [bad]: { status: 'notImportable' } },
                reviewedNames: new Set([good]),
            });
            const { rerenderDialog } = renderDialog(props);

            expect(screen.getByText('Remove the non-importable sample (s-02) to continue.')).toBeInTheDocument();
            const imports = footerButtons().filter((button) => button.textContent !== 'CANCEL IMPORT');
            expect(imports.length).toBeGreaterThan(0);
            imports.forEach((button) => expect(button).toBeDisabled());
            expect(screen.getByRole('button', { name: 'CANCEL IMPORT' })).toBeEnabled();

            rerenderDialog({ ...props, samples: allDone([good, bad]), reviewedNames: new Set([good, bad]), isImporting: true });
            expect(footerLabels()).toEqual(['IMPORT & VALIDATE', 'IMPORT & PENDING', 'CANCEL IMPORT']);
            expect(screen.getByRole('button', { name: 'IMPORT & VALIDATE' })).toBeDisabled();
            expect(screen.getByRole('button', { name: 'IMPORT & PENDING' })).toBeDisabled();
            screen.getAllByRole('button', { name: 'REMOVE FROM IMPORT' }).forEach((button) => expect(button).toBeDisabled());
        });

        it('TC-QCD8 - the footer counts the reviewed samples, in words and on a progress bar', () => {
            const names = sampleList(4);
            const props = makeProps({ sampleNames: names, reviewedNames: new Set([names[0]]) });
            const { rerenderDialog } = renderDialog(props);

            expect(screen.getByText('1 of 4 samples reviewed')).toBeInTheDocument();
            expect(screen.getByRole('progressbar', { name: '1 of 4 samples reviewed' })).toHaveAttribute('aria-valuenow', '25');

            rerenderDialog({ ...props, reviewedNames: new Set(names) });
            expect(screen.getByRole('progressbar', { name: '4 of 4 samples reviewed' })).toHaveAttribute('aria-valuenow', '100');
        });
    });

    describe('Reviewed cards and lazy mounting', () => {
        it('TC-QCD9 - with a layout, only the settled cards whose bottom edge was on screen are reviewed, once', async () => {
            // Six cards of 400 px every 424 px from y = 300, in a 600 px view: s-03 is still computing.
            layout = fakeCardLayout();
            const names = sampleList(6);
            const samples: Record<string, QcSampleState> = { ...allDone(names), 's-03': { status: 'loading' } };
            const props = makeProps({ sampleNames: names, samples });
            const { rerenderDialog } = renderDialog(props);
            await nextFrames();

            // At the top, the first card ends at y = 700, below the view.
            expect(props.onSamplesReviewed).not.toHaveBeenCalled();

            // y = 500: the ends of s-01 (200) and s-02 (624, within the 24 px slack) are on screen.
            layout.scrollTo(500);
            await waitFor(() => expect(props.onSamplesReviewed).toHaveBeenCalledTimes(1));
            expect(props.onSamplesReviewed).toHaveBeenLastCalledWith(['s-01', 's-02']);

            // y = 1000: the end of s-03 is on screen, but it is still computing.
            layout.scrollTo(1000);
            await nextFrames();
            expect(props.onSamplesReviewed).toHaveBeenCalledTimes(1);

            // Its graphs arrive while its end is on screen: reviewed without any scroll.
            rerenderDialog({ ...props, samples: allDone(names) });
            await waitFor(() => expect(props.onSamplesReviewed).toHaveBeenCalledTimes(2));
            expect(props.onSamplesReviewed).toHaveBeenLastCalledWith(['s-03']);

            // A jump to y = 2200 passes s-04 without its end ever being on screen.
            layout.scrollTo(2200);
            await waitFor(() => expect(props.onSamplesReviewed).toHaveBeenCalledTimes(3));
            expect(props.onSamplesReviewed).toHaveBeenLastCalledWith(['s-05', 's-06']);

            // Back up: s-01 and s-02 are not reported again.
            layout.scrollTo(500);
            await nextFrames();
            expect(props.onSamplesReviewed).toHaveBeenCalledTimes(3);
            expect(vi.mocked(props.onSamplesReviewed).mock.calls.flat(2)).toEqual(['s-01', 's-02', 's-03', 's-05', 's-06']);
        });

        it('TC-QCD10 - without layout, every card is mounted and every settled card is reviewed at once', async () => {
            const names = sampleList(4);
            const samples: Record<string, QcSampleState> = {
                's-01': done('s-01'),
                's-02': { status: 'error', message: 'Request timed out (504)' },
                's-03': { status: 'loading' },
                's-04': done('s-04'),
            };
            const props = makeProps({ sampleNames: names, samples });
            const { rerenderDialog } = renderDialog(props);

            names.forEach((name) => expect(within(wrapperOf(name)).getByText(`Sample : ${name}`)).toBeInTheDocument());
            expect(props.onSamplesReviewed).toHaveBeenCalledWith(['s-01', 's-02', 's-04']);
            expect(props.onVisibleSamplesChange).toHaveBeenCalledWith(names);
            await nextFrames();
            expect(props.onSamplesReviewed).toHaveBeenCalledTimes(1);
            expect(props.onVisibleSamplesChange).toHaveBeenCalledTimes(1);

            // A reviewed card says so.
            rerenderDialog({ ...props, reviewedNames: new Set(['s-01', 's-02', 's-04']) });
            expect(within(wrapperOf('s-01')).getByText('Reviewed')).toBeInTheDocument();
            expect(within(wrapperOf('s-02')).getByText('Reviewed')).toBeInTheDocument();
            expect(within(wrapperOf('s-03')).queryByText('Reviewed')).not.toBeInTheDocument();
        });

        it('TC-QCD11 - with a layout, only the cards near the view are mounted, and only the ones on screen are reported', async () => {
            // Eight cards every 424 px from y = 300, a 600 px view: mounted within 900 px of it.
            layout = fakeCardLayout();
            const names = sampleList(8);
            const props = makeProps({ sampleNames: names, samples: allDone(names) });
            renderDialog(props);
            await nextFrames();

            expect(Array.from(document.querySelectorAll('[data-sample-name]'), (el) => el.getAttribute('data-sample-name'))).toEqual(names);
            // On screen: s-01 alone (300 to 724 in a view of 0 to 600). Mounted: down to s-03.
            expect(props.onVisibleSamplesChange).toHaveBeenCalledTimes(1);
            expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(['s-01']);
            for (const name of ['s-01', 's-02', 's-03']) {
                expect(within(wrapperOf(name)).getByText(`Sample : ${name}`)).toBeInTheDocument();
                expect(wrapperOf(name).querySelector('svg')).not.toBeNull();
            }
            for (const name of ['s-04', 's-08']) {
                expect(wrapperOf(name)).toBeEmptyDOMElement();
                expect(parseFloat(wrapperOf(name).style.height)).toBeGreaterThan(0);
            }

            // Scrolled down: s-01 leaves, its placeholder keeps the height it was measured at. The cards
            // mounted above the screen (s-02 to s-04) are not reported: they would be computed before
            // the ones the operator looks at.
            layout.scrollTo(2000);
            await waitFor(() => expect(props.onVisibleSamplesChange).toHaveBeenCalledTimes(2));
            expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(['s-05', 's-06']);
            expect(within(wrapperOf('s-02')).getByText('Sample : s-02')).toBeInTheDocument();
            expect(wrapperOf('s-01')).toBeEmptyDOMElement();
            expect(wrapperOf('s-01').style.height).toBe('424px');
            expect(within(wrapperOf('s-08')).getByText('Sample : s-08')).toBeInTheDocument();

            // A scroll that does not change the cards on screen reports nothing.
            layout.scrollTo(2010);
            await nextFrames();
            expect(props.onVisibleSamplesChange).toHaveBeenCalledTimes(2);
        });
    });

    describe('Introduction', () => {
        it('TC-QCD12 - beyond 20 names, the list shows the first 20 and how many more, with a toggle', async () => {
            const names = sampleList(25);
            const user = userEvent.setup();
            renderDialog(makeProps({ sampleNames: names }));

            const intro = screen.getByText(/You are about to import/);
            expect(intro).toHaveTextContent(`You are about to import 25 samples : ${names.slice(0, 20).join(', ')} and 5 more`);
            expect(intro).not.toHaveTextContent('s-21');

            await user.click(within(intro).getByRole('button', { name: 'SHOW ALL' }));
            expect(intro).toHaveTextContent(names.join(', '));
            expect(intro).not.toHaveTextContent('more');

            await user.click(within(intro).getByRole('button', { name: 'SHOW LESS' }));
            expect(intro).toHaveTextContent(`${names.slice(0, 20).join(', ')} and 5 more`);
        });
    });

    describe('Long reviews', () => {
        it('TC-QCD13 - Escape does not close the review, only CANCEL IMPORT does', async () => {
            const names = sampleList(3);
            const props = makeProps({ sampleNames: names, samples: allDone(names) });
            const user = userEvent.setup();
            renderDialog(props);

            await user.keyboard('{Escape}');
            expect(qcDialog()).toBeInTheDocument();
            expect(props.onClose).not.toHaveBeenCalled();

            await user.click(screen.getByRole('button', { name: 'CANCEL IMPORT' }));
            expect(props.onClose).toHaveBeenCalledTimes(1);
        });

        it('TC-QCD14 - a card says whether its graphs are being computed or wait for their turn', () => {
            const names = sampleList(3);
            renderDialog(makeProps({ sampleNames: names, samples: { 's-01': done('s-01'), 's-02': { status: 'loading' } } }));

            expect(within(wrapperOf('s-02')).getByText('Computing QC graphs…')).toBeInTheDocument();
            expect(within(wrapperOf('s-02')).getByRole('progressbar')).toBeInTheDocument();
            expect(within(wrapperOf('s-03')).getByText(/Waiting for its turn/)).toBeInTheDocument();
            expect(within(wrapperOf('s-03')).queryByRole('progressbar')).not.toBeInTheDocument();
        });

        it('TC-QCD15 - a new page size brings back the card that was being looked at, a new page starts at its first card', async () => {
            // Page 2 of 3 (s-11 to s-20), cards every 424 px from y = 300, the 60 px bar of the page controls above them.
            layout = fakeCardLayout({ header: true });
            const names = sampleList(30);
            const props = makeProps({ sampleNames: names, samples: allDone(names), page: 1, pageCount: 3, pageSize: 10, pageNames: names.slice(10, 20) });
            const { rerenderDialog } = renderDialog(props);
            await nextFrames();

            // y = 1500: of s-13 (card from 1148 to 1548) only the gap under it shows below the bar, the
            // card looked at is s-14.
            layout.scrollTo(1500);
            await waitFor(() => expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(['s-14', 's-15']));

            // y = 1400: 88 px of s-13 show under the bar, it is the card looked at.
            layout.scrollTo(1400);
            await waitFor(() => expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(['s-13', 's-14', 's-15']));

            // "All": s-13 is the 13th card of the list (300 + 12 x 424), shown just under the bar.
            rerenderDialog({ ...props, page: 0, pageCount: 1, pageSize: 'all', pageNames: names });
            expect(layout.scrollTop()).toBe(300 + 12 * 424 - 60);
            await waitFor(() => expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(['s-13', 's-14']));

            // Pages of 5: the hook shows the page of s-13 (s-11 to s-15), where it is the 3rd card.
            rerenderDialog({ ...props, page: 2, pageCount: 6, pageSize: 5, pageNames: names.slice(10, 15) });
            expect(layout.scrollTop()).toBe(300 + 2 * 424 - 60);

            // A change of page, at the same page size: its first card under the bar, which stays stuck
            // (the pagination does not leave the pointer).
            rerenderDialog({ ...props, page: 3, pageCount: 6, pageSize: 5, pageNames: names.slice(15, 20) });
            expect(layout.scrollTop()).toBe(300 - 60);
            await waitFor(() => expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(['s-16', 's-17']));

            // From the top of the dialog, where the bar does not stick yet, a change of page moves nothing.
            layout.scrollTo(100);
            await nextFrames();
            rerenderDialog({ ...props, page: 4, pageCount: 6, pageSize: 5, pageNames: names.slice(20, 25) });
            expect(layout.scrollTop()).toBe(100);
        });

        it('TC-QCD16 - the card being read stays in place when a card above it changes height', async () => {
            layout = fakeCardLayout({ header: true });
            const names = sampleList(8);
            const props = makeProps({ sampleNames: names, samples: allDone(names) });
            const { rerenderDialog } = renderDialog(props);
            await nextFrames();

            // y = 2000, the bar sticks: s-05 (1996 to 2420) is the first card under it.
            layout.scrollTo(2000);
            await waitFor(() => expect(props.onVisibleSamplesChange).toHaveBeenLastCalledWith(['s-05', 's-06']));
            const topOf = (name: string) => wrapperOf(name).getBoundingClientRect().top;
            expect(topOf('s-05')).toBe(-4);

            // s-02, above the screen, grows by 300 px (its graphs arrive): the scroll follows, s-05 does not move.
            layout.setCardHeight('s-02', 700);
            rerenderDialog({ ...props, samples: { ...props.samples } });
            await nextFrames();
            expect(layout.scrollTop()).toBe(2300);
            expect(topOf('s-05')).toBe(-4);

            // s-03 grows by 200 px while the operator scrolls down by 50 px: s-05 moves up by those 50 px only.
            layout.setCardHeight('s-03', 600);
            layout.scrollTo(2350);
            await nextFrames();
            expect(layout.scrollTop()).toBe(2550);
            expect(topOf('s-05')).toBe(-54);

            // At the top of the dialog the bar does not stick yet: what grows above the list (the names
            // shown in full) pushes the cards down, and the scroll is left alone.
            layout.scrollTo(0);
            await nextFrames();
            layout.moveList(500);
            rerenderDialog({ ...props, samples: { ...props.samples } });
            await nextFrames();
            expect(layout.scrollTop()).toBe(0);
        });
    });
});
