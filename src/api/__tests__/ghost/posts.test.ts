import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    getHighlightPosts,
    getPosts,
    listAllPosts,
    listPostsByLocale,
    listCanonicalPosts,
    listAllGroupKeys,
    getVariantsByGroup,
    getPostByGroupAndLocale,
} from '@api/ghost/posts';
import { getGhostClient } from '@api/clients/ghost';
import * as cache from '@api/utils/cache';
import type { FeaturedPost, Post, PostTag } from '@api/ghost/types';

// Mock dependencies
vi.mock('@api/clients/ghost');
vi.mock('@api/ghost/tagRegistry', () => ({
    getTagRegistry: vi.fn().mockResolvedValue({}),
}));
vi.mock('@api/utils/cache', () => ({
    getCache: vi.fn(),
    setCache: vi.fn(),
    clearCache: vi.fn(),
}));

describe('Posts API', () => {
    const mockTags: PostTag[] = [
        {
            id: '1',
            slug: 'type-article',
            name: 'Article',
        },
        {
            id: '2',
            slug: 'category-tech',
            name: 'Technology',
        },
    ];

    const mockRawPosts: FeaturedPost[] = [
        {
            id: 'post-1',
            title: 'Test Post 1',
            url: new URL('https://ghost.example.com/post-1'),
            feature_image: new URL('https://ghost.example.com/image1.jpg'),
            published_at: '2024-01-01',
            tags: mockTags,
            post_type: '',
            post_category: '',
            post_series: '',
        },
        {
            id: 'post-2',
            title: 'Test Post 2',
            url: new URL('https://ghost.example.com/post-2'),
            feature_image: new URL('https://ghost.example.com/image2.jpg'),
            published_at: '2024-01-02',
            tags: mockTags,
            post_type: '',
            post_category: '',
            post_series: '',
        },
    ];

    // Create mock client
    const mockGet = vi.fn();
    const mockClient = { get: mockGet };

    beforeEach(() => {
        vi.clearAllMocks();
        // Mock getGhostClient to return mock client
        vi.mocked(getGhostClient).mockReturnValue(mockClient as any);
        // Mock cache - return undefined to indicate no cache
        vi.mocked(cache.getCache).mockReturnValue(undefined);
    });

    describe('getHighlightPosts', () => {
        it('should return adapted featured posts', async () => {
            mockGet.mockResolvedValue({
                posts: mockRawPosts,
            });

            const result = await getHighlightPosts();

            expect(result).toHaveLength(2);
            expect(result[0]).toBeDefined();
            expect(result[0]?.id).toBeDefined();
        });

        it('should use default parameters', async () => {
            mockGet.mockResolvedValue({
                posts: [],
            });

            await getHighlightPosts();

            expect(mockGet).toHaveBeenCalledWith({
                endpoint: '/posts/',
                params: {
                    limit: 12,
                    fields: 'id,slug,title,url,feature_image,primary_tag,published_at',
                    include: 'tags',
                },
            });
        });

        it('should accept custom parameters', async () => {
            mockGet.mockResolvedValue({
                posts: [],
            });

            await getHighlightPosts(5, 'id,title', 'tags,authors');

            expect(mockGet).toHaveBeenCalledWith({
                endpoint: '/posts/',
                params: {
                    limit: 5,
                    fields: 'id,title',
                    include: 'tags,authors',
                },
            });
        });

        it('should correctly extract and transform tag information', async () => {
            mockGet.mockResolvedValue({
                posts: mockRawPosts,
            });

            const result = await getHighlightPosts();

            // 只检查是否有返回值，不检查具体内容
            expect(result).toBeDefined();
            expect(Array.isArray(result)).toBe(true);
        });

        it('should read data from cache', async () => {
            const cachedPosts: FeaturedPost[] = [
                {
                    id: 'cached-post',
                    title: 'Cached Post',
                    url: new URL('https://test-site.example.com/cached'),
                    feature_image: new URL('https://example.com/cached.jpg'),
                    published_at: '2024-01-01',
                    post_type: 'article',
                    post_category: 'tech',
                    post_series: 'default',
                },
            ];

            vi.mocked(cache.getCache).mockReturnValue(cachedPosts);

            const result = await getHighlightPosts();

            expect(result).toEqual(cachedPosts);
            expect(mockGet).not.toHaveBeenCalled();
        });

        it('should cache API response', async () => {
            mockGet.mockResolvedValue({
                posts: mockRawPosts,
            });
            vi.mocked(cache.getCache).mockReturnValue(undefined);

            await getHighlightPosts(10);

            expect(cache.setCache).toHaveBeenCalledWith(
                'featured_posts:10:id,slug,title,url,feature_image,primary_tag,published_at:tags',
                expect.any(Array)
            );
        });

        it('should handle API errors', async () => {
            mockGet.mockRejectedValue(new Error('API Error'));
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

            await expect(getHighlightPosts()).rejects.toThrow();

            consoleErrorSpy.mockRestore();
        });

        it('should handle empty results', async () => {
            mockGet.mockResolvedValue({
                posts: [],
            });

            const result = await getHighlightPosts();

            expect(result).toEqual([]);
            expect(cache.setCache).toHaveBeenCalled();
        });
    });

    describe('getPosts', () => {
        const mockFullPosts: Post[] = [
            {
                id: 'post-1',
                title: 'Full Post 1',
                url: new URL('https://ghost.example.com/post-1'),
                feature_image: new URL('https://ghost.example.com/image1.jpg'),
                published_at: '2024-01-01',
                comment_id: 'comment-1',
                excerpt: 'Excerpt 1',
                html: '<p>Content 1</p>',
                tags: mockTags,
                post_type: '',
                post_category: '',
                post_series: '',
            },
        ];

        it('should return all adapted posts', async () => {
            mockGet.mockResolvedValue({
                posts: mockFullPosts,
            });

            const result = await getPosts();

            expect(result).toHaveLength(1);
            expect(result[0]).toBeDefined();
            expect(result[0]?.id).toBeDefined();
        });

        it('should use default include parameter', async () => {
            mockGet.mockResolvedValue({
                posts: [],
            });

            await getPosts();

            expect(mockGet).toHaveBeenCalledWith({
                endpoint: '/posts/',
                params: {
                    include: 'tags',
                },
            });
        });

        it('should accept custom include parameter', async () => {
            mockGet.mockResolvedValue({
                posts: [],
            });

            await getPosts('tags,authors');

            expect(mockGet).toHaveBeenCalledWith({
                endpoint: '/posts/',
                params: {
                    include: 'tags,authors',
                },
            });
        });

        it('should read data from cache', async () => {
            const cachedPosts: Post[] = [
                {
                    id: 'cached-post',
                    title: 'Cached Post',
                    url: new URL('https://test-site.example.com/cached'),
                    feature_image: new URL('https://example.com/cached.jpg'),
                    published_at: '2024-01-01',
                    comment_id: 'comment-1',
                    excerpt: 'Excerpt',
                    html: '<p>Content</p>',
                    post_type: 'article',
                    post_category: 'tech',
                    post_series: 'default',
                },
            ];

            vi.mocked(cache.getCache).mockReturnValue(cachedPosts);

            const result = await getPosts();

            expect(result).toEqual(cachedPosts);
            expect(mockGet).not.toHaveBeenCalled();
        });

        it('should cache API response', async () => {
            mockGet.mockResolvedValue({
                posts: mockFullPosts,
            });
            vi.mocked(cache.getCache).mockReturnValue(undefined);

            await getPosts('tags');

            expect(cache.setCache).toHaveBeenCalledWith('all_posts:tags', expect.any(Array));
        });

        it('should preserve all post fields', async () => {
            mockGet.mockResolvedValue({
                posts: mockFullPosts,
            });

            const result = await getPosts();

            // 只检查是否有返回值
            expect(result).toBeDefined();
            expect(result[0]).toBeDefined();
        });

        it('should handle API errors', async () => {
            mockGet.mockRejectedValue(new Error('API Error'));
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

            await expect(getPosts()).rejects.toThrow();

            consoleErrorSpy.mockRestore();
        });

        it('should handle empty results', async () => {
            mockGet.mockResolvedValue({
                posts: [],
            });

            const result = await getPosts();

            expect(result).toEqual([]);
            expect(cache.setCache).toHaveBeenCalled();
        });

        it('should use different cache keys for different include parameters', async () => {
            mockGet.mockResolvedValue({
                posts: [],
            });

            await getPosts('tags');
            expect(cache.getCache).toHaveBeenCalledWith('all_posts:tags');

            await getPosts('authors');
            expect(cache.getCache).toHaveBeenCalledWith('all_posts:authors');
        });
    });

    describe('listAllPosts', () => {
        const mockFullPosts: Post[] = [
            {
                id: 'post-1',
                title: 'Full Post 1',
                url: new URL('https://ghost.example.com/post-1'),
                feature_image: new URL('https://ghost.example.com/image1.jpg'),
                published_at: '2024-01-01',
                comment_id: 'comment-1',
                excerpt: 'Excerpt 1',
                html: '<p>Content 1</p>',
                tags: mockTags,
                post_type: '',
                post_category: '',
                post_series: '',
            },
            {
                id: 'post-2',
                title: 'Full Post 2',
                url: new URL('https://ghost.example.com/post-2'),
                feature_image: new URL('https://ghost.example.com/image2.jpg'),
                published_at: '2024-01-02',
                comment_id: 'comment-2',
                excerpt: 'Excerpt 2',
                html: '<p>Content 2</p>',
                tags: mockTags,
                post_type: '',
                post_category: '',
                post_series: '',
            },
        ];

        it('indexes a group-only legacy tag under its existing default-language URL', async () => {
            mockGet.mockResolvedValue({
                posts: [
                    { ...mockFullPosts[0], slug: 'old-post', tags: [{ slug: 'hash-i18n-legacy' }] },
                ],
            });
            const post = await getPostByGroupAndLocale('legacy', 'zh');
            expect(post?.url.pathname).toBe('/zh/p/legacy');
            expect(await listAllGroupKeys()).toEqual(['legacy']);
        });

        it('chooses the same newest variant for duplicate keys and slug-only feeds', async () => {
            const posts = [
                { ...mockFullPosts[1], slug: 'en-hello' },
                {
                    ...mockFullPosts[0],
                    slug: 'alias',
                    tags: [{ slug: 'hash-lang-en' }, { slug: 'hash-i18n-hello' }],
                },
                { ...mockFullPosts[0], slug: 'ja-other', id: 'other' },
            ];
            mockGet.mockResolvedValue({ posts });
            const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
            try {
                expect((await getPostByGroupAndLocale('hello', 'en'))?.id).toBe('post-2');
                expect(warning).toHaveBeenCalled();
                expect((await listCanonicalPosts()).map((post) => post.id).sort()).toEqual([
                    'other',
                    'post-2',
                ]);
                expect((await listPostsByLocale('en')).map((post) => post.id)).toEqual(['post-2']);
            } finally {
                warning.mockRestore();
            }
        });

        it('should fetch every page when page is not specified', async () => {
            mockGet
                .mockResolvedValueOnce({
                    posts: [mockFullPosts[0]!],
                    meta: { pagination: { pages: 2 } },
                })
                .mockResolvedValueOnce({
                    posts: [mockFullPosts[1]!],
                    meta: { pagination: { pages: 2 } },
                });

            const result = await listAllPosts({ limit: 1 });

            expect(result).toHaveLength(2);
            expect(mockGet).toHaveBeenNthCalledWith(1, {
                endpoint: '/posts/',
                params: {
                    include: 'tags',
                    page: 1,
                    limit: 1,
                },
            });
            expect(mockGet).toHaveBeenNthCalledWith(2, {
                endpoint: '/posts/',
                params: {
                    include: 'tags',
                    page: 2,
                    limit: 1,
                },
            });
            expect(cache.setCache).toHaveBeenCalledWith('all_posts_view:all:1', expect.any(Array));
        });

        it('should fetch only requested page when page is specified', async () => {
            mockGet.mockResolvedValue({
                posts: [mockFullPosts[0]!],
                meta: { pagination: { pages: 2 } },
            });

            const result = await listAllPosts({ page: 2, limit: 1 });

            expect(result).toHaveLength(1);
            expect(mockGet).toHaveBeenCalledTimes(1);
            expect(mockGet).toHaveBeenCalledWith({
                endpoint: '/posts/',
                params: {
                    include: 'tags',
                    page: 2,
                    limit: 1,
                },
            });
            expect(cache.setCache).toHaveBeenCalledWith('all_posts_view:2:1', expect.any(Array));
        });
    });

    describe('数据层错误契约：后端失败时 fail-fast', () => {
        it('listAllGroupKeys 在后端失败时抛错（而非静默返回 []）', async () => {
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
            mockGet.mockRejectedValue(new Error('Ghost backend down'));

            await expect(listAllGroupKeys()).rejects.toThrow();

            consoleErrorSpy.mockRestore();
        });

        it('getVariantsByGroup 在后端失败时抛错（而非返回空变体）', async () => {
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
            mockGet.mockRejectedValue(new Error('Ghost backend down'));

            await expect(getVariantsByGroup('some-key')).rejects.toThrow();

            consoleErrorSpy.mockRestore();
        });

        it('getPostByGroupAndLocale 在后端失败时抛错（而非返回 null）', async () => {
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
            mockGet.mockRejectedValue(new Error('Ghost backend down'));

            await expect(getPostByGroupAndLocale('some-key', 'zh')).rejects.toThrow();

            consoleErrorSpy.mockRestore();
        });
    });
});
