import { useEffect, useState } from 'react';
import type { Locale } from '@lib/i18n';
import type { ArchiveState, PostArchivePayload } from '@lib/postArchive';
import { readPostArchiveState } from '@lib/navigation/postArchiveStateController';
import { extractFacets } from '@lib/postBrowse';
import { clearPostArchiveDataRequest, loadPostArchiveData } from '@lib/postArchiveDataClient';
import PostArchiveContent, { type ArchiveContentProps } from './PostArchiveContent';

type PostArchiveViewProps = Partial<ArchiveContentProps> & { locale: Locale; dataUrl?: string };

interface LoadedArchiveState {
    payload: PostArchivePayload;
    initialState: ArchiveState;
}

const ARCHIVE_STATUS_LABELS: Record<Locale, { loading: string; error: string; retry: string }> = {
    zh: { loading: '正在加载全部文章…', error: '全部文章加载失败。', retry: '重试' },
    ja: {
        loading: 'すべての記事を読み込んでいます…',
        error: '記事の読み込みに失敗しました。',
        retry: '再試行',
    },
    en: { loading: 'Loading all posts…', error: 'Could not load all posts.', retry: 'Retry' },
};

function ArchiveStatusPanel({
    locale,
    failed,
    onRetry,
}: {
    locale: Locale;
    failed: boolean;
    onRetry?: () => void;
}) {
    const labels = ARCHIVE_STATUS_LABELS[locale];
    return (
        <div
            data-post-list-root
            data-post-archive-status={failed ? 'error' : 'loading'}
            data-view-motion-content
            className="post-view-main-viewport flex w-full items-center justify-center px-4"
            role={failed ? 'alert' : 'status'}
            aria-live="polite"
        >
            <div className="border-border/55 bg-background/72 text-muted-foreground flex min-h-28 min-w-[min(22rem,calc(100vw-2rem))] flex-col items-center justify-center gap-4 rounded-2xl border px-6 text-center text-sm shadow-xl backdrop-blur-xl">
                <p>{failed ? labels.error : labels.loading}</p>
                {failed && onRetry && (
                    <button
                        type="button"
                        onClick={onRetry}
                        className="site-top-control site-top-control-item focus-visible:ring-ring focus:outline-none focus-visible:ring-2"
                    >
                        {labels.retry}
                    </button>
                )}
            </div>
        </div>
    );
}

export default function PostArchiveView(props: PostArchiveViewProps) {
    const { posts, dataUrl, locale } = props;
    const [loaded, setLoaded] = useState<LoadedArchiveState | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (posts || !dataUrl) return;
        let active = true;
        setLoaded(null);
        setFailed(false);
        void loadPostArchiveData(dataUrl)
            .then((payload) => {
                if (!active) return;
                setLoaded({ payload, initialState: readPostArchiveState() });
            })
            .catch(() => {
                if (active) setFailed(true);
            });
        return () => {
            active = false;
        };
    }, [attempt, dataUrl, posts]);

    if (posts) {
        return (
            <PostArchiveContent
                {...props}
                posts={posts}
                facets={props.facets ?? extractFacets(posts)}
            />
        );
    }

    if (!dataUrl || failed) {
        return (
            <ArchiveStatusPanel
                locale={locale}
                failed
                {...(dataUrl
                    ? {
                          onRetry: () => {
                              clearPostArchiveDataRequest(dataUrl);
                              setAttempt((value) => value + 1);
                          },
                      }
                    : {})}
            />
        );
    }

    if (!loaded) return <ArchiveStatusPanel locale={locale} failed={false} />;

    return (
        <PostArchiveContent
            locale={locale}
            posts={loaded.payload.posts}
            facets={loaded.payload.facets}
            seriesMetadata={loaded.payload.seriesMetadata}
            initialFilters={loaded.initialState.filters}
            initialLayout={loaded.initialState.layout}
            initialPagination={loaded.initialState.pagination}
        />
    );
}
