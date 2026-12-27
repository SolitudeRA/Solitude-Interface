import { describe, expect, it } from 'vitest';
import { getPostCardLabels, isVisibleTag } from './postCardLabels';

describe('card labels', () => {
    it('uses translated labels, falls back to formatted slugs and keeps the publication day', () => {
        expect(
            getPostCardLabels({
                post_type: 'article',
                post_type_label: ' 随笔 ',
                post_category_label: 'default',
                post_category: 'dev-log_notes',
                published_at: '2026-11-12T23:55:00-08:00',
            })
        ).toEqual({
            typeLabel: '随笔',
            categoryLabel: 'Dev Log Notes',
            publishedDate: '2026-11-12',
        });
    });

    it('does not show blank or placeholder labels', () => {
        expect([undefined, null, ' ', ' DEFAULT ', '默认'].filter(isVisibleTag)).toEqual(['默认']);
    });
});
