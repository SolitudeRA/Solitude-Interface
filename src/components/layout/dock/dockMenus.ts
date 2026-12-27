const TOGGLE = '[data-dock-nav-toggle], [data-dock-social-toggle]';
const CLOSE = '[data-dock-nav-close], [data-dock-social-close], .dock-overlay';

function setRssExpanded(root: HTMLElement, expanded: boolean): void {
    const trigger = root.querySelector<HTMLElement>('[data-dock-rss-toggle]');
    const panel = root.querySelector<HTMLElement>('[data-dock-rss-panel]');
    if (!trigger || !panel) return;
    trigger.setAttribute('aria-expanded', String(expanded));
    trigger.classList.toggle('dock-menu-item--active', expanded);
    trigger.style.background = expanded ? 'var(--dock-menu-item-hover-bg)' : '';
    panel.toggleAttribute('inert', !expanded);
    panel.classList.toggle('max-h-60', expanded);
    panel.classList.toggle('opacity-100', expanded);
    panel.classList.toggle('max-h-0', !expanded);
    panel.classList.toggle('opacity-0', !expanded);
    root.querySelector('[data-dock-rss-chevron]')?.classList.toggle('rotate-180', expanded);
}

function renderMenu(root: HTMLElement, open: boolean): void {
    const trigger = root.querySelector<HTMLButtonElement>(TOGGLE);
    if (!trigger) return;
    root.dataset.open = String(open);
    trigger.setAttribute('aria-expanded', String(open));
    trigger.classList.toggle('dock-button--active', open);
    if (root.hasAttribute('data-dock-nav-mobile')) {
        trigger.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
        root.querySelector('[data-dock-nav-open-icon]')?.classList.toggle('hidden', open);
        root.querySelector('[data-dock-nav-close-icon]')?.classList.toggle('hidden', !open);
        if (!open) setRssExpanded(root, false);
    }
    root.querySelectorAll('.dock-overlay, .dock-menu').forEach((element) => {
        element.toggleAttribute('inert', !open);
        element.classList.toggle('pointer-events-auto', open);
        element.classList.toggle('opacity-100', open);
        element.classList.toggle('pointer-events-none', !open);
        element.classList.toggle('opacity-0', !open);
        if (element.classList.contains('dock-menu')) {
            element.classList.toggle('translate-y-0', open);
            element.classList.toggle('scale-100', open);
            element.classList.toggle('translate-y-4', !open);
            element.classList.toggle('scale-95', !open);
        }
    });
}

/** One document-level binding survives Astro swaps, but owns at most one menu. */
export function bindDockMenus() {
    let active: HTMLElement | null = null;
    let previousOverflow = '';

    function close(restoreFocus = false) {
        if (!active) return;
        const root = active;
        active = null;
        renderMenu(root, false);
        document.body.style.overflow = previousOverflow;
        if (restoreFocus) root.querySelector<HTMLElement>(TOGGLE)?.focus({ preventScroll: true });
    }

    const events = new AbortController();
    const { signal } = events;
    document.addEventListener(
        'click',
        (event) => {
            if (!(event.target instanceof Element)) return;
            const root = event.target.closest<HTMLElement>('[data-dock-menu-root]');
            if (!root) return;
            if (event.target.closest(TOGGLE)) {
                if (active === root) return close(true);
                close();
                previousOverflow = document.body.style.overflow;
                active = root;
                renderMenu(root, true);
                document.body.style.overflow = 'hidden';
            } else if (root === active) {
                const rss = event.target.closest('[data-dock-rss-toggle]');
                if (rss) setRssExpanded(root, rss.getAttribute('aria-expanded') !== 'true');
                if (event.target.closest(CLOSE)) close(true);
            }
        },
        { signal }
    );
    document.addEventListener(
        'keydown',
        (event) => {
            if (event.key === 'Escape') close(true);
        },
        { signal }
    );
    document.addEventListener('astro:before-preparation', () => close(), { signal });

    return {
        // The social menu can stay compact even above 1536px. Check the layout result.
        afterLayout() {
            if (active && !active.getClientRects().length) close();
        },
        dispose() {
            close();
            events.abort();
        },
    };
}
