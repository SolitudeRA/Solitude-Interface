import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_GROUPS, FIXTURE_LOCALES, LEGACY_POST_ID } from './ghost.mjs';

const site = 'https://example.com';

function checkFeed(xml, paths) {
    const urls = Array.from(
        xml.matchAll(/<item>[\s\S]*?<link>([^<]+)<\/link>/g),
        (match) => match[1]
    );
    assert.deepEqual(
        urls.sort(),
        paths.map((path) => site + path).sort(),
        'RSS must link to each canonical post exactly once'
    );
}

function checkNeighbors(html, paths, index) {
    const links = Array.from(
        html.matchAll(/<a [^>]*href="([^"]+)"[^>]*rel="(prev|next)"/g),
        (match) => [match[2], match[1]]
    );
    const expected = [];
    if (index > 0) expected.push(['prev', paths[index - 1]]);
    if (index < paths.length - 1) expected.push(['next', paths[index + 1]]);
    assert.deepEqual(links, expected, 'Incorrect series order on ' + paths[index]);
}

function checkFonts(outDir, html, locale) {
    const links = html.match(/<link\b[^>]*>/gi) ?? [];
    const sheets = links.filter((tag) => tag.includes('data-solitude-font='));
    const preloads = links.filter((tag) => tag.includes('as="font"'));
    assert.equal(sheets.length, locale ? 1 : 0, 'Unexpected Noto stylesheet count');
    const warmLatin = locale === 'zh' || locale === 'ja';
    assert.equal(preloads.length, warmLatin ? 1 : 0, 'Unexpected font preload count');
    if (!locale) return;
    assert.ok(sheets[0].includes('data-solitude-font="' + locale + '"'));
    if (!warmLatin) return;
    const href = (link) => link.match(/\bhref="([^"]+)"/)[1];
    const font = href(preloads[0]);
    assert.match(preloads[0], /crossorigin="anonymous"/);
    assert.match(font, /-latin-wght-normal\.[^/]+\.woff2$/);
    assert.ok(existsSync(join(outDir, font)), font);
    const css = readFileSync(join(outDir, href(sheets[0])), 'utf8');
    assert.ok(css.includes(font), 'The preloaded font must be used by its stylesheet');
}

export function checkBuiltFixture(outDir) {
    const read = (path) => readFileSync(join(outDir, path), 'utf8');
    const legacyPath = '/posts/' + LEGACY_POST_ID;
    assert.match(read(legacyPath + '/index.html'), /data-page-stage="article"/);
    const allPaths = [legacyPath];

    for (const locale of FIXTURE_LOCALES) {
        for (const path of ['', '/post-view', '/about', '/contact']) {
            checkFonts(outDir, read(locale + path + '/index.html'), null);
        }
        checkFonts(outDir, read(locale + '/privacy-policy/index.html'), locale);
        const paths = FIXTURE_GROUPS.map((key) => '/' + locale + '/p/' + key);
        const nativePaths = paths.filter((path) => path !== '/ja/p/fixture-10');
        allPaths.push(...nativePaths);
        const pages = readdirSync(join(outDir, locale, 'p'), { withFileTypes: true }).filter(
            (entry) => entry.isDirectory()
        );
        assert.equal(pages.length, paths.length);
        for (const [index, path] of paths.entries()) {
            const page = read(path + '/index.html');
            const fallback = path === '/ja/p/fixture-10';
            const canonical = fallback ? '/zh/p/fixture-10' : path;
            assert.ok(page.includes('<link rel="canonical" href="' + site + canonical + '"'), path);
            const fontLocale = fallback ? 'zh' : locale;
            checkFonts(outDir, page, fontLocale);
            if (fallback) {
                assert.ok(page.includes('<html lang="zh-CN"'));
                assert.ok(page.includes('この記事の日本語版はまだありません'));
                checkNeighbors(
                    page,
                    FIXTURE_GROUPS.map((key) => '/zh/p/' + key),
                    index
                );
                continue;
            }
            assert.ok(!page.includes('Outdated duplicate'));
            checkNeighbors(page, nativePaths, nativePaths.indexOf(path));
            const alias = read('/posts/fixture-' + locale + '-' + (index + 1) + '/index.html');
            assert.ok(
                alias.includes('content="0;url=' + path + '"'),
                'Missing legacy redirect to ' + path
            );
        }
        checkFeed(read(locale + '/rss.xml'), nativePaths);
        const archive = JSON.parse(read(locale + '/post-archive.json'));
        const expected = paths.map((path) =>
            path === '/ja/p/fixture-10' ? '/zh/p/fixture-10' : path
        );
        assert.deepEqual(
            archive.posts.map((post) => post.url),
            [...expected, legacyPath]
        );
        for (const post of archive.posts) {
            assert.ok(!('search_key' in post), 'Do not duplicate searchable text in the archive');
            const candidates = post.feature_image_srcset
                .split(', ')
                .map((entry) => entry.split(' '));
            assert.deepEqual(
                candidates.map(([, width]) => width),
                ['320w', '480w', '640w', '960w']
            );
            assert.equal(post.feature_image, candidates.at(-1)[0]);
            for (const [source] of candidates) assert.ok(existsSync(join(outDir, source)), source);
        }
    }
    assert.ok(
        read('posts/fixture-duplicate/index.html').includes('content="0;url=/en/p/fixture-10"')
    );
    checkFeed(read('rss.xml'), allPaths);
    console.log(
        'Verified fixture articles, legacy redirects, series order, feeds and archive images in all locales.'
    );
}
