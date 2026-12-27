// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindDockMenus } from './dockMenus';

let menus: ReturnType<typeof bindDockMenus>;
const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;

beforeEach(() => {
    document.body.style.overflow = 'auto';
    document.body.innerHTML = ['nav', 'social']
        .map(
            (type) => `
        <div data-dock-menu-root data-dock-${type}-mobile data-open="false">
            <button data-dock-${type}-toggle></button>
            <button class="dock-overlay" inert></button>
            <div class="dock-menu" inert>
                <a data-dock-${type}-close></a>
                ${type === 'nav' ? '<button data-dock-rss-toggle></button><div data-dock-rss-panel inert></div>' : ''}
            </div>
        </div>`
        )
        .join('');
    menus = bindDockMenus();
});

afterEach(() => menus.dispose());

describe('mobile Dock menus', () => {
    it('keeps a single menu open, collapses nested RSS and restores focus and overflow', () => {
        const nav = find('[data-dock-nav-toggle]');
        const social = find('[data-dock-social-toggle]');
        nav.click();
        expect(find('.dock-menu').hasAttribute('inert')).toBe(false);
        find('[data-dock-rss-toggle]').click();
        expect(find('[data-dock-rss-panel]').hasAttribute('inert')).toBe(false);
        social.click();
        expect(nav.getAttribute('aria-expanded')).toBe('false');
        expect(find('.dock-menu').hasAttribute('inert')).toBe(true);
        expect(find('[data-dock-rss-panel]').hasAttribute('inert')).toBe(true);
        expect(document.body.style.overflow).toBe('hidden');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(document.activeElement).toBe(social);
        expect(document.body.style.overflow).toBe('auto');
    });

    it('unlocks only when layout actually hides the active menu', () => {
        const root = find('[data-dock-social-mobile]');
        const rects = vi
            .spyOn(root, 'getClientRects')
            .mockReturnValueOnce([new DOMRect()] as unknown as DOMRectList);
        find('[data-dock-social-toggle]').click();
        menus.afterLayout();
        expect(document.body.style.overflow).toBe('hidden');
        rects.mockRestore();
        menus.afterLayout();
        expect(document.body.style.overflow).toBe('auto');
        expect(root.dataset.open).toBe('false');
    });

    it('does not carry the lock to another page or keep handlers after disposal', () => {
        const nav = find('[data-dock-nav-toggle]');
        nav.click();
        document.dispatchEvent(new Event('astro:before-preparation'));
        expect(document.body.style.overflow).toBe('auto');
        menus.dispose();
        nav.click();
        expect(document.body.style.overflow).toBe('auto');
    });
});
