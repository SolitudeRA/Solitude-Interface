import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ArchiveHeaderControls,
    ArchiveSearchControl,
    ArchivePagination,
} from './PostArchiveControls';
import { usePostArchiveNavigation } from './usePostArchiveNavigation';
import { selectArchivePage } from '@lib/postArchivePages';
import { ArchiveRail, LedgerView, YearColumns } from './PostArchiveLayouts';
import SeriesLibrary from '@components/posts/view/SeriesLibrary';
import { getUIText, type Locale } from '@lib/i18n';
import {
    ARCHIVE_GROUP_PAGE_SIZES,
    DEFAULT_ARCHIVE_LAYOUT,
    groupArchivePostsBySeries,
    groupArchivePostsByYear,
    INITIAL_ARCHIVE_FILTERS,
    INITIAL_ARCHIVE_PAGINATION,
    paginateArchiveGroup,
    type ArchiveFilters,
    type ArchiveLayout,
    type ArchivePaginationState,
    type ArchiveSeriesMetadataMap,
    type ArchiveState,
    type PostArchiveItem,
} from '@lib/postArchive';
import {
    POST_ARCHIVE_RENDER_EVENT,
    writePostArchiveState,
} from '@lib/navigation/postArchiveStateController';
import { filterPosts, type Facets } from '@lib/postBrowse';
import '@styles/modules/media-card-protocol.css';
import './PostArchiveView.css';

type PostViewKey = 'empty' | 'prevPage' | 'nextPage' | 'articleCount';
const EMPTY_SERIES_METADATA: ArchiveSeriesMetadataMap = {};

export interface ArchiveContentProps {
    posts: PostArchiveItem[];
    locale: Locale;
    facets: Facets;
    seriesMetadata?: ArchiveSeriesMetadataMap;
    initialFilters?: ArchiveFilters;
    initialLayout?: ArchiveLayout;
    initialPagination?: ArchivePaginationState;
}

export default function PostArchiveContent({
    posts,
    locale,
    facets,
    seriesMetadata = EMPTY_SERIES_METADATA,
    initialFilters = INITIAL_ARCHIVE_FILTERS,
    initialLayout = DEFAULT_ARCHIVE_LAYOUT,
    initialPagination = INITIAL_ARCHIVE_PAGINATION,
}: ArchiveContentProps) {
    const {
        archiveState,
        layoutDirection,
        groupPages,
        isListVisible,
        selectLayout,
        selectCategory,
        updateQuery,
    } = usePostArchiveNavigation({
        filters: initialFilters,
        layout: initialLayout,
        pagination: initialPagination,
    });
    const [activePostId, setActivePostId] = useState('');
    const rootRef = useRef<HTMLDivElement>(null);
    const [hosts, setHosts] = useState<{
        pagination: HTMLElement | null;
        header: HTMLElement | null;
        search: HTMLElement | null;
    }>();
    useEffect(() => {
        setHosts({
            pagination: document.getElementById('post-archive-pagination-host'),
            header: document.getElementById('post-archive-header-host'),
            search: document.getElementById('post-archive-search-host'),
        });
    }, []);

    const { filters, layout, pagination } = archiveState;
    const deferredQuery = useDeferredValue(filters.query);
    const isQueryStale = deferredQuery !== filters.query;
    const filtered = useMemo(
        () =>
            filterPosts(posts, {
                category: filters.category,
                type: filters.type,
                query: deferredQuery,
            }),
        [posts, filters.category, filters.type, deferredQuery]
    );
    const standalone = getUIText('postView', 'standalonePosts', locale);
    const groups = useMemo(() => {
        if (layout === 'series')
            return groupArchivePostsBySeries(filtered, standalone, seriesMetadata);
        if (layout === 'years') return groupArchivePostsByYear(filtered);
        return [];
    }, [filtered, layout, seriesMetadata, standalone]);

    const {
        currentPage,
        totalPages,
        ledgerGroups,
        visibleGroups,
        visiblePosts,
        normalizedPagination,
    } = useMemo(
        () => selectArchivePage(layout, filtered, groups, pagination, groupPages),
        [filtered, groups, layout, pagination, groupPages]
    );

    useEffect(() => {
        // History can change both the query and pagination. Deferred results still belong to
        // the previous query, so they must not signal that the restored archive is ready.
        if (isQueryStale) return;
        window.dispatchEvent(
            new CustomEvent(POST_ARCHIVE_RENDER_EVENT, {
                detail: {
                    layout,
                    page: currentPage,
                    group: pagination.group,
                    groupPage: pagination.groupPage,
                },
            })
        );
    }, [currentPage, isQueryStale, layout, pagination.group, pagination.groupPage]);

    const activePost =
        visiblePosts.find((post) => post.id === activePostId) ?? visiblePosts[0] ?? null;
    const activeGroupPage = activePost
        ? visibleGroups.find((group) =>
              group.visiblePosts.some((post) => post.id === activePost.id)
          )
        : undefined;

    useEffect(() => {
        if (isQueryStale) return;
        if (activePostId && visiblePosts.some((post) => post.id === activePostId)) return;
        setActivePostId(visiblePosts[0]?.id ?? '');
    }, [activePostId, isQueryStale, visiblePosts]);

    useEffect(() => {
        // Never clamp a history destination against results from the previous query.
        if (
            isQueryStale ||
            (pagination.page === normalizedPagination.page &&
                pagination.group === normalizedPagination.group &&
                pagination.groupPage === normalizedPagination.groupPage)
        )
            return;
        writePostArchiveState({ ...archiveState, pagination: normalizedPagination }, 'replace');
    }, [archiveState, isQueryStale, normalizedPagination, pagination]);

    const changeOuterPage = useCallback(
        (requestedPage: number) => {
            const page = Math.min(Math.max(requestedPage, 1), totalPages);
            if (page === currentPage) return;
            const nextState: ArchiveState = {
                ...archiveState,
                pagination: { page, group: null, groupPage: 1 },
            };
            writePostArchiveState(nextState, 'push');
            window.requestAnimationFrame(() => {
                rootRef.current
                    ?.querySelectorAll<HTMLElement>('[data-archive-scroll-root]')
                    .forEach((element) => element.scrollTo({ top: 0, behavior: 'auto' }));
            });
        },
        [archiveState, currentPage, totalPages]
    );

    const changeGroupPage = useCallback(
        (groupKey: string, requestedPage: number) => {
            if (layout === 'ledger') return;
            const group = groups.find((candidate) => candidate.key === groupKey);
            if (!group) return;
            const perPage = ARCHIVE_GROUP_PAGE_SIZES[layout];
            const nextGroupPage = paginateArchiveGroup(group, requestedPage, perPage);
            const nextState: ArchiveState = {
                ...archiveState,
                pagination: {
                    page: currentPage,
                    group: groupKey,
                    groupPage: nextGroupPage.page,
                },
            };
            writePostArchiveState(nextState, 'push');

            const activeBelongsToGroup = group.posts.some((post) => post.id === activePost?.id);
            const activeRemainsVisible = nextGroupPage.visiblePosts.some(
                (post) => post.id === activePost?.id
            );
            if (activeBelongsToGroup && !activeRemainsVisible) {
                setActivePostId(nextGroupPage.visiblePosts[0]?.id ?? '');
            }

            window.requestAnimationFrame(() => {
                rootRef.current
                    ?.querySelector<HTMLElement>(
                        `[data-archive-group-list="${CSS.escape(groupKey)}"]`
                    )
                    ?.scrollTo({ top: 0, behavior: 'auto' });
            });
        },
        [activePost?.id, archiveState, currentPage, layout, groups]
    );

    const selectSeriesGroup = useCallback(
        (groupKey: string) => {
            if (layout !== 'series') return;
            const group = groups.find((candidate) => candidate.key === groupKey);
            if (!group) return;

            const nextGroupPage = paginateArchiveGroup(group, 1, ARCHIVE_GROUP_PAGE_SIZES.series);
            setActivePostId(nextGroupPage.visiblePosts[0]?.id ?? '');
            if (pagination.group === groupKey && pagination.groupPage === 1) return;

            const nextState: ArchiveState = {
                ...archiveState,
                pagination: {
                    page: currentPage,
                    group: groupKey,
                    groupPage: 1,
                },
            };
            writePostArchiveState(nextState, 'push');
        },
        [archiveState, currentPage, layout, pagination.group, pagination.groupPage, groups]
    );

    const t = (key: PostViewKey) => getUIText('postView', key, locale);
    const countLabel = (count: number) => t('articleCount').replace('{count}', String(count));

    return (
        <>
            {hosts?.header &&
                isListVisible &&
                createPortal(
                    <ArchiveHeaderControls
                        locale={locale}
                        categories={facets.categories}
                        layout={layout}
                        selectedCategory={filters.category}
                        onLayout={selectLayout}
                        onCategory={selectCategory}
                    />,
                    hosts.header
                )}

            {hosts?.search &&
                isListVisible &&
                createPortal(
                    <ArchiveSearchControl
                        locale={locale}
                        query={filters.query}
                        onQuery={updateQuery}
                    />,
                    hosts.search
                )}

            {hosts?.pagination &&
                isListVisible &&
                createPortal(
                    <ArchivePagination
                        currentPage={currentPage}
                        totalPages={totalPages}
                        previousLabel={t('prevPage')}
                        nextLabel={t('nextPage')}
                        onPrevious={() => changeOuterPage(currentPage - 1)}
                        onNext={() => changeOuterPage(currentPage + 1)}
                    />,
                    hosts.pagination
                )}

            <div
                ref={rootRef}
                data-post-list-root
                data-view-motion-content
                data-archive-layout={layout}
                data-archive-page={currentPage}
                className="post-view-main-viewport flex w-full max-w-full flex-col overflow-hidden"
            >
                <div className="flex min-h-0 min-w-0 flex-1 items-center overflow-x-hidden px-2 sm:px-4 md:px-6">
                    <div className="mx-auto flex h-[var(--post-view-content-height)] min-h-0 w-full max-w-[var(--site-wide-content)] min-w-0 flex-col overflow-x-hidden">
                        <div className="relative min-h-0 min-w-0 flex-1 overflow-x-hidden">
                            <div
                                key={layout}
                                data-archive-motion-panel={layout}
                                data-archive-direction={layoutDirection < 0 ? 'back' : 'forward'}
                                className="archive-layout-enter absolute inset-0 h-full min-h-0 w-full"
                            >
                                {filtered.length === 0 ? (
                                    <p className="text-muted-foreground flex h-full items-center justify-center rounded-2xl border border-[var(--page-surface-border)] bg-[var(--page-surface-bg)] px-5 text-center text-sm shadow-[0_12px_34px_var(--page-surface-shadow)]">
                                        {t('empty')}
                                    </p>
                                ) : layout === 'ledger' ? (
                                    <LedgerView
                                        groups={ledgerGroups}
                                        activePost={activePost}
                                        onActivate={setActivePostId}
                                        countLabel={countLabel}
                                        totalCount={filtered.length}
                                        locale={locale}
                                    />
                                ) : (
                                    <ArchiveRail
                                        activePost={activePost}
                                        locale={locale}
                                        desktopPreviewOnly={layout === 'series'}
                                        {...(activeGroupPage
                                            ? {
                                                  activeGroupKey: activeGroupPage.key,
                                                  activeGroupPage: activeGroupPage.page,
                                              }
                                            : {})}
                                    >
                                        {layout === 'series' ? (
                                            <SeriesLibrary
                                                groups={visibleGroups}
                                                selectedGroupKey={pagination.group}
                                                activePost={activePost}
                                                onActivate={setActivePostId}
                                                onSelectGroup={selectSeriesGroup}
                                                countLabel={countLabel}
                                                previousLabel={t('prevPage')}
                                                nextLabel={t('nextPage')}
                                                onGroupPage={changeGroupPage}
                                                locale={locale}
                                            />
                                        ) : (
                                            <YearColumns
                                                groups={visibleGroups}
                                                activePost={activePost}
                                                onActivate={setActivePostId}
                                                countLabel={countLabel}
                                                previousLabel={t('prevPage')}
                                                nextLabel={t('nextPage')}
                                                onGroupPage={changeGroupPage}
                                            />
                                        )}
                                    </ArchiveRail>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </>
    );
}
