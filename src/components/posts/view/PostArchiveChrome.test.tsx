// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import PostArchiveView from './PostArchiveView';

let root: Root;

beforeAll(() => {
    (
        globalThis as typeof globalThis & {
            IS_REACT_ACT_ENVIRONMENT: boolean;
        }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: vi.fn().mockImplementation(() => ({
            matches: false,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        })),
    });
});

beforeEach(() => {
    window.history.replaceState(
        null,
        '',
        '/zh/post-view?view=list&archive=years&category=tech&q=server'
    );
    document.body.innerHTML =
        '<div id="post-archive-header-host"></div><div id="post-archive-search-host"></div><div id="archive-chrome-root"></div>';
    root = createRoot(document.getElementById('archive-chrome-root')!);
});

afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = '';
});

describe('post archive URL hydration', () => {
    it('synchronizes static navbar and search props with the live deep link on mount', async () => {
        await act(async () => {
            root.render(
                <PostArchiveView
                    locale="zh"
                    posts={[]}
                    facets={{ categories: [{ slug: 'tech', label: '技术', count: 8 }], types: [] }}
                />
            );
        });

        expect(
            document
                .querySelector('[data-archive-layout-button="years"]')
                ?.getAttribute('aria-selected')
        ).toBe('true');
        expect(document.querySelector('button[aria-pressed="true"]')?.textContent?.trim()).toBe(
            '技术'
        );

        const searchPanel = document.querySelector<HTMLElement>('[data-archive-search-panel]');
        const searchInput = searchPanel?.querySelector<HTMLInputElement>('input');
        expect(searchPanel?.dataset.open).toBe('false');
        expect(searchPanel?.hasAttribute('inert')).toBe(true);
        expect(searchInput?.disabled).toBe(true);

        await act(async () => {
            document.querySelector<HTMLButtonElement>('[data-archive-search-button]')?.click();
        });
        expect(searchPanel?.dataset.open).toBe('true');
        expect(searchPanel?.hasAttribute('inert')).toBe(false);
        expect(searchInput?.disabled).toBe(false);
        expect(searchInput?.value).toBe('server');
        expect(document.activeElement).toBe(searchInput);

        await act(async () => {
            searchInput?.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            );
        });
        expect(searchPanel?.dataset.open).toBe('false');
        expect(searchInput?.disabled).toBe(true);
        expect(document.activeElement).toBe(
            document.querySelector<HTMLButtonElement>('[data-archive-search-button]')
        );
    });

    it('writes one history entry per layout and replaces it on category changes', async () => {
        window.history.replaceState(
            { index: 4 },
            '',
            '/zh/post-view?view=list&archive=years&q=server#results'
        );
        const start = window.history.length;
        await act(async () =>
            root.render(
                <PostArchiveView
                    locale="zh"
                    posts={[]}
                    facets={{ categories: [{ slug: 'tech', label: '技术', count: 8 }], types: [] }}
                />
            )
        );
        await act(async () =>
            document
                .querySelector<HTMLButtonElement>('[data-archive-layout-button="series"]')!
                .click()
        );
        expect(window.history.length).toBe(start + 1);
        const category = Array.from(
            document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')
        ).find((button) => button.textContent?.trim() === '技术')!;
        await act(async () => category.click());
        expect(new URLSearchParams(location.search).get('category')).toBe('tech');
        expect(category.getAttribute('aria-pressed')).toBe('true');
        await act(async () => category.click());
        expect(new URLSearchParams(location.search).has('category')).toBe(false);
        expect(window.history.length).toBe(start + 1);
        expect(window.history.state).toEqual({ index: 4 });
        expect(location.hash).toBe('#results');
        expect(new URLSearchParams(location.search).get('q')).toBe('server');
    });

    it('keeps the input and URL synchronized without losing the latest query', async () => {
        await act(async () => {
            root.render(<PostArchiveView locale="zh" posts={[]} />);
        });
        await act(async () => {
            document.querySelector<HTMLButtonElement>('[data-archive-search-button]')?.click();
        });

        const input = document.querySelector<HTMLInputElement>(
            '[data-archive-search-panel] input'
        )!;
        await act(async () => {
            const valueSetter = Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                'value'
            )?.set;
            valueSetter?.call(input, 'motion');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });

        expect(input.value).toBe('motion');
        expect(new URLSearchParams(window.location.search).get('q')).toBe('motion');
    });
});
