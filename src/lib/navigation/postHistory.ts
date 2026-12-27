/** Keep the router's history entry intact. Astro skips traversal to a null state. */
export function writePostHistory(path: string, mode: 'push' | 'replace'): void {
    const history = window.history;
    history[mode === 'push' ? 'pushState' : 'replaceState'](history.state ?? {}, '', path);
}
