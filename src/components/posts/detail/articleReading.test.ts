// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initArticleReading } from './articleReading';

const firstButton = () =>
    document.querySelector<HTMLButtonElement>('[data-article-toc] [data-toc-target]')!;
const wrapButton = () => document.querySelector<HTMLButtonElement>('[data-code-wrap]')!;
let frame: ((time: number) => void) | undefined;
let fontsReady: () => void;
const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

async function flushFrame() {
    await Promise.resolve();
    const callback = frame;
    frame = undefined;
    callback?.(performance.now());
}

function mount() {
    initArticleReading();
    document.dispatchEvent(new Event('astro:page-load'));
}

beforeEach(() => {
    frame = undefined;
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.stubGlobal(
        'requestAnimationFrame',
        vi.fn((callback: (time: number) => void) => {
            frame = callback;
            return 1;
        })
    );
    vi.stubGlobal(
        'cancelAnimationFrame',
        vi.fn(() => {
            frame = undefined;
        })
    );
    Object.defineProperty(document, 'fonts', {
        configurable: true,
        value: {
            ready: new Promise<void>((resolve) => {
                fontsReady = resolve;
            }),
        },
    });
    document.body.innerHTML = `
        <section data-article-reading-tools>
            <button data-reader-open></button>
            <ol data-mobile-toc-list></ol>
        </section>
        <aside data-article-toc></aside>
        <article class="solitude-article-content">
            <h2 id="alpha">First</h2><h3 id="beta">Second</h3>
            <div class="code-block-shell"><button data-code-wrap>Wrap</button></div>
        </article>`;
    window.history.replaceState({ index: 1 }, '', '/zh/p/sample/');
});

afterEach(() => {
    window.__solitudeArticleReading?.cleanup();
    document.body.replaceChildren();
    if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
    else Reflect.deleteProperty(document, 'fonts');
    vi.unstubAllGlobals();
});

describe('article reading tools', () => {
    it('keeps focused links through duplicate initialization, reflow, font readiness and code controls', async () => {
        mount();
        const button = firstButton();
        button.focus();
        mount();
        window.dispatchEvent(new Event('resize'));
        fontsReady();
        wrapButton().click();
        await flushFrame();
        expect(wrapButton().textContent).toBe('Scroll');
        expect(firstButton()).toBe(button);
        expect(document.activeElement).toBe(button);
        expect(document.querySelectorAll('[data-toc-target]')).toHaveLength(4);
        expect(window.requestAnimationFrame).toHaveBeenCalledOnce();
    });

    it('updates both lists when headings are renamed, inserted, removed or get a new id', async () => {
        mount();
        const heading = document.querySelector('h2')!;
        heading.firstChild!.textContent = 'Changed';
        heading.id = 'updated';
        document.querySelector('h3')!.remove();
        heading.insertAdjacentHTML('afterend', '<div><h4>Added</h4></div>');
        await flushFrame();
        expect(
            Array.from(document.querySelectorAll('[data-toc-target]'), (el) => el.textContent)
        ).toEqual(['Changed', 'Added', 'Changed', 'Added']);
        expect(firstButton().dataset.tocTarget).toBe('updated');
        expect(document.querySelector('h4')!.id).toBeTruthy();
        document.querySelector('h4')!.remove();
        heading.remove();
        await flushFrame();
        expect(document.querySelectorAll('[data-toc-target]')).toHaveLength(0);
        expect(document.querySelector<HTMLButtonElement>('[data-reader-open]')!.hidden).toBe(true);
    });

    it('keeps a cancelled navigation usable and ignores late callbacks after the document is swapped', async () => {
        mount();
        document.dispatchEvent(new Event('astro:before-preparation'));
        wrapButton().click();
        expect(wrapButton().textContent).toBe('Scroll');
        document.dispatchEvent(new Event('astro:before-swap'));
        fontsReady();
        window.dispatchEvent(new Event('resize'));
        await flushFrame();
        expect(window.requestAnimationFrame).not.toHaveBeenCalled();
        wrapButton().click();
        expect(wrapButton().textContent).toBe('Scroll');
        mount();
        wrapButton().click();
        expect(wrapButton().textContent).toBe('Wrap');
    });
});
