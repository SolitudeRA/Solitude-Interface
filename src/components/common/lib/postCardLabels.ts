import type { FeaturedPost } from '@api/ghost/types';

type CardMetadata = Pick<
    FeaturedPost,
    'post_type' | 'post_type_label' | 'post_category' | 'post_category_label' | 'published_at'
>;

export function isVisibleTag(value: string | null | undefined): value is string {
    return Boolean(value?.trim() && value.trim().toLowerCase() !== 'default');
}

function tagLabel(label: string | undefined, slug: string): string {
    if (isVisibleTag(label)) return label.trim();
    if (!isVisibleTag(slug)) return '';
    return slug
        .trim()
        .replace(/[-_]+/g, ' ')
        .replace(/\b[a-z]/g, (char) => char.toUpperCase());
}

export function getPostCardLabels(post: CardMetadata) {
    return {
        typeLabel: tagLabel(post.post_type_label, post.post_type),
        categoryLabel: tagLabel(post.post_category_label, post.post_category),
        publishedDate: post.published_at?.split('T')[0] ?? '',
    };
}
