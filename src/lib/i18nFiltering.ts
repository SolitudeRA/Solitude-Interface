import { type Locale, type PostIdentitySource, resolvePostIdentity } from './i18nCore';

/**
 * i18n 过滤:fallback 提示文案、多语言文章列表去重/降级。
 * 仅依赖 i18nCore(单向),由 i18n.ts 统一再导出。
 */

/**
 * 获取 fallback 提示消息
 */
export function getFallbackMessage(requestedLocale: Locale, displayedLocale: Locale): string {
    const messages: Record<Locale, Record<Locale, string>> = {
        zh: {
            zh: '',
            ja: '该文章暂无中文版本，已显示日文版',
            en: '该文章暂无中文版本，已显示英文版',
        },
        ja: {
            zh: 'この記事の日本語版はまだありません。中国語版を表示しています。',
            ja: '',
            en: 'この記事の日本語版はまだありません。英語版を表示しています。',
        },
        en: {
            zh: 'This article is not yet available in English. Showing Chinese version.',
            ja: 'This article is not yet available in English. Showing Japanese version.',
            en: '',
        },
    };

    // messages[requestedLocale][displayedLocale] 表示用户请求的语言下，显示的是哪个语言的提示
    return messages[requestedLocale]?.[displayedLocale] ?? '';
}

type Localizable = PostIdentitySource & { published_at: string };

export interface LocalizedPost<T extends Localizable> {
    post: T;
    locale: Locale | null;
    i18nKey: string | null;
    isFallback: boolean;
}

export interface PostVariantIndex<T extends Localizable> {
    groups: Map<string, Partial<Record<Locale, T>>>;
    standalone: LocalizedPost<T>[];
}

/** Keep the newest record for each (translation group, language), first on ties. */
export function indexPostVariants<T extends Localizable>(
    posts: readonly T[],
    onConflict?: (key: string, locale: Locale, existing: T, incoming: T) => void
): PostVariantIndex<T> {
    const groups = new Map<string, Partial<Record<Locale, T>>>();
    const standalone: LocalizedPost<T>[] = [];
    for (const post of posts) {
        const { i18nKey, locale } = resolvePostIdentity(post);
        if (!i18nKey || !locale) {
            standalone.push({ post, locale, i18nKey: null, isFallback: false });
            continue;
        }

        const variants = groups.get(i18nKey) ?? {};
        const previous = variants[locale];
        if (previous) {
            onConflict?.(i18nKey, locale, previous, post);
            if (Date.parse(previous.published_at) >= Date.parse(post.published_at)) continue;
        }
        variants[locale] = post;
        groups.set(i18nKey, variants);
    }
    return { groups, standalone };
}

export function filterPostsByLocale<T extends Localizable>(
    posts: readonly T[],
    currentLocale: Locale
): LocalizedPost<T>[] {
    return selectPostVariants(indexPostVariants(posts), currentLocale);
}

export function selectPostVariants<T extends Localizable>(
    { groups, standalone }: PostVariantIndex<T>,
    currentLocale: Locale
): LocalizedPost<T>[] {
    const result: LocalizedPost<T>[] = [];
    for (const [i18nKey, variants] of groups) {
        // A missing translation in a listing uses the newest available version.
        const requested = variants[currentLocale];
        const post =
            requested ??
            Object.values(variants).sort(
                (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)
            )[0];
        if (post) {
            result.push({
                post,
                i18nKey,
                locale: requested ? currentLocale : resolvePostIdentity(post).locale,
                isFallback: !requested,
            });
        }
    }
    for (const entry of standalone) {
        if (entry.locale === null || entry.locale === currentLocale) result.push(entry);
    }
    return result.sort((a, b) => Date.parse(b.post.published_at) - Date.parse(a.post.published_at));
}
