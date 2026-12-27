/** Only the fields shared by full articles and the browser's archive records. */
export interface SeriesPost {
    id: string;
    title: string;
    published_at: string;
    post_series: string;
    post_series_label?: string;
    post_series_slug?: string;
    post_series_number?: string;
}

function visible(value?: string): string | undefined {
    const label = value?.trim();
    return label && label.toLowerCase() !== 'default' ? label : undefined;
}

function titleChapter(title: string) {
    return title
        .trim()
        .replace(/\s+/g, ' ')
        .match(/^(.+?)\s*[#＃]\s*(\d+)\b/);
}

/** Keep the legacy “Title #1” convention when the editor didn't tag a series. */
export function resolveSeries(post: SeriesPost) {
    const label = visible(post.post_series_label) ?? visible(post.post_series);
    if (label) return { key: visible(post.post_series_slug) ?? label, label };

    const inferred = titleChapter(post.title)?.[1]?.trim();
    return inferred && inferred.length >= 4 ? { key: inferred, label: inferred } : null;
}

function chapterNumber(post: SeriesPost): number {
    const number = post.post_series_number?.match(/\d+/)?.[0] ?? titleChapter(post.title)?.[2];
    return number ? Number(number) : Number.POSITIVE_INFINITY;
}

/** Reading order, independent of the newest-first order of standalone posts. */
export function compareChapters(a: SeriesPost, b: SeriesPost): number {
    return (
        chapterNumber(a) - chapterNumber(b) ||
        Date.parse(a.published_at) - Date.parse(b.published_at) ||
        a.id.localeCompare(b.id)
    );
}
