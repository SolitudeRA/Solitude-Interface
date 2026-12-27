import { compareChapters, resolveSeries, type SeriesPost } from '@lib/postSeries';
import { LOCALES, type Locale } from '@lib/i18n';

export interface SeriesPosition<T> {
    name: string;
    index: number;
    total: number;
    previous: T | null;
    next: T | null;
}

/** Use only the canonical variant of each group. A fallback page reads the index
 * of the article actually displayed, never a mix of translated neighbours. */
export function buildSeriesIndex<T extends SeriesPost>(
    groups: ReadonlyMap<string, Partial<Record<Locale, T>>>
): Map<string, SeriesPosition<T>> {
    const result = new Map<string, SeriesPosition<T>>();
    for (const locale of LOCALES) {
        const bySeries = new Map<string, { name: string; members: T[] }>();
        for (const variants of groups.values()) {
            const post = variants[locale];
            if (!post) continue;
            const series = resolveSeries(post);
            if (!series) continue;
            const group = bySeries.get(series.key) ?? { name: series.label, members: [] };
            group.members.push(post);
            bySeries.set(series.key, group);
        }

        for (const { name, members } of bySeries.values()) {
            if (members.length < 2) continue;
            members.sort(compareChapters);
            members.forEach((post, index) => {
                result.set(post.id, {
                    name,
                    index,
                    total: members.length,
                    previous: members[index - 1] ?? null,
                    next: members[index + 1] ?? null,
                });
            });
        }
    }
    return result;
}
