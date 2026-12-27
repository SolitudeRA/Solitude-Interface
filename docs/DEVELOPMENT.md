# Development Guide

This document covers development setup, architecture, and testing for the Solitude Interface project. It also doubles as the engineering reference for the showcase: if you're here to read how the data layer, i18n system, and tests are put together rather than to run your own instance, this is the place.

[Back to README](../README.md)

## Table of Contents

- [Tech Stack](#tech-stack)
- [Package Manager](#package-manager-pnpm)
- [Project Structure](#project-structure)
- [Commands](#commands)
- [Testing](#testing)
- [Architecture](#architecture)
- [Additional Resources](#additional-resources)

---

## Tech Stack

- [Astro](https://astro.build/) - Static site generator
- [React](https://reactjs.org/) - UI components
- [TypeScript](https://www.typescriptlang.org/) - Type safety
- [TailwindCSS](https://tailwindcss.com/) - Styling
- [Ghost Content API](https://ghost.org/docs/content-api/) - Headless CMS
- [Vitest](https://vitest.dev/) - Testing framework
- **pnpm** - Package manager

---

## Package Manager (pnpm)

This project uses **pnpm**.

### Install pnpm (recommended via Corepack)

```bash
corepack enable pnpm
pnpm -v
```

> If `corepack` is not available, install pnpm globally:
>
> ```bash
> npm i -g pnpm
> ```

### Install dependencies

```bash
pnpm install
```

> If you ever see a warning like "Ignored build scripts ...", run:
>
> ```bash
> pnpm approve-builds
> ```
>
> and allow trusted dependencies (e.g. `esbuild`, `sharp`).

---

## Project Structure

```
src/
├── api/                    # Ghost API integration
│   ├── adapters/           # Data transformers
│   ├── clients/            # API clients
│   ├── config/             # Environment configuration
│   ├── ghost/              # Ghost-specific APIs
│   ├── utils/              # Utilities (cache, error handlers)
│   └── __tests__/          # API tests
├── assets/                 # Static assets (avatar, etc.)
├── components/             # UI components
│   ├── common/             # Shared components
│   ├── home/               # Homepage components
│   ├── i18n/               # Internationalization components
│   ├── layout/             # Layout components (navbar, dock)
│   ├── pages/              # Page-specific components
│   ├── posts/              # Post display components
│   └── utils/              # Component-level utilities (analytics)
├── layouts/                # Astro layouts
├── lib/                    # Core libraries (i18n, tag registry)
├── pages/                  # Astro pages
├── styles/                 # Global styles
└── types/                  # TypeScript types
```

---

## Commands

| Command                         | Action                                           |
| :------------------------------ | :----------------------------------------------- |
| `pnpm install`                  | Install dependencies                             |
| `pnpm dev`                      | Start local dev server at `localhost:4321`       |
| `pnpm build`                    | Build production site to `./dist/`               |
| `pnpm build:fixture --isolated` | Build local CI content in `build/fixture/`       |
| `pnpm perf:budget --isolated`   | Check compressed assets and image budgets        |
| `pnpm perf:browser`             | Sample cold mobile loads of the isolated fixture |
| `pnpm preview`                  | Preview build locally before deploying           |
| `pnpm astro sync`               | Generate Astro type definitions                  |
| `pnpm astro check`              | Typecheck and validate Astro project             |
| `pnpm format`                   | Format code with Prettier (writes changes)       |
| `pnpm format:check`             | Check formatting with Prettier (no changes)      |
| `pnpm test`                     | Run unit tests in watch mode                     |
| `pnpm test:run`                 | Run the unit suite once (CI-friendly)            |
| `pnpm test:unit`                | Run unit tests once (alias of `test:run`)        |
| `pnpm test:integration`         | Run integration tests (real API calls)           |
| `pnpm test:coverage`            | Run unit tests with coverage report              |
| `pnpm test:browser`             | Run Chromium against the isolated fixture        |
| `pnpm test:ui`                  | Open Vitest UI for interactive testing           |

For an isolated check using the local Ghost fixture in `scripts/fixtures/ghost.mjs`, run

```sh
pnpm build:fixture --isolated
pnpm perf:budget --isolated
```

Both commands use `build/fixture/` and preserve `dist/`. The same size limits apply to both directories. Run
`node scripts/build-fixture.mjs --check` to smoke-test its HTTP API and images without building.
The fixture has 37 records in four API pages, including 12 translation groups, one missing
translation, an older duplicate, slug-only and group-only metadata, and a standalone legacy post.
The build checks canonical links, language fallbacks, series neighbors, old redirects, feeds,
font preloads and image candidates. It closes the temporary loopback server on exit.
It supplies local Ghost credentials and clears Cloudflare Access headers.
The image-loading demo also receives a local image through `SOLITUDE_FIXTURE_IMAGE_URL`, so its
usual sample image does not introduce an external build request.

Without `--isolated`, the fixture build replaces `dist/`. Never deploy synthetic content.
Use `pnpm build` with production settings for release builds and real image transfer measurements.

---

## Testing

### Offline browser checks

After building the isolated fixture, install headless Chromium once and run the smoke suite.

```sh
pnpm exec playwright-core install --only-shell chromium
pnpm test:browser
pnpm perf:browser
```

Set `CHROMIUM_PATH` to use an existing compatible executable. Linux CI also installs browser
system dependencies with `--with-deps`. The smoke suite checks keyboard and pointer navigation,
history, visible panels, search, pagination, retry, reader controls, theme and localized pages.
It substitutes the external Steam artwork with an offline placeholder. CI runs the smoke suite
after the static budget checks.

The optional profiler records three fresh Chromium contexts per route on a throttled mobile
viewport. It saves timings and encoded resource sizes in `build/fixture-profile.json`.
Compare medians across equivalent runs. On a list, use `firstRow` (DOM insertion) and
`rendered` (the application event) alongside LCP. Background prefetches count toward bytes.
These timings depend on the machine and stay out of the CI pass criteria.
See the [phased plan and results](optimization-refactor-plan.md) for the measurement window.

### Other tests

- Unit tests use mock data and run without external services.
- Integration tests require a separately configured Ghost API.

### Quick Start

```bash
# Watch mode - runs tests on file changes
pnpm test

# Run only unit tests (fast, no API needed)
pnpm test:unit

# Run only integration tests (requires .env configuration)
pnpm test:integration

# Run the unit suite once (CI-friendly)
pnpm test:run
```

### Unit Tests vs Integration Tests

| Feature          | Unit Tests        | Integration Tests            |
| ---------------- | ----------------- | ---------------------------- |
| **Dependencies** | None              | Requires .env + network      |
| **API Calls**    | Mocked            | Real Ghost API               |
| **Use Case**     | Daily development | Scheduled / on-demand checks |
| **Command**      | `pnpm test:unit`  | `pnpm test:integration`      |

### Available Test Commands

```bash
# Watch mode - runs tests on file changes
pnpm test

# Run the unit suite once (CI-friendly)
pnpm test:run

# Run unit tests only (alias of test:run)
pnpm test:unit

# Run integration tests only
pnpm test:integration

# Generate coverage report
pnpm test:coverage

# Open interactive UI
pnpm test:ui
```

### What's Tested

#### Unit Tests (with mocks)

- Ghost adapter logic (URL transformations, tag extraction)
- Cloudflare Zero Trust adapter
- Cache utilities
- Error handlers
- API client structure

#### Integration Tests (with real API)

- Real Ghost API connection
- Fetching posts and site information
- Data structure validation
- URL adaptation and transformation
- Tag extraction and categorization
- Cache performance (first call = API, second call = cache)
- Error handling with actual endpoints

### Test Structure

```
src/api/__tests__/
├── setup.ts                          # Unit test setup (mocks env vars)
├── setup.integration.ts              # Integration test setup (uses real env vars)
├── adapters/
│   ├── ghost.test.ts                 # Unit: Ghost adapter
│   └── cloudflare.test.ts            # Unit: Cloudflare adapter
├── clients/
│   ├── ghost.test.ts                 # Unit: Ghost API client
│   └── ghost.integration.test.ts     # Integration: Real API calls
├── ghost/
│   ├── posts.test.ts                 # Unit: Posts API
│   ├── posts.integration.test.ts     # Integration: Real post data
│   ├── settings.test.ts              # Unit: Settings API
│   └── settings.integration.test.ts  # Integration: Real site info
└── utils/
    ├── cache.test.ts                 # Unit: Cache utilities
    └── errorHandlers.test.ts         # Unit: Error handlers
```

**Naming Convention:**

- Unit tests: `*.test.ts`
- Integration tests: `*.integration.test.ts`

---

## Architecture

### Tag Processing System

The following code in `src/api/adapters/ghost.ts` handles tag extraction:

```ts
const TAG_PREFIXES = {
    TYPE: 'type-',
    CATEGORY: 'category-',
    SERIES: 'series-',
    HASH: 'hash-',
} as const;
```

### i18n System

The i18n system (defined in `src/lib/i18nCore.ts`, re-exported via the `src/lib/i18n.ts` barrel) handles language tags:

```ts
const LANG_TAG_PREFIX = 'hash-lang-'; // Ghost converts #lang-xx to hash-lang-xx
const I18N_TAG_PREFIX = 'hash-i18n-'; // Ghost converts #i18n-xx to hash-i18n-xx
```

### Multi-language Configuration

Default language is set in `src/lib/i18nCore.ts`:

```ts
export const DEFAULT_LOCALE: Locale = 'zh';
```

To change the default, modify this value and update `astro.config.mjs`. The `locales` order is load-bearing — it drives the fallback precedence (Japanese before English when Chinese is missing), so keep it in sync with the runtime `LOCALES` array in `src/lib/i18nCore.ts`:

```js
i18n: {
    locales: ['zh', 'ja', 'en'],
    defaultLocale: 'zh',  // Change this
}
```

---

## Additional Resources

- [Ghost Content API Documentation](https://ghost.org/docs/content-api/)
- [Ghost API Endpoints](https://ghost.org/docs/content-api/#endpoints)
- [Ghost API Authentication](https://ghost.org/docs/content-api/#authentication)
- [Vitest Documentation](https://vitest.dev/)
- [Astro Documentation](https://docs.astro.build/)
