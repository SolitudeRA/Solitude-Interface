// @vitest-environment jsdom
import { describe, test, expect, vi } from 'vitest';
import { hasCodeBlocks, highlightCodeBlocks } from '@api/utils/codeHighlight';
import { prepareArticleHtml } from '@api/utils/articleHtml';
import { sanitizeHtml } from '@api/utils/sanitize';
import { codeToHtml } from 'shiki';

vi.mock(import('shiki'), async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, codeToHtml: vi.fn(actual.codeToHtml) };
});

describe('article code integrity', () => {
    const block = '<pre><code class="language-shell">echo $$</code></pre>';
    test('handles duplicate blocks and literal replacement tokens without touching surrounding HTML', async () => {
        const amp = '<pre><code class="language-text">escaped $&amp;</code></pre>';
        const input = '<p>before</p>' + block + '<p>middle</p>' + amp + block + '<p>after</p>';
        const result = prepareArticleHtml(await highlightCodeBlocks(sanitizeHtml(input)));
        const article = new DOMParser().parseFromString(result, 'text/html');
        expect(
            Array.from(article.querySelectorAll('pre code'), (node) => node.textContent)
        ).toEqual(['echo $$', 'escaped $&', 'echo $$']);
        expect(result.startsWith('<p>before</p>')).toBe(true);
        expect(result).toContain('<p>middle</p>');
        expect(result.endsWith('<p>after</p>')).toBe(true);
    });

    test('can inspect the same HTML repeatedly', () => {
        expect(hasCodeBlocks(block)).toBe(true);
        expect(hasCodeBlocks(block)).toBe(true);
    });

    test('a single failure preserves the correct occurrence of a repeated block', async () => {
        vi.mocked(codeToHtml).mockRejectedValueOnce(new Error('sample'));
        const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const result = await highlightCodeBlocks(block + '<hr>' + block);
            expect(result.startsWith(block + '<hr><pre data-language="shell"')).toBe(true);
        } finally {
            warning.mockRestore();
        }
    });
});

describe('highlightCodeBlocks — 语言标识解析', () => {
    test('保留 "c++" 语言标识（不被截断为 "c"）', async () => {
        const html = '<pre><code class="language-c++">int main() { return 0; }</code></pre>';
        const result = await highlightCodeBlocks(html);
        expect(result).toContain('data-language="c++"');
    });

    test('保留 "c#" 语言标识（不被截断为 "c"）', async () => {
        const html = '<pre><code class="language-c#">class A {}</code></pre>';
        const result = await highlightCodeBlocks(html);
        expect(result).toContain('data-language="c#"');
    });

    test('保留 "f#" 语言标识（不被截断为 "f"）', async () => {
        const html = '<pre><code class="language-f#">let x = 1</code></pre>';
        const result = await highlightCodeBlocks(html);
        expect(result).toContain('data-language="f#"');
    });

    test('普通单词语言仍正常高亮（typescript）', async () => {
        const html = '<pre><code class="language-typescript">const x = 1;</code></pre>';
        const result = await highlightCodeBlocks(html);
        expect(result).toContain('data-language="typescript"');
        expect(result).toContain('data-highlighted="shiki"');
    });
});
