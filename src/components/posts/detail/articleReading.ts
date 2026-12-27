interface TocItem {
    id: string;
    text: string;
    level: number;
}

interface ArticleReadingController {
    initialize: () => void;
    cleanup: () => void;
}

declare global {
    interface Window {
        __solitudeArticleReading?: ArticleReadingController;
    }
}

const HEADING_SELECTOR = 'h2, h3, h4';

function touchesHeadings(change: MutationRecord): boolean {
    const target = change.target instanceof Element ? change.target : change.target.parentElement;
    if (target?.closest(HEADING_SELECTOR)) return true;
    const includesHeading = (node: Node) =>
        node instanceof Element &&
        (node.matches(HEADING_SELECTOR) || Boolean(node.querySelector(HEADING_SELECTOR)));
    return (
        Array.from(change.addedNodes).some(includesHeading) ||
        Array.from(change.removedNodes).some(includesHeading)
    );
}

function mountReadingTools(root: HTMLElement, content: HTMLElement): () => void {
    let disposed = false;
    const articlePath = window.location.pathname;
    const progressBar = root.querySelector<HTMLElement>('[data-reading-progress]');
    const openButton = root.querySelector<HTMLButtonElement>('[data-reader-open]');
    const copyButton = root.querySelector<HTMLButtonElement>('[data-reader-copy]');
    const copyStatus = root.querySelector<HTMLElement>('[data-reader-copy-status]');
    const mobileLayer = root.querySelector<HTMLElement>('[data-mobile-toc-layer]');
    const mobileList = root.querySelector<HTMLOListElement>('[data-mobile-toc-list]');
    const desktopMount = document.querySelector<HTMLElement>('[data-article-toc]');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const timers = new Set<number>();
    let headings: HTMLElement[] = [];
    let headingOffsets: number[] = [];
    let tocItems: TocItem[] = [];
    let activeId = '';
    let lastHashId = window.location.hash.slice(1);
    let frame: number | null = null;
    let hasRenderedToc = false;
    let headingsDirty = false;
    let metricsDirty = false;
    const buttons = new Map<string, HTMLButtonElement[]>();
    let paintedActiveId = '';
    let contentStart = 0;
    let contentEnd = 1;
    let headingObserver: IntersectionObserver | null = null;
    let contentObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;

    const addTimer = (callback: () => void, delay: number) => {
        if (disposed) return;
        const timer = window.setTimeout(() => {
            timers.delete(timer);
            callback();
        }, delay);
        timers.add(timer);
    };

    const createTocButton = (item: TocItem, mobile = false) => {
        const listItem = document.createElement('li');
        listItem.className = mobile
            ? `mobile-toc-item mobile-toc-level-${item.level}`
            : `toc-item toc-level-${item.level}`;

        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.tocTarget = item.id;
        button.className = mobile ? 'mobile-toc-link' : 'toc-link';
        button.textContent = item.text;
        button.title = item.text;
        listItem.append(button);
        const targets = buttons.get(item.id) ?? [];
        targets.push(button);
        buttons.set(item.id, targets);

        return listItem;
    };

    const renderToc = () => {
        buttons.clear();
        paintedActiveId = '';
        const hasHeadings = tocItems.length > 0;
        if (openButton) openButton.hidden = !hasHeadings;

        if (mobileList) {
            mobileList.replaceChildren(...tocItems.map((item) => createTocButton(item, true)));
        }

        if (!desktopMount) return;
        desktopMount.hidden = !hasHeadings;
        desktopMount.replaceChildren();
        if (!hasHeadings) return;

        const nav = document.createElement('nav');
        nav.className = 'toc-container';
        nav.setAttribute('aria-label', root.dataset.tocTitle ?? 'Contents');

        const header = document.createElement('div');
        header.className = 'toc-header';
        header.innerHTML =
            '<svg class="toc-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h12"></path></svg>';
        const title = document.createElement('span');
        title.textContent = root.dataset.tocTitle ?? 'Contents';
        const count = document.createElement('span');
        count.className = 'toc-count';
        count.textContent = String(tocItems.length);
        header.append(title, count);

        const list = document.createElement('ul');
        list.className = 'toc-list';
        list.append(...tocItems.map((item) => createTocButton(item)));
        nav.append(header, list);
        desktopMount.append(nav);
    };

    const markTocItem = (id: string, active: boolean) => {
        buttons.get(id)?.forEach((button) => {
            button.classList.toggle('is-active', active);
            button.parentElement?.classList.toggle('toc-active', active);
            if (active) button.setAttribute('aria-current', 'location');
            else button.removeAttribute('aria-current');
        });
    };

    const syncActiveToc = () => {
        if (paintedActiveId === activeId) return;
        markTocItem(paintedActiveId, false);
        markTocItem(activeId, true);
        paintedActiveId = activeId;
    };

    const updateHash = (id: string) => {
        if (
            window.location.pathname !== articlePath ||
            !id ||
            id === lastHashId ||
            window.scrollY < contentStart - 80
        )
            return;

        const url = new URL(window.location.href);
        url.hash = id;
        window.history.replaceState(window.history.state, '', url);
        lastHashId = id;
    };

    const updateReadingState = () => {
        const progress = Math.min(
            1,
            Math.max(0, (window.scrollY - contentStart) / (contentEnd - contentStart))
        );
        if (progressBar) progressBar.style.transform = `scaleX(${progress})`;

        const scrollPosition = window.scrollY + 140;
        let low = 0;
        let high = headingOffsets.length - 1;
        let activeIndex = -1;
        while (low <= high) {
            const middle = (low + high) >>> 1;
            if ((headingOffsets[middle] ?? Number.POSITIVE_INFINITY) <= scrollPosition) {
                activeIndex = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }
        const nextActiveId = headings[Math.max(activeIndex, 0)]?.id ?? '';

        if (nextActiveId !== activeId) {
            activeId = nextActiveId;
            syncActiveToc();
        }
        updateHash(nextActiveId);
    };

    // Scrolling only reads cached offsets. Layout work and heading changes
    // share a frame, without replacing buttons when a code block resizes.
    const scheduleUpdate = () => {
        if (disposed || frame !== null) return;
        frame = window.requestAnimationFrame(() => {
            frame = null;
            if (disposed) return;
            if (headingsDirty) refreshHeadings();
            if (metricsDirty) refreshMetrics();
            headingsDirty = metricsDirty = false;
            updateReadingState();
        });
    };

    const scheduleMeasure = () => {
        metricsDirty = true;
        scheduleUpdate();
    };

    const refreshMetrics = () => {
        const contentRect = content.getBoundingClientRect();
        contentStart = contentRect.top + window.scrollY;
        contentEnd = Math.max(
            contentStart + content.scrollHeight - window.innerHeight,
            contentStart + 1
        );
        headingOffsets = headings.map(
            (heading) => heading.getBoundingClientRect().top + window.scrollY
        );
    };

    const refreshHeadings = () => {
        const nextHeadings = Array.from(content.querySelectorAll<HTMLElement>(HEADING_SELECTOR));
        const nextItems = nextHeadings
            .map((heading, index) => {
                if (!heading.id) heading.id = `heading-${index}`;
                return {
                    id: heading.id,
                    text: heading.textContent?.trim() ?? '',
                    level: Number.parseInt(heading.tagName.slice(1), 10),
                };
            })
            .filter((item) => item.text);

        const itemsChanged =
            nextItems.length !== tocItems.length ||
            nextItems.some((item, index) => {
                const previous = tocItems[index];
                return (
                    !previous ||
                    item.id !== previous.id ||
                    item.text !== previous.text ||
                    item.level !== previous.level
                );
            });
        if (itemsChanged || !hasRenderedToc) {
            hasRenderedToc = true;
            tocItems = nextItems;
            renderToc();
            syncActiveToc();
        }
        if (
            headings.length === nextHeadings.length &&
            nextHeadings.every((heading, index) => headings[index] === heading)
        )
            return;
        headings = nextHeadings;
        headingObserver?.disconnect();
        headingObserver = null;
        if ('IntersectionObserver' in window && headings.length > 0) {
            headingObserver = new IntersectionObserver(scheduleUpdate, {
                rootMargin: '-96px 0px -70% 0px',
                threshold: [0, 0.5, 1],
            });
            headings.forEach((heading) => headingObserver?.observe(heading));
        }
    };

    const closeMobileToc = () => {
        if (mobileLayer) mobileLayer.hidden = true;
    };

    const handleRootClick = async (event: Event) => {
        const target = event.target as Element | null;
        if (target?.closest('[data-reader-open]')) {
            if (mobileLayer) mobileLayer.hidden = false;
            return;
        }
        if (target?.closest('[data-reader-close]')) {
            closeMobileToc();
            return;
        }
        if (target?.closest('[data-reader-top]')) {
            window.scrollTo({
                top: 0,
                behavior: reducedMotion.matches ? 'auto' : 'smooth',
            });
            return;
        }
        if (!target?.closest('[data-reader-copy]') || !copyButton) return;

        const defaultLabel = copyButton.dataset.defaultLabel ?? 'Copy link';
        const copiedLabel = copyButton.dataset.copiedLabel ?? 'Copied link';
        try {
            await navigator.clipboard.writeText(window.location.href);
            if (disposed) return;
            copyButton.setAttribute('aria-label', copiedLabel);
            copyButton.title = copiedLabel;
            if (copyStatus) copyStatus.textContent = copiedLabel;
            addTimer(() => {
                copyButton.setAttribute('aria-label', defaultLabel);
                copyButton.title = defaultLabel;
                if (copyStatus) copyStatus.textContent = '';
            }, 1600);
        } catch {
            if (disposed) return;
            if (copyStatus) copyStatus.textContent = '';
        }
    };

    const handleTocClick = (event: Event) => {
        const button = (event.target as Element | null)?.closest<HTMLButtonElement>(
            '[data-toc-target]'
        );
        const id = button?.dataset.tocTarget;
        const heading = id ? document.getElementById(id) : null;
        if (!id || !heading) return;

        heading.scrollIntoView({
            block: 'start',
            behavior: reducedMotion.matches ? 'auto' : 'smooth',
        });
        activeId = id;
        syncActiveToc();
        updateHash(id);
        closeMobileToc();
    };

    const handleCodeClick = async (event: Event) => {
        const target = event.target as Element | null;
        const shell = target?.closest<HTMLElement>('.code-block-shell');
        if (!shell) return;

        const wrapButton = target?.closest<HTMLButtonElement>('[data-code-wrap]');
        if (wrapButton) {
            shell.classList.toggle('is-wrapped');
            const label = shell.classList.contains('is-wrapped')
                ? (root.dataset.labelCodeScroll ?? 'Scroll')
                : (root.dataset.labelCodeWrap ?? 'Wrap');
            wrapButton.textContent = label;
            wrapButton.setAttribute('aria-label', label);
            wrapButton.title = label;
            return;
        }

        const lineButton = target?.closest<HTMLButtonElement>('[data-code-toggle-lines]');
        if (lineButton) {
            shell.classList.toggle('is-expanded');
            const isExpanded = shell.classList.contains('is-expanded');
            const label = isExpanded
                ? (root.dataset.labelCodeCollapse ?? 'Show less')
                : (root.dataset.labelCodeExpand ?? 'Show more');
            lineButton.textContent = label;
            lineButton.setAttribute('aria-label', label);
            lineButton.setAttribute('aria-expanded', String(isExpanded));
            lineButton.title = label;
            return;
        }

        const copyCodeButton = target?.closest<HTMLButtonElement>('[data-code-copy]');
        if (!copyCodeButton) return;
        const code =
            shell.querySelector('code')?.textContent ??
            shell.querySelector('pre')?.textContent ??
            '';
        if (!code.trim()) return;

        const status = shell.querySelector<HTMLElement>('[data-code-status]');
        const resetLabel = root.dataset.labelCodeCopy ?? 'Copy';
        try {
            await navigator.clipboard.writeText(code);
            if (disposed) return;
            const label = root.dataset.labelCodeCopied ?? 'Copied';
            copyCodeButton.textContent = label;
            copyCodeButton.setAttribute('aria-label', label);
            copyCodeButton.title = label;
            if (status) status.textContent = label;
        } catch {
            if (disposed) return;
            const label = root.dataset.labelCodeFailed ?? 'Failed';
            copyCodeButton.textContent = label;
            copyCodeButton.setAttribute('aria-label', label);
            copyCodeButton.title = label;
            if (status) status.textContent = label;
        }
        addTimer(() => {
            copyCodeButton.textContent = resetLabel;
            copyCodeButton.setAttribute('aria-label', resetLabel);
            copyCodeButton.title = resetLabel;
            if (status) status.textContent = '';
        }, 1400);
    };

    const handleKeydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') closeMobileToc();
    };

    root.addEventListener('click', handleRootClick);
    document.addEventListener('click', handleTocClick);
    content.addEventListener('click', handleCodeClick);
    document.addEventListener('keydown', handleKeydown);
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('orientationchange', scheduleMeasure, { passive: true });

    if ('ResizeObserver' in window) {
        contentObserver = new ResizeObserver(scheduleMeasure);
        contentObserver.observe(content);
    }
    if ('MutationObserver' in window) {
        mutationObserver = new MutationObserver((changes) => {
            headingsDirty ||= changes.some(touchesHeadings);
            scheduleMeasure();
        });
        mutationObserver.observe(content, {
            childList: true,
            subtree: true,
            characterData: true,
            attributeFilter: ['id'],
        });
    }

    refreshHeadings();
    refreshMetrics();
    updateReadingState();
    document.fonts?.ready.then(scheduleMeasure).catch(() => undefined);

    return () => {
        disposed = true;
        root.removeEventListener('click', handleRootClick);
        document.removeEventListener('click', handleTocClick);
        content.removeEventListener('click', handleCodeClick);
        document.removeEventListener('keydown', handleKeydown);
        window.removeEventListener('scroll', scheduleUpdate);
        window.removeEventListener('resize', scheduleMeasure);
        window.removeEventListener('orientationchange', scheduleMeasure);
        headingObserver?.disconnect();
        contentObserver?.disconnect();
        mutationObserver?.disconnect();
        timers.forEach((timer) => window.clearTimeout(timer));
        timers.clear();
        if (frame !== null) window.cancelAnimationFrame(frame);
        frame = null;
    };
}

export function initArticleReading(): void {
    if (window.__solitudeArticleReading) return;
    let current: { root: HTMLElement; content: HTMLElement; dispose: () => void } | undefined;
    const cleanup = () => {
        current?.dispose();
        current = undefined;
    };
    const initialize = () => {
        const root = document.querySelector<HTMLElement>('[data-article-reading-tools]');
        const content =
            root &&
            document.querySelector<HTMLElement>(
                root.dataset.contentSelector ?? '.solitude-article-content'
            );
        if (current && current.root === root && current.content === content) return;
        cleanup();
        if (root && content) current = { root, content, dispose: mountReadingTools(root, content) };
    };
    window.__solitudeArticleReading = { initialize, cleanup };
    document.addEventListener('astro:page-load', initialize);
    document.addEventListener('astro:before-swap', cleanup);
    initialize();
}
