import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { previewFixture } from './fixtures/preview.mjs';

const routes = {
    home: '/zh/',
    gallery: '/zh/post-view/',
    list: '/zh/post-view/?view=list',
    article: '/zh/p/fixture-1/',
};
const settings = {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    cpuRate: 4,
    network: { offline: false, latency: 80, downloadThroughput: 500000, uploadThroughput: 200000 },
    afterDomContentLoadedMs: 5200,
    runs: 3,
};

// Runs in the new document, before application code. LCP can be the loading label on a list.
function observe(isList) {
    performance.setResourceTimingBufferSize(2000);
    const timings = (window.fixtureTimings = { lcp: null, cls: 0 });
    new PerformanceObserver((entries) => {
        timings.lcp = Math.round(entries.getEntries().at(-1).startTime);
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    let sessionStart = 0,
        last = 0,
        score = 0;
    new PerformanceObserver((entries) => {
        for (const shift of entries.getEntries()) {
            if (shift.hadRecentInput) continue;
            if (
                shift.startTime - last >= 1000 ||
                shift.startTime - sessionStart >= 5000 ||
                !score
            ) {
                score = 0;
                sessionStart = shift.startTime;
            }
            score += shift.value;
            last = shift.startTime;
            timings.cls = Math.max(timings.cls, score);
        }
    }).observe({ type: 'layout-shift', buffered: true });
    if (!isList) return;
    const observer = new MutationObserver(() => {
        if (!document.querySelector('[data-archive-post-id]')) return;
        timings.firstRow = Math.round(performance.now());
        observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
    window.addEventListener(
        'post-archive-rendered',
        () => {
            timings.rendered = Math.round(performance.now());
        },
        { once: true }
    );
}

async function measure(browser, origin, name) {
    const context = await browser.newContext({
        viewport: settings.viewport,
        deviceScaleFactor: settings.deviceScaleFactor,
        hasTouch: true,
        isMobile: true,
        locale: 'zh-CN',
    });
    try {
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setBlockedURLs', { urls: ['https://*'] });
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: settings.cpuRate });
        await cdp.send('Network.emulateNetworkConditions', settings.network);
        await page.addInitScript(observe, name === 'list');
        const response = await page.goto(origin + routes[name], { waitUntil: 'domcontentloaded' });
        if (!response?.ok()) throw new Error('Cannot read ' + routes[name]);
        await page.waitForTimeout(settings.afterDomContentLoadedMs);
        return await page.evaluate(() => {
            const requests = ['navigation', 'resource']
                .flatMap((type) => performance.getEntriesByType(type))
                .map(({ name, encodedBodySize, startTime, responseEnd }) => ({
                    path: name.replace(location.origin, ''),
                    bytes: encodedBodySize,
                    start: Math.round(startTime),
                    end: Math.round(responseEnd),
                }));
            const sum = (entries) => entries.reduce((total, entry) => total + entry.bytes, 0);
            const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
            return {
                metrics: {
                    fcp: fcp == null ? null : Math.round(fcp),
                    ...window.fixtureTimings,
                    requests: requests.length,
                    bytes: sum(requests),
                    fontBytes: sum(requests.filter((entry) => entry.path.endsWith('.woff2'))),
                },
                requests,
            };
        });
    } finally {
        await context.close();
    }
}

function summarize(samples, name) {
    const runs = samples.filter((sample) => sample.name === name);
    const medians = {};
    for (const key of Object.keys(runs[0].metrics)) {
        const values = runs.map((run) => run.metrics[key]);
        medians[key] = values.every(Number.isFinite)
            ? values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
            : null;
    }
    return medians;
}

const site = await previewFixture();
let browser;
try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    const report = { chromium: browser.version(), settings, routes, samples: [] };
    for (let run = 1; run <= settings.runs; run++) {
        for (const name of Object.keys(routes)) {
            const sample = await measure(browser, site.origin, name);
            report.samples.push({ run, name, ...sample });
            console.log(run, name, JSON.stringify(sample.metrics));
            await writeFile('build/fixture-profile.json', JSON.stringify(report, null, 2) + '\n');
            if (name === 'list' && !(sample.metrics.firstRow && sample.metrics.rendered)) {
                throw new Error('Missing archive timing, inspect build/fixture-profile.json');
            }
        }
    }
    report.medians = Object.fromEntries(
        Object.keys(routes).map((name) => [name, summarize(report.samples, name)])
    );
    console.table(report.medians);
    await writeFile('build/fixture-profile.json', JSON.stringify(report, null, 2) + '\n');
} finally {
    await browser?.close();
    await site.close();
}
