import { describe, expect, it } from 'vitest';
import { buildSeriesIndex } from '@api/ghost/seriesIndex';
import { groupArchivePostsBySeries, type PostArchiveItem } from '@lib/postArchive';
import { indexPostVariants, filterPostsByLocale } from '@lib/i18n';

function entry(id: string, overrides: Partial<PostArchiveItem> = {}) {
    return {
        id,
        slug: id,
        url: '/' + id,
        title: id,
        excerpt: '',
        feature_image: null,
        post_type: 'article',
        post_category: 'tech',
        post_series: 'Guide',
        post_series_slug: 'series-guide',
        published_at: '2026-02-01',
        ...overrides,
    };
}

describe('series directory and article navigation', () => {
    it('uses chapter order and stable slugs, with separate language neighbours', () => {
        const posts = [
            entry('zh-part-2', { post_series_number: '#2', published_at: '2026-01-01' }),
            entry('zh-other', { post_series_slug: 'series-another' }),
            entry('en-part-2', { post_series_number: '#2' }),
            entry('zh-part-1', { post_series_number: '#1' }),
        ];
        const index = buildSeriesIndex(indexPostVariants(posts).groups);
        expect(index.get('zh-part-1')).toMatchObject({
            index: 0,
            total: 2,
            previous: null,
            next: { id: 'zh-part-2' },
        });
        expect(index.get('zh-part-2')?.previous?.id).toBe('zh-part-1');
        expect(index.has('en-part-2')).toBe(false);
        expect(index.has('zh-other')).toBe(false);

        const zh = filterPostsByLocale(posts, 'zh').map((item) => item.post);
        const directory = groupArchivePostsBySeries(zh, 'Standalone').find(
            (item) => item.key === 'series-guide'
        );
        expect(directory?.posts.map((post) => post.id)).toEqual(['zh-part-1', 'zh-part-2']);
    });

    it('infers a shared title only when there is no visible series tag', () => {
        const posts = ['Guide ＃10', 'Guide #2', 'FAQ #3'].map((title, i) =>
            entry('ja-note-' + i, { title, post_series: 'default', post_series_slug: '' })
        );
        const index = buildSeriesIndex(indexPostVariants(posts).groups);
        expect(index.get('ja-note-1')?.next?.title).toBe('Guide ＃10');
        const groups = groupArchivePostsBySeries(posts, 'Standalone');
        expect(groups[0]?.posts.map((p) => p.id)).toEqual(['ja-note-1', 'ja-note-0']);
        expect(groups[1]?.isStandalone).toBe(true);
    });

    it('breaks chapter ties by date, then ID, and keeps unnumbered chapters chronological', () => {
        const posts = [
            entry('zh-b', { post_series_number: '#1' }),
            entry('zh-a', { post_series_number: '#1' }),
            entry('zh-c', { post_series_number: '#1', published_at: '2026-01-01' }),
            entry('zh-last'),
            entry('zh-early', { published_at: '2025-01-01' }),
        ];
        expect(groupArchivePostsBySeries(posts, 'Other')[0]?.posts.map((post) => post.id)).toEqual([
            'zh-c',
            'zh-a',
            'zh-b',
            'zh-early',
            'zh-last',
        ]);
    });
});
