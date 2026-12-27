import {
    ARCHIVE_GROUP_PAGE_SIZES,
    ARCHIVE_PAGE_SIZES,
    groupArchivePostsByYear,
    paginateArchiveGroup,
    type ArchiveGroup,
    type ArchiveGroupPage,
    type ArchiveLayout,
    type ArchivePaginationState,
    type PostArchiveItem,
} from './postArchive';
import { paginate } from './postBrowse';

export interface ArchivePage {
    currentPage: number;
    totalPages: number;
    ledgerGroups: ArchiveGroup[];
    visibleGroups: ArchiveGroupPage[];
    visiblePosts: PostArchiveItem[];
    normalizedPagination: ArchivePaginationState;
}

/** Only calculate the active layout. A selected group takes precedence over a stale outer page. */
export function selectArchivePage(
    layout: ArchiveLayout,
    posts: PostArchiveItem[],
    groups: ArchiveGroup[],
    pagination: ArchivePaginationState,
    groupPages: ReadonlyMap<string, number>
): ArchivePage {
    const capacity = ARCHIVE_PAGE_SIZES[layout];
    if (layout === 'ledger') {
        const { items, page, totalPages } = paginate(posts, pagination.page, capacity);
        return {
            currentPage: page,
            totalPages,
            ledgerGroups: groupArchivePostsByYear(items),
            visibleGroups: [],
            visiblePosts: items,
            normalizedPagination: { page, group: null, groupPage: 1 },
        };
    }

    const index = pagination.group
        ? groups.findIndex((group) => group.key === pagination.group)
        : -1;
    const requestedPage = index >= 0 ? Math.floor(index / capacity) + 1 : pagination.page;
    const { items, page, totalPages } = paginate(groups, requestedPage, capacity);
    const visibleGroups = items.map((group) =>
        paginateArchiveGroup(
            group,
            group.key === pagination.group
                ? pagination.groupPage
                : (groupPages.get(group.key) ?? 1),
            ARCHIVE_GROUP_PAGE_SIZES[layout]
        )
    );
    const selected = visibleGroups.find((group) => group.key === pagination.group);
    const preserved = selected && (layout === 'series' || selected.page > 1) ? selected : null;
    const visiblePosts =
        layout === 'series'
            ? ((selected ?? visibleGroups[0])?.visiblePosts ?? [])
            : visibleGroups.flatMap((group) => group.visiblePosts);

    return {
        currentPage: page,
        totalPages,
        ledgerGroups: [],
        visibleGroups,
        visiblePosts,
        normalizedPagination: {
            page,
            group: preserved?.key ?? null,
            groupPage: preserved?.page ?? 1,
        },
    };
}
