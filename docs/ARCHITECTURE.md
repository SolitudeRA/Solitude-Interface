# 项目架构设计

本文档详细描述 Solitude Interface 的架构设计、数据流向和核心模块实现。

## 📐 整体架构

```
┌─────────────────────────────────────────────────────────────────┐
│                        Astro SSG 构建层                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐              │
│  │  pages/     │  │  layouts/   │  │ components/ │              │
│  │  (路由)     │  │  (布局)     │  │  (UI组件)   │              │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘              │
│         │                │                │                      │
│         └────────────────┼────────────────┘                      │
│                          ▼                                       │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                    API 层 (src/api/)                       │  │
│  │  ┌─────────┐  ┌──────────┐  ┌─────────┐  ┌─────────────┐  │  │
│  │  │ ghost/  │  │ adapters │  │ clients │  │   utils/    │  │  │
│  │  │ posts   │──│  ghost   │──│  ghost  │──│ cache/error │  │  │
│  │  │settings │  └──────────┘  └─────────┘  └─────────────┘  │  │
│  │  └─────────┘                                               │  │
│  └───────────────────────────────────────────────────────────┘  │
│                          │                                       │
└──────────────────────────┼───────────────────────────────────────┘
                           ▼
              ┌─────────────────────────┐
              │     Ghost CMS API       │
              │   (Content API v5.0)    │
              └─────────────────────────┘
```

---

## 🔄 数据流向

### 构建时数据获取流程

```
Ghost Content API → listAllPosts() 分页获取 → adaptGhostPost() → 构建期缓存
├─ 全部原始身份 → /posts/:id 旧地址和跳转
└─ indexPostVariants() → 翻译组及独立文章
   ├─ listLocalizedPosts(locale) → 首页、精选、归档、分语言 RSS
   ├─ listCanonicalPosts() → 聚合 RSS
   ├─ getPostWithFallback() → /:lang/p/:key 详情
   └─ buildSeriesIndex() → getSeriesPosition(post.id) → 同语言上下篇
```

`resolvePostIdentity` 先按语言标签、再按 slug 识别语种，翻译组优先使用 slug 中的 key。
只有翻译组时沿用默认中文地址。无翻译组的文章保留旧地址。组内同语言重复时记录警告，选最近发布的一篇，同一时间保留先遇到的记录。

列表缺译时展示最新可用版本，分语言 RSS 只收录该语言。详情缺译时优先默认语种，导航使用请求语言，正文、字体、canonical 与上下篇按实际语言生成。
归档和详情使用 `postSeries.ts` 解析系列与章节号，以 slug 区分同名系列，未标记时兼容旧标题约定。归档可混合不同语言的回退结果，详情的阅读顺序只包含同语种的规范详情。

### 客户端交互流程

```
轻量页面交互
用户交互 → Astro SSR DOM → vanilla controller → DOM dataset / 自定义事件 → UI 更新

复杂岛组件交互
用户交互 → 按需水合的 React island → 组件局部状态 / URL 状态 → UI 更新

跨页面导航
用户点击链接 → Astro ClientRouter → 导航动效内核 → 文档交换
                                      ├─ 路由与视图状态
                                      ├─ View Transition 命名
                                      └─ 返回位置恢复
```

> 注：主题切换由 `ThemeSwitch.astro` 的内联脚本直接读写 `localStorage['theme']`
> 并派发 `themeChanged` 事件（在绘制前设置 `<html>` class，避免 FOUC）。
>
> 可分享、可回退的导航状态保存在 URL；只服务于一次详情往返的文章路径、
> 返回 URL 和滚动位置保存在 `sessionStorage`。

---

## 📦 核心模块详解

### 1. API 层 (`src/api/`)

#### 模块结构

```
api/
├── config/env.ts       # 环境变量配置 (Ghost URL, API Key 等)
├── clients/ghost.ts    # Axios 客户端实例
├── ghost/
│   ├── posts.ts        # 文章相关 API
│   ├── settings.ts     # 站点设置 API
│   └── types.ts        # Ghost 数据类型定义
├── adapters/ghost.ts   # 数据转换器
└── utils/
    ├── cache.ts        # 请求缓存
    └── errorHandlers.ts # 错误处理
```

#### 关键函数

```typescript
// src/api/ghost/posts.ts
export async function getPosts(options?: GetPostsOptions): Promise<Post[]>;
export async function getPostBySlug(slug: string): Promise<Post | null>;
export async function getFeaturedPosts(): Promise<FeaturedPost[]>;

// src/api/ghost/settings.ts
export async function getSiteSettings(): Promise<SiteSettings>;
```

#### 适配器逻辑

```typescript
// src/api/adapters/ghost.ts
// 标签前缀定义
const TAG_PREFIXES = {
    TYPE: 'type-', // 文章类型: type-article, type-gallery
    CATEGORY: 'category-', // 分类: category-tech
    SERIES: 'series-', // 系列: series-astro-tutorial
};

// 从 Ghost 原始数据转换为前端格式
export function adaptGhostPost(post: GhostPost): Post {
    return {
        ...post,
        url: convertToFrontendUrl(post.id),
        post_type: extractTagValue(post.tags, 'TYPE'),
        post_category: extractTagValue(post.tags, 'CATEGORY'),
        post_series: extractTagValue(post.tags, 'SERIES'),
        post_general_tags: extractGeneralTags(post.tags),
    };
}
```

---

### 2. 多语言系统 (`src/lib/i18n.ts`)

#### 核心概念

```
Ghost 内部标签 (Internal Tags)
    #lang-zh  →  API slug: hash-lang-zh
    #i18n-key →  API slug: hash-i18n-key

URL 路由结构
    /{locale}/           → 文章列表页
    /{locale}/p/{key}    → 文章详情页
```

#### 关键函数

```typescript
// 语言配置
export const LOCALES = ['zh', 'ja', 'en'] as const;
export const DEFAULT_LOCALE: Locale = 'zh';

// 语言提取
export function extractLocaleFromTags(tags: PostTag[]): Locale | null;
export function extractI18nKey(tags: PostTag[]): string | null;

// 多语言文章过滤
export function filterPostsByLocale<T>(posts: T[], currentLocale: Locale): LocalizedPost<T>[];
```

#### 多语言文章过滤逻辑

```
输入: 所有文章 + 当前语言
处理:
  1. 按 i18n key 分组文章
  2. 每组优先选择当前语言版本
  3. 无当前语言版本时，选择 fallback 版本
  4. 按发布日期排序
输出: 去重后的文章列表 + fallback 标记
```

---

### 3. 组件架构 (`src/components/`)

#### 组件分层

```
components/
├── common/          # 基础 UI 组件 (无业务逻辑)
│   ├── button.tsx
│   ├── card.tsx
│   └── ...
├── layout/          # 布局组件
│   ├── navbar/      # 导航栏
│   └── dock/        # 底部工具栏
├── posts/           # 文章相关组件
│   ├── view/        # 文章列表视图
│   └── detail/      # 文章详情视图
└── pages/           # 页面专用组件
    ├── about/
    └── contact/
```

#### Astro vs React 组件选择

| 组件类型       | 文件格式        | 使用场景                                   |
| -------------- | --------------- | ------------------------------------------ |
| 静态布局       | `.astro`        | Navbar, Footer, PageHero                   |
| 轻量 DOM 交互  | `.astro`        | ThemeSwitch, 菜单、RSS、文章目录与代码复制 |
| 有状态复杂交互 | `.tsx`          | ArchiveView 等独立、按需水合的复杂界面     |
| 混合组件       | `.astro` + slot | 布局包裹交互内容                           |

React island 只用于需要持续组件状态或复杂组合的交互，并按可见性或实际使用时机延迟水合。能通过事件
委托、DOM 属性和 Astro 生命周期完成的全局壳层、轮播与文章增强功能保持为 `.astro` SSR + vanilla
controller，避免静态路由仅为小控件加载 React 运行时。

---

### 4. 客户端状态与交互

默认文章画廊不依赖全局 React store。`PostViewGalleryShell.astro` 输出完整 SSR 结构，
`postViewGalleryController.ts` 用局部闭包、DOM dataset 和自定义事件维护滚动、时间线与视图状态；
布局测量按容器缓存，并由 `ResizeObserver` 失效。Archive 是按可见性水合的独立 React island，
仅在切到「全部」后通过 URL 状态与事件同步筛选和分页。

#### Gallery 状态流向

```
用户滚轮 / 点击时间线节点
    ↓
PostViewGalleryShell.astro (SSR DOM)
    ↓ progressive enhancement
postViewGalleryController.ts
    ↓ cached metrics + requestAnimationFrame
横向滚动 / timeline transform / data-post-view-scrolling
```

---

### 5. 样式系统 (`src/styles/`)

#### 样式层级

```
styles/
├── index.css              # 全局入口（Tailwind、主题、导航壳层与工具类）
├── tailwind-settings.css  # Tailwind 配置
├── theme.css              # 主题变量 (CSS 自定义属性)
├── components/
│   ├── navbar.css
│   └── article/           # 文章样式
│       ├── article-content.css
│       ├── article-layout.css
│       └── article-toc.css
└── utilities/
    └── text-utilities.css
```

文章正文、媒体卡片、文章画廊时间线和 Archive island 的样式由对应组件或路由按需导入，不进入所有页面
共享的全局样式入口。

#### 主题系统

```css
/* src/styles/theme.css */
:root {
    --background: 0 0% 100%;
    --foreground: 0 0% 3.9%;
    /* ... */
}

.dark {
    --background: 0 0% 3.9%;
    --foreground: 0 0% 98%;
    /* ... */
}
```

---

### 6. 客户端导航与动效内核 (`src/lib/navigation/`)

#### 架构决策（2026-07-12）

项目继续采用 **Astro SSG + React islands + Astro ClientRouter**，不为了页面转场引入完整 SPA
框架。页面内容仍由 Astro 在构建期生成，ClientRouter 负责同站文档交换，项目内的轻量导航内核只负责
路由判定、转场协调和短期状态恢复。

引入完整 SPA 框架会扩大 hydration、客户端路由和数据加载的责任范围，但目前站点的主要数据仍来自
构建期 Ghost 内容，交互集中在少量岛组件。动画需求本身不足以抵消这部分复杂度与运行时成本。

#### 模块边界

```text
BaseLayout.astro
└─ Astro ClientRouter
   └─ transitionCoordinator.ts       # 唯一的跨页面 Astro 生命周期协调器
      ├─ routeModel.ts                # 路径和精选/全部视图的纯函数
      ├─ navigationState.ts           # sessionStorage 的类型安全访问
      └─ transitionRegistry.ts        # 允许使用的页面转场名称

post-view.astro
├─ postViewModeController.ts          # 精选/全部 URL、DOM 和浏览器历史同步
├─ postViewScrollFallback.ts          # 横向滚轮的渐进增强
└─ PostArchiveView.tsx                # 按需获取数据、状态提示和失败重试
   └─ PostArchiveContent.tsx          # 列表内容和受控工具栏的 Portal
      ├─ usePostArchiveNavigation.ts  # URL 订阅、视图状态和各列页码
      ├─ PostArchiveControls.tsx      # 布局、分类、搜索和分页控件
      ├─ PostArchiveLayouts.tsx       # 编辑目录、年代分栏
      ├─ SeriesLibrary.tsx            # 系列书库
      ├─ postArchive.ts               # URL 解析、序列化和归档分组
      └─ postArchivePages.ts          # 当前布局的可见页和页码校正
```

#### 必须保持的导航契约

1. 每个浏览器窗口只注册一组全局 Astro 生命周期监听器；页面交换后只重新绑定新 DOM。
2. 可分享、可前进后退的状态写入 URL；单次详情往返状态才写入 `sessionStorage`。
3. 展示组件不得直接读写 `window.history`、`sessionStorage` 或 Astro 生命周期事件。
4. 转场名称必须来自 `transitionRegistry.ts`，并在完成、取消或失败后清理。
5. 返回文章列表时，在绘制前恢复视图、原文章目标和横向滚动位置。
6. `prefers-reduced-motion` 和缺少 Web Animations API 的环境必须能够无动画降级。
7. 非文章路由不得绑定文章视图控件或写入 `data-post-view-mode`。

`postHistory.ts` 写入历史时保留 Astro 的状态。视图、布局、翻页会新增条目，筛选和搜索替换当前条目。只有同一路径且仍在文章浏览页的历史遍历才复用 DOM。跨语言或从详情返回必须由 ClientRouter 交换文档，浏览器历史中的目标地址优先。文内返回按钮使用缓存的列表地址。

本地翻页时各年份可以停在不同页，URL 只保存最后操作的分组。历史遍历或改动过滤范围时，从 URL 重建页码。延迟查询尚未生效时不校正 URL，避免旧结果清掉目标页。
单元测试在 jsdom 中模拟生命周期，`scripts/browser-smoke.mjs` 用构建后的页面验证真实浏览器的地址、可见内容、焦点、滚动和请求。

#### 何时重新评估完整 SPA 框架

只有出现以下一项或多项长期需求时，才重新评估 React Router、TanStack Router 等客户端应用基建：

- 多个核心路由需要客户端数据获取、写操作、缓存失效和乐观更新；
- 跨路由存在大量必须常驻的应用级状态，URL 与短期会话状态已无法清晰表达；
- 嵌套路由、共享 loader、权限守卫成为主要复杂度来源；
- Astro 文档交换本身导致多个页面重复实现同一套生命周期协调器。

仅增加新的页面动画、共享元素转场或局部筛选模式，不构成引入完整 SPA 框架的理由。

---

## 🔧 扩展指南

### 添加新的文章类型

1. 在 Ghost 中添加 `type-newtype`，使用现有适配器和标签注册表提供名称。
2. 首页和精选卡片共用 `src/components/common/lib/postCardLabels.ts` 解析可见名称，分别在 `HomeShowcaseCard.astro` 和 `BaseCard.astro` 排版。
3. 只有新类型具有独立布局或交互时才需要单独组件。一般类型无需在 `PostViewContainer.astro` 中增加分支。

### 添加新语言

1. 在 `src/lib/i18nCore.ts` 的 `LOCALES` 数组添加语言代码
2. 在 `LOCALE_NAMES` 和 `LOCALE_HTML_LANG` 添加映射
3. 在 `astro.config.mjs` 的 `i18n.locales` 添加语言
4. 在 Ghost 中使用 `#lang-{newlocale}` 标签

### 添加新 API 端点

1. 在 `src/api/ghost/` 创建新模块
2. 定义类型到 `types.ts`
3. 实现数据获取函数
4. 在需要时添加适配器转换

---

## 📊 性能考量

### 缓存策略

- 构建时: Ghost API 响应缓存 (内存缓存)
- 运行时: 静态生成的 HTML，无服务端请求

### 代码分割

- Astro 自动分割每个页面
- React island 必须按可见性和断点选择 hydration 指令，隐藏或当前断点不可见的控件不得使用
  `client:load`
- `PostArchiveView` 静态输出加载提示，面板可见时由 `client:visible` 激活。直达“全部”时，在解析卡片前选择面板并预加载当前语言 JSON。精选保留低清图，允许空闲预热数据，首屏不执行归档交互包
- Navbar、语言切换、移动 Dock、社交菜单和 RSS 选择器由 Astro 原生脚本渐进增强；静态信息页保持
  零 React island
- 首页精选轮播由 Astro 直接输出卡片并使用原生控制器渐进增强；不得仅为滚动、箭头与 hover 状态
  引入 React runtime
- 文章阅读进度、移动/桌面目录和代码块操作共用一个原生控制器，文章详情页不得仅为这些 DOM 交互
  引入 React runtime
- 简单的 opacity / transform 显隐和 hover 动效优先使用 CSS，避免把 Motion 运行时带入首页或精选首屏

### 字体加载

- `BaseLayout.astro` 先应用主题。文章和隐私页只链接正文语种的 Noto Sans 样式，中日文预加载对应的一个拉丁分片。其他正式页沿用系统字体
- 全局样式入口不得重新导入 SC、JP、Latin 三套完整 `@font-face`
- 新增语言时同时补充 `BaseLayout` 的字体映射，并检查生成页面的 `data-solitude-font`

### 响应式启动成本

- 全局壳层使用单次注册的事件委托，并在 Astro 页面交换后重新绑定当前 DOM；不可见断点不创建额外
  React root
- 横向轨道必须在自身容器内裁掉横向越界，根文档在 360px–4K 验收中保持零横向溢出
- Astro 预取默认关闭全量扫描，只在明确的高意图入口上启用：桌面 hover，触屏 tap；卡片列表不得因
  普通浏览就批量请求详情页

### 图片优化

- 远程图片域名从 `.env` 和运行时环境共同加载到 Astro 白名单，避免构建阶段因配置读取时机错误而
  退化成原图直出
- 内容封面统一通过 `ResponsiveImage.astro` 生成响应式 WebP；`widths` 和 `sizes` 必须匹配真实布局，
  关键预览使用 eager，其余阶段由渐进式调度器控制，避免原生 lazy 再次延迟已获准加载的图片
- 精选卡片先加载低清预览，再按实际视口提升中清／高清层；可见卡片不等待装饰背景的升级门限，
  仅接近视口的卡片仍保守预热。解码队列受并发限制，待执行的可见任务优先；滚动安静后才提交高清层
- 高清层淡入完成后隐藏低清／中清层；页面交换后重新观察未完成的卡片，旧页面节点不得继续激活资源
- 无法由 Astro 优化的格式保留原生 `img` 回退，不能因此阻断页面构建

---

## 🧪 测试策略

| 测试类型   | 覆盖范围                                   | 命令                            |
| ---------- | ------------------------------------------ | ------------------------------- |
| 单元测试   | 适配器、工具函数、i18n、路由与归档纯逻辑   | `pnpm test:unit`                |
| 运行时契约 | DOM、History API、Astro 生命周期与状态恢复 | `pnpm test:run`                 |
| 样本构建   | 多语言链接、系列、旧地址、RSS、字体、图片  | `pnpm build:fixture --isolated` |
| 静态预算   | JS、CSS、HTML、归档 JSON、头像和低清预览   | `pnpm perf:budget --isolated`   |
| 浏览器     | Chromium 桌面和移动交互                    | `pnpm test:browser`             |
| 冷启动对照 | 三轮限速移动样本，输出每次资源明细和中位数 | `pnpm perf:browser`             |
| 集成测试   | Ghost API 调用、数据流                     | `pnpm test:integration`         |

### 测试文件命名

- 单元测试: `*.test.ts`
- 集成测试: `*.integration.test.ts`
