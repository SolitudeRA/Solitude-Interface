import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.xml': 'application/xml',
};

/** Serve only the isolated fixture. Both slash forms share the same static document. */
export async function previewFixture() {
    const root = resolve('build/fixture');
    await readFile(resolve(root, 'zh/p/fixture-1/index.html'));
    const compressed = new Map();
    const server = createServer(async (request, response) => {
        try {
            const { pathname } = new URL(request.url, 'http://localhost');
            const route = extname(pathname) ? pathname : pathname + '/index.html';
            const file = resolve(root, '.' + route);
            if (!file.startsWith(root + sep)) throw new Error('Invalid fixture path');
            const extension = extname(file);
            const gzip = ['.html', '.js', '.css', '.json', '.svg'].includes(extension);
            if (gzip && !compressed.has(file)) compressed.set(file, gzipSync(await readFile(file)));
            const data = gzip ? compressed.get(file) : await readFile(file);
            response.writeHead(200, {
                'Content-Type': types[extension] ?? 'application/octet-stream',
                'Content-Length': data.length,
                ...(gzip && { 'Content-Encoding': 'gzip' }),
                'Cache-Control': pathname.startsWith('/_astro/')
                    ? 'public, max-age=3600'
                    : 'no-cache',
            });
            response.end(data);
        } catch {
            response.writeHead(404).end();
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return {
        origin: 'http://127.0.0.1:' + server.address().port,
        close: () => new Promise((resolve) => server.close(resolve)),
    };
}
