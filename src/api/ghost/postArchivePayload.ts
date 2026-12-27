import { getImage } from 'astro:assets';
import { listLocalizedPosts } from '@api/ghost/posts';
import { getTagRegistry } from '@api/ghost/tagRegistry';
import { createRemoteImageWidthPlan } from '@lib/responsiveImageWidths';
import { getRemoteImageDimensions } from '@lib/remoteImageDimensions';
import { extractFacets } from '@lib/postBrowse';
import type {
    ArchiveSeriesMetadataMap,
    PostArchiveItem,
    PostArchivePayload,
} from '@lib/postArchive';
import type { Locale } from '@lib/i18n';
import { getTagDescription, getTagLabel } from '@lib/tagRegistry';

const ARCHIVE_IMAGE_WIDTHS = [320, 480, 640, 960] as const;

const MAX_ARCHIVE_IMAGE_WIDTH = Math.max(...ARCHIVE_IMAGE_WIDTHS);

async function getArchiveImage(src: string | null) {
    if (!src) return null;
    const dimensions = await getRemoteImageDimensions(src);
    if (!dimensions) return null;
    // Avoid a separate full-resolution fallback. Keep the original size for smaller sources.
    const width = Math.min(dimensions.width, MAX_ARCHIVE_IMAGE_WIDTH);
    return getImage({
        src,
        width,
        height: Math.max(1, Math.round((width * dimensions.height) / dimensions.width)),
        widths: createRemoteImageWidthPlan(ARCHIVE_IMAGE_WIDTHS, width).high,
        format: 'webp',
        quality: 74,
    });
}

export async function buildPostArchivePayload(locale: Locale): Promise<PostArchivePayload> {
    const posts = (await listLocalizedPosts(locale)).map((item) => item.post);
    const tagRegistry = await getTagRegistry();
    const seriesMetadata: ArchiveSeriesMetadataMap = {};

    posts.forEach((post) => {
        const slug = post.post_series_slug?.trim();
        if (!slug || seriesMetadata[slug]) return;
        const registryEntry = tagRegistry[slug];
        const seriesTag = post.tags?.find((tag) => tag.slug === slug);
        const description =
            getTagDescription(slug, locale, tagRegistry) || seriesTag?.description?.trim() || '';

        seriesMetadata[slug] = {
            label: getTagLabel(slug, locale, seriesTag?.name, tagRegistry),
            ...(description ? { description } : {}),
            ...(registryEntry?.order !== undefined ? { order: registryEntry.order } : {}),
            ...(registryEntry?.color ? { color: registryEntry.color } : {}),
        };
    });

    const archivePosts: PostArchiveItem[] = await Promise.all(
        posts.map(async (post) => {
            const featureImageUrl = post.feature_image?.toString() ?? null;
            const featureImage = await getArchiveImage(featureImageUrl);
            return {
                id: post.id,
                title: post.title,
                excerpt: post.excerpt,
                url: post.url.pathname,
                feature_image: featureImage?.src ?? featureImageUrl,
                ...(featureImage?.srcSet.attribute
                    ? {
                          feature_image_srcset: featureImage.srcSet.attribute,
                          feature_image_sizes:
                              '(max-width: 639px) calc(100vw - 2rem), (max-width: 1279px) 48vw, 35vw',
                      }
                    : {}),
                published_at: post.published_at,
                post_type: post.post_type,
                post_category: post.post_category,
                post_series: post.post_series,
                ...(post.post_series_slug ? { post_series_slug: post.post_series_slug } : {}),
                ...(post.post_series_label ? { post_series_label: post.post_series_label } : {}),
                ...(post.post_series_number ? { post_series_number: post.post_series_number } : {}),
                ...(post.post_type_label ? { post_type_label: post.post_type_label } : {}),
                ...(post.post_category_label
                    ? { post_category_label: post.post_category_label }
                    : {}),
            };
        })
    );

    return {
        version: 1,
        posts: archivePosts,
        facets: extractFacets(archivePosts),
        seriesMetadata,
    };
}
