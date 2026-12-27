import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { chromium } from 'playwright-core';
import { previewFixture } from './fixtures/preview.mjs';

let site;
let browser;
before(async () => {
    site = await previewFixture();
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => {
    await browser?.close();
    await site?.close();
});

async function open(t, { mobile = false, reduced = false, retry = false } = {}) {
    const context = await browser.newContext({
        baseURL: site.origin,
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        deviceScaleFactor: mobile ? 2 : 1,
        isMobile: mobile,
        hasTouch: mobile,
        reducedMotion: reduced ? 'reduce' : 'no-preference',
        locale: 'zh-CN',
    });
    // The profile links to Steam art. Keep CI offline and reject any unexpected external dependency.
    const errors = [];
    await context.route(
        (url) => url.protocol.startsWith('http') && url.origin !== site.origin,
        (route) => {
            const request = route.request();
            const url = new URL(request.url());
            if (request.resourceType() === 'image' && url.hostname.endsWith('.steamstatic.com')) {
                return route.fulfill({
                    contentType: 'image/svg+xml',
                    body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"/>',
                });
            }
            errors.push('External resource: ' + url.origin);
            return route.abort();
        }
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const requests = [];
    page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.origin === site.origin) requests.push(url.pathname);
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
        if (response.status() < 400) return;
        if (retry && response.status() === 503 && response.url().endsWith('/post-archive.json'))
            return;
        errors.push(response.status() + ' ' + response.url());
    });
    page.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        // Existing meta-only directives are diagnosed by Chromium before app code runs.
        if (
            text.startsWith('X-Frame-Options may only be set via an HTTP header') ||
            text.startsWith("The Content Security Policy directive 'frame-ancestors' is ignored")
        )
            return;
        if (retry && text.includes('503') && text.includes('Failed to load resource')) return;
        errors.push(text);
    });
    t.after(async () => {
        await context.close();
        assert.deepEqual(errors, []);
    });
    return { page, requests };
}

async function expectMode(page, mode) {
    await page.waitForFunction((view) => {
        const selected = document.querySelector('[data-view-toggle][aria-selected="true"]');
        return (
            document.documentElement.dataset.postViewMode === view &&
            !document.documentElement.dataset.postViewTransitioning &&
            selected?.dataset.viewToggle === view &&
            selected.tabIndex === 0 &&
            document.querySelector('[data-view-section]:not([hidden])')?.dataset.viewSection ===
                view
        );
    }, mode);
}

async function expectLayout(page, layout) {
    await page.locator('[data-archive-layout="' + layout + '"]').waitFor();
    await page
        .locator('[data-archive-layout-button="' + layout + '"][aria-selected=true]')
        .waitFor();
}

test('gallery stays static until requested, then keyboard return restores the list, focus and scroll', async (t) => {
    const { page, requests } = await open(t);
    await page.setViewportSize({ width: 1280, height: 650 });
    await page.goto('/zh/post-view/?campaign=smoke');
    await expectMode(page, 'gallery');
    assert.match(await page.title(), /文章/);
    await page.waitForFunction(() => {
        const images = Array.from(
            document.querySelectorAll('[data-view-section=gallery] [data-progressive-low]')
        );
        return images.length > 0 && images.every((image) => image.naturalWidth > 0);
    });
    assert.ok(
        !requests.some((path) => path.includes('PostArchiveView.') || path.includes('/client.'))
    );
    const scroll = page.locator('[data-post-view-scroll]');
    await scroll.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
    await page.locator('[data-view-switch="list"]').waitFor();
    await page.waitForFunction(
        () => document.querySelector('[data-post-view-scroll]').scrollLeft > 0
    );
    await page.locator('[data-view-toggle=gallery]').press('ArrowRight');
    await expectMode(page, 'list');
    await expectLayout(page, 'ledger');
    const row = page.locator('[data-archive-post-id="fixture-zh-11"]');
    await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await row.focus();
    const scrollTop = () =>
        page.locator('[data-archive-scroll-root]').evaluate((el) => el.scrollTop);
    const top = await scrollTop();
    assert.ok(top > 0);
    await page.keyboard.press('Enter');
    await page.locator('[data-page-stage=article]').waitFor();
    await page.waitForFunction(() => !document.documentElement.dataset.siteTransition);
    assert.match(page.url(), /\/zh\/p\/fixture-11\/?(?:#.*)?$/);
    await page.goBack();
    await expectLayout(page, 'ledger');
    await expectMode(page, 'list');
    await page.waitForFunction(
        () => document.activeElement?.dataset.archivePostId === 'fixture-zh-11'
    );
    assert.equal(new URL(page.url()).searchParams.get('campaign'), 'smoke');
    assert.ok(Math.abs((await scrollTop()) - top) < 2);
    await page.goForward();
    await page.locator('[data-page-stage=article]').waitFor();
});

test('direct list only fetches active resources and reuses its DOM through history', async (t) => {
    const { page, requests } = await open(t, { mobile: true });
    await page.addInitScript(() => {
        window.galleryFlashed = false;
        const check = () => {
            if (document.querySelector('[data-view-section=gallery]')?.getClientRects().length)
                window.galleryFlashed = true;
            if (!document.querySelector('[data-archive-post-id]')) requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
    });
    await page.goto('/zh/post-view?view=list');
    await expectMode(page, 'list');
    await expectLayout(page, 'ledger');
    assert.equal(await page.evaluate(() => window.galleryFlashed), false);
    assert.equal(await page.locator('[data-archive-post-id]').count(), 13);
    assert.equal(requests.filter((path) => path.endsWith('/post-archive.json')).length, 1);
    assert.deepEqual(
        requests.filter((path) => path.includes('/card-')),
        []
    );
    assert.deepEqual(
        requests.filter((path) => path.startsWith('/zh/post-view')),
        ['/zh/post-view']
    );
    await page.locator('[data-archive-layout-button=years]').click();
    await expectLayout(page, 'years');
    const root = await page.locator('[data-post-list-root]').elementHandle();
    await page.goBack();
    await expectLayout(page, 'ledger');
    await page.goForward();
    await expectLayout(page, 'years');
    assert.ok(await root.evaluate((node) => node.isConnected));
    assert.equal(requests.filter((path) => path.startsWith('/zh/post-view')).length, 1);
    await page.locator('[data-archive-layout-button=series]').click();
    await expectLayout(page, 'series');
    await page.locator('[data-archive-series-entry]').first().click();
    await page
        .locator('[data-archive-series-directory] [data-archive-group-pagination] button')
        .last()
        .click();
    await page.waitForURL((url) => url.searchParams.get('archiveGroupPage') === '2');
    await page.locator('[data-archive-category-switcher] select').selectOption('life');
    assert.equal(new URL(page.url()).searchParams.has('archiveGroupPage'), false);
    await page.locator('[data-archive-search-button]').click();
    const input = page.locator('[data-archive-search-panel] input');
    await input.fill('fixture 10:');
    await page.waitForFunction(
        () => document.querySelectorAll('[data-archive-post-id]').length === 1
    );
    assert.equal(
        await page.locator('[data-archive-post-id]').getAttribute('data-archive-post-id'),
        'fixture-zh-10'
    );
    await input.press('Escape');
    assert.ok(
        await page
            .locator('[data-archive-search-button]')
            .evaluate((el) => el === document.activeElement)
    );
    await page.locator('[data-view-toggle=gallery]').click();
    await expectMode(page, 'gallery');
    await page.waitForFunction(
        () =>
            document.querySelector('[data-view-section=gallery] [data-progressive-low]')
                ?.naturalWidth > 0
    );
});

test('a shared series page survives view traversal and the article return link', async (t) => {
    const { page, requests } = await open(t, { reduced: true });
    const url =
        '/zh/post-view/?view=list&archive=series&archiveGroup=series-fixture&archiveGroupPage=2&source=shared#archive';
    await page.goto(url);
    await expectMode(page, 'list');
    await expectLayout(page, 'series');
    const row = page.locator('[data-archive-post-id="fixture-zh-10"]');
    await row.waitFor();
    const node = await row.elementHandle();
    await page.locator('[data-view-toggle=list]').press('ArrowLeft');
    await expectMode(page, 'gallery');
    assert.equal(new URL(page.url()).hash, '#archive');
    await page.goBack();
    await expectMode(page, 'list');
    await expectLayout(page, 'series');
    assert.ok(await node.evaluate((el) => el.isConnected));
    assert.equal(requests.filter((path) => path.startsWith('/zh/post-view')).length, 1);
    await row.press('Enter');
    await page.locator('[data-page-stage=article]').waitFor();
    await page.waitForFunction(() => !document.documentElement.dataset.siteTransition);
    await page.locator('.article-back-link').click();
    await expectMode(page, 'list');
    await expectLayout(page, 'series');
    await row.waitFor();
    const destination = new URL(page.url());
    assert.equal(destination.searchParams.get('source'), 'shared');
    assert.equal(destination.searchParams.get('archiveGroup'), 'series-fixture');
    assert.equal(destination.searchParams.get('archiveGroupPage'), '2');
    assert.equal(destination.hash, '#archive');
    assert.equal(await row.getAttribute('data-archive-group-page'), '2');
});

test('the large archive keeps outer and per-column paging independent', async (t) => {
    const { page } = await open(t, { reduced: true });
    await page.goto('/design-demos/archive-scale/?view=list&archive=years&archivePage=2');
    await expectLayout(page, 'years');
    const pageNumber = () =>
        page.locator('[data-post-list-root]').getAttribute('data-archive-page');
    assert.equal(await pageNumber(), '2');
    const groups = page.locator('[data-archive-group-list]');
    assert.equal(await groups.count(), 3);
    const next = page.locator('[data-archive-group-pagination] button:last-child');
    const current = (index) =>
        groups
            .nth(index)
            .locator('[data-archive-post-id]')
            .first()
            .getAttribute('data-archive-group-page');
    await next.nth(0).click();
    await next.nth(1).click();
    assert.deepEqual(await Promise.all([current(0), current(1)]), ['2', '2']);
    await page.locator('[data-archive-pagination] button').last().click();
    await page.waitForURL((url) => url.searchParams.get('archivePage') === '3');
    await page.locator('[data-archive-page="3"]').waitFor();
    assert.equal(await groups.count(), 2);
    await page.locator('[data-archive-layout-button=ledger]').click();
    await expectLayout(page, 'ledger');
    assert.equal(await pageNumber(), '1');
    assert.equal(await page.locator('[data-archive-post-id]').count(), 20);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('archive retry fetches fresh data after a failed preload', async (t) => {
    const { page } = await open(t, { retry: true, reduced: true });
    let fail = true;
    await page.route('**/en/post-archive.json', (route) =>
        fail ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue()
    );
    await page.goto('/en/post-view/?view=list&archive=years');
    const retry = page.locator('[data-post-archive-status=error] button');
    await retry.waitFor();
    fail = false;
    await retry.click();
    await expectLayout(page, 'years');
    await page.locator('[data-archive-post-id]').first().waitFor();
});

test('reader preserves heading buttons across reflow and code actions', async (t) => {
    const { page } = await open(t, { reduced: true });
    await page
        .context()
        .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.origin });
    await page.goto('/zh/p/fixture-1/');
    const first = page.locator('[data-article-toc] [data-toc-target]').first();
    await first.waitFor();
    const original = await first.elementHandle();
    await first.focus();
    await page.setViewportSize({ width: 1410, height: 900 });
    await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.ok(await original.evaluate((el) => el === document.activeElement));
    assert.equal(await page.locator('[data-toc-target]').count(), 56);
    const code = page.locator('.code-block-shell').first();
    await code.locator('[data-code-wrap]').click();
    assert.ok(await code.evaluate((el) => el.classList.contains('is-wrapped')));
    await code.locator('[data-code-copy]').click();
    await page.waitForFunction(async () =>
        (await navigator.clipboard.readText()).includes('export function sample')
    );
    assert.ok(await original.evaluate((el) => el.isConnected));
    await page.locator('[data-article-toc] [data-toc-target]').nth(2).click();
    await page.waitForURL((url) => url.hash === '#heading-2');
    await page.locator('.post-series-nav [rel=next]').click();
    await page.waitForURL((url) => url.pathname.endsWith('/p/fixture-2'));
    await page.locator('[data-article-toc] [data-toc-target]').first().waitFor();
    assert.ok(!(await original.evaluate((el) => el.isConnected)));
});

test('legacy links resolve to the winning variant and the mobile reader follows the displayed language', async (t) => {
    const { page } = await open(t, { mobile: true, reduced: true });
    await page.goto('/posts/fixture-duplicate/');
    await page.waitForURL((url) => url.pathname === '/en/p/fixture-10');
    await page.locator('[data-page-stage=article]').waitFor();
    assert.doesNotMatch(await page.title(), /Outdated duplicate/);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/ja/p/fixture-10/');
    await page.evaluate(() => document.fonts.ready);
    const inline = page.locator('.solitude-article-content p > code').first();
    assert.ok(await inline.evaluate((el) => el.getClientRects().length > 1));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    await page.getByText('この記事の日本語版はまだありません', { exact: false }).first().waitFor();
    assert.equal(
        await page.locator('.post-series-nav [rel=next]').getAttribute('href'),
        '/zh/p/fixture-11'
    );
    const openToc = page.locator('[data-reader-open]');
    const sheet = page.locator('[data-mobile-toc-layer]');
    await openToc.tap();
    await sheet.waitFor();
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden' });
    await openToc.tap();
    await sheet.locator('[data-toc-target="heading-1"]').tap();
    await sheet.waitFor({ state: 'hidden' });
    await page.waitForURL((url) => url.hash === '#heading-1');
    await page.waitForFunction(() => window.scrollY > 0);
    await page.locator('[data-reader-top]').tap();
    await page.waitForFunction(() => window.scrollY === 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
});

test('compact menus release focus and scrolling across breakpoints and page changes', async (t) => {
    const { page, requests } = await open(t, { mobile: true, reduced: true });
    await page.goto('/zh/about/');
    const avatar = page.locator('[data-dock-social] img:visible');
    await page.waitForFunction(() =>
        Array.from(document.querySelectorAll('[data-dock-social] img')).some(
            (img) => img.currentSrc && img.naturalWidth
        )
    );
    assert.match(await avatar.evaluate((img) => img.currentSrc), /avatar.*\.webp$/);
    assert.equal(requests.filter((path) => path.includes('/avatar.')).length, 1);
    const nav = page.locator('[data-dock-nav-toggle]');
    const social = page.locator('[data-dock-social-toggle]');
    await nav.focus();
    await page.keyboard.press('Tab');
    assert.equal(
        await page.evaluate(
            () => !!document.activeElement.closest('[inert],.dock-menu,.dock-overlay')
        ),
        false
    );
    await nav.click();
    await page.locator('[data-dock-rss-toggle]').click();
    assert.equal(await page.locator('[data-dock-rss-panel]').evaluate((el) => el.inert), false);
    await page.keyboard.press('Escape');
    assert.ok(await nav.evaluate((el) => el === document.activeElement));
    await social.click();
    assert.equal(await social.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    await nav.click();
    assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForFunction(() => !document.body.style.overflow);
    await page.setViewportSize({ width: 390, height: 844 });
    await nav.click();
    await page.locator('[data-dock-nav-panel] a[href="/zh/contact"]').click();
    await page.waitForURL((url) => url.pathname.endsWith('/contact'));
    assert.equal(await page.evaluate(() => document.body.style.overflow), '');
    assert.equal(await page.locator('[data-dock-nav-panel]').evaluate((el) => el.inert), true);
});

test('localized content keeps its metadata, theme, page heading and language links', async (t) => {
    const { page } = await open(t, { reduced: true });
    await page.goto('/zh/');
    const beforeTheme = await page.locator('html').getAttribute('data-theme');
    await page.locator('[data-theme-switch]:visible').first().click();
    await page.waitForFunction(
        (theme) => document.documentElement.dataset.theme !== theme,
        beforeTheme
    );
    await page.locator('[data-language-trigger]').click();
    await page.locator('a[data-language-option][href^="/ja"]').click();
    await page.waitForURL((url) => url.pathname.startsWith('/ja'));
    for (const [locale, lang] of [
        ['zh', 'zh-CN'],
        ['ja', 'ja'],
        ['en', 'en'],
    ]) {
        for (const name of ['about', 'contact', 'privacy-policy']) {
            const path = '/' + locale + '/' + name;
            await page.goto(path + '/');
            assert.equal(await page.locator('html').getAttribute('lang'), lang);
            assert.equal(
                await page.locator('link[rel=canonical]').getAttribute('href'),
                'https://example.com' + path
            );
            assert.equal(
                await page.locator('[data-page-stage=content] h1.page-hero-title').count(),
                1
            );
            assert.equal(
                await page.locator('link[data-solitude-font]').count(),
                name === 'privacy-policy' ? 1 : 0
            );
            assert.ok(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
            );
        }
    }
});
