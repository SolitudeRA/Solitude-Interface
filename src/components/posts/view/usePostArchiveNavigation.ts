import { useEffect, useReducer, useState } from 'react';
import { ARCHIVE_LAYOUTS, INITIAL_ARCHIVE_PAGINATION, type ArchiveState } from '@lib/postArchive';
import {
    POST_ARCHIVE_STATE_EVENT,
    readPostArchiveState,
    writePostArchiveState,
} from '@lib/navigation/postArchiveStateController';

interface ArchiveNavigation {
    archiveState: ArchiveState;
    layoutDirection: number;
    groupPages: ReadonlyMap<string, number>;
}

function initialNavigation(archiveState: ArchiveState): ArchiveNavigation {
    const { group, groupPage } = archiveState.pagination;
    return {
        archiveState,
        layoutDirection: 1,
        groupPages: new Map(group ? [[group, groupPage]] : []),
    };
}

function navigate(
    previous: ArchiveNavigation,
    { state, restore }: { state: ArchiveState; restore: boolean }
): ArchiveNavigation {
    const old = previous.archiveState;
    const direction = Math.sign(
        ARCHIVE_LAYOUTS.indexOf(state.layout) - ARCHIVE_LAYOUTS.indexOf(old.layout)
    );
    const reset =
        restore ||
        direction !== 0 ||
        old.filters.type !== state.filters.type ||
        old.filters.category !== state.filters.category ||
        old.filters.query !== state.filters.query;

    // Only the last touched group is in the URL. Other columns retain their page
    // during local paging, but are reset on history traversal or a scope change.
    const groupPages = reset ? new Map<string, number>() : new Map(previous.groupPages);
    const { group, groupPage } = state.pagination;
    if (group) groupPages.set(group, groupPage);
    const archiveState =
        state.layout === 'years' && group && groupPage === 1
            ? { ...state, pagination: { ...state.pagination, group: null } }
            : state;
    return { archiveState, layoutDirection: direction || previous.layoutDirection, groupPages };
}

export function usePostArchiveNavigation(initial: ArchiveState) {
    const [navigation, dispatch] = useReducer(navigate, initial, initialNavigation);
    const [isListVisible, setIsListVisible] = useState(false);

    useEffect(() => {
        const syncVisibility = () => {
            const mode =
                document.documentElement.dataset.postViewMode ??
                new URLSearchParams(window.location.search).get('view');
            setIsListVisible(mode === 'list');
        };
        const restore = () => {
            dispatch({ state: readPostArchiveState(), restore: true });
            syncVisibility();
        };
        const syncState = (event: Event) => {
            const state = (event as CustomEvent<ArchiveState>).detail ?? readPostArchiveState();
            dispatch({ state, restore: false });
        };
        restore();
        window.addEventListener('popstate', restore);
        window.addEventListener(POST_ARCHIVE_STATE_EVENT, syncState);
        window.addEventListener('post-view-change', syncVisibility);
        return () => {
            window.removeEventListener('popstate', restore);
            window.removeEventListener(POST_ARCHIVE_STATE_EVENT, syncState);
            window.removeEventListener('post-view-change', syncVisibility);
        };
    }, []);

    const state = navigation.archiveState;
    const changeScope = (changes: Partial<Pick<ArchiveState, 'filters' | 'layout'>>) => {
        writePostArchiveState(
            { ...state, ...changes, pagination: INITIAL_ARCHIVE_PAGINATION },
            changes.layout ? 'push' : 'replace'
        );
    };

    return {
        ...navigation,
        isListVisible,
        selectLayout(layout: ArchiveState['layout']) {
            if (layout !== state.layout) changeScope({ layout });
        },
        selectCategory(slug: string | null) {
            const category = state.filters.category === slug ? null : slug;
            changeScope({ filters: { ...state.filters, category } });
        },
        updateQuery(query: string) {
            changeScope({ filters: { ...state.filters, query } });
        },
    };
}
