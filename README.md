# MartLLM Studio

**Live:** <https://martllm-studio.pages.dev>

A static, bring-your-own-key chat app for [MartLLM](https://martllm.com). Use one
`ull_…` key with every chat model on the marketplace, stream replies, and switch models
mid-conversation without changing the key.

```
┌─ MartLLM Studio ──────────────────────────────────────────────┐
│  Model: DeepSeek V4.1 Flash ▾       Key: saved   ⊕   ⚙        │
│                                                               │
│  One key.                                                     │
│  Every model.                                                 │
│                                                               │
│  ┌ Ask anything… ────────────────────────────────┐            │
│  │ deepseek/deepseek-v4.1-flash-1017 ▾      ↑    │            │
│  └───────────────────────────────────────────────┘            │
└───────────────────────────────────────────────────────────────┘
```

## How it works

This is a **static site with no backend**. The browser calls MartLLM directly:

```
Browser (localStorage / sessionStorage)
   │  Authorization: Bearer ull_…
   ▼
https://api.martllm.com/v1
```

Your key is stored only in this browser and sent only to `api.martllm.com`. There is no
server component to receive, log, or forward it. The model catalog and chat completions
are fetched straight from MartLLM's OpenAI-compatible API.

## Features

- **Live model library** — loads chat-capable models from `GET /v1/models` (name,
  provider, context window, per-million-token prices).
- **Bring your own key** — each visitor pastes their own key once; it is remembered per
  browser. Invalid keys are rejected by MartLLM with a clear error.
- **Switch any time** — change models between messages; each reply is labeled with the
  model that produced it. The last selected model is remembered.
- **Pin favorites** and use **custom model IDs** that are not in the catalog.
- **Streaming replies** with stop button, Markdown rendering, code-block copy buttons,
  reasoning display, and latency/token/cost stats when MartLLM reports usage.
- **No build step, no dependencies** — plain HTML/CSS/JS.
- **Strict CSP** — scripts are same-origin only and connections are limited to
  `api.martllm.com`.

## Run locally

Requires Node.js 20 or newer (only for the static preview server).

```bash
npm start
```

Open <http://127.0.0.1:3210>. Then:

1. Click **Add key** and paste your `ull_…` key.
2. Pick a model (or keep the default `deepseek/deepseek-v4.1-flash-1017`).
3. Start chatting.

The preview server in `server.js` only serves files from `public/`. It never handles API
keys or calls MartLLM; all API traffic goes from the browser directly to MartLLM.

## Deploy

The site is `public/`. Any static host works.

### Cloudflare Pages

**Via Git (recommended):**

1. Push this repo to GitHub.
2. In the Cloudflare dashboard, go to **Workers & Pages → Create → Pages → Connect to
   Git** and select the repo.
3. Framework preset: **None**. Build command: *(leave empty)*. Build output directory:
   `public`.
4. Deploy. The settings in `wrangler.toml` and the headers in `public/_headers` are
   picked up automatically.

**Via Wrangler:**

```bash
npx wrangler pages project create martllm-studio --production-branch main
npx wrangler pages deploy public --project-name martllm-studio --branch main
```

### Vercel

1. Push this repo to GitHub.
2. In Vercel, **Add New → Project** and import the repo.
3. Framework preset: **Other**. Build command: *(leave empty)*. Output directory:
   `public`.
4. Deploy. `vercel.json` sets the output directory and security headers.

### Custom domain

Use a stable custom domain if you can. `localStorage` is scoped per origin, so keys
saved on `*.pages.dev` or `*.vercel.app` preview URLs will not carry over to your custom
domain or to preview deployments — visitors would need to paste their key again.

## Configuration

Edit `public/js/config.js`:

```js
window.MART_CONFIG = {
  apiBase: 'https://api.martllm.com/v1',
  defaultModel: 'deepseek/deepseek-v4.1-flash-1017',
};
```

- `defaultModel` is used until a visitor picks a model in the UI.
- If you change `apiBase`, also update `connect-src` in `public/_headers` and
  `vercel.json`, or the browser will block the request.

## Security notes

- The key lives in `localStorage` (or `sessionStorage` when “Remember this key on this
  device” is unchecked). It is readable by JavaScript running on this site, browser
  extensions with page access, and anyone who can access the browser profile or disk.
- Do not add third-party scripts, analytics, or tag managers to this origin. They would
  be able to read the key.
- The key is visible in the browser's network requests to `api.martllm.com`; this is
  inherent to any browser-based BYOK app.
- Use HTTPS. Cloudflare Pages and Vercel provide it automatically.
- Clearing the key in **Settings → Clear saved key** removes it from this browser.
- Anyone with a valid MartLLM key can use the site; the site itself is public and has no
  user accounts. An API key is a bearer credential — treat it like a password.
- This is an independent utility, not an official MartLLM project.

## Troubleshooting

- **“API key rejected”** — check the `ull_…` key in Settings and try again.
- **“Not enough credits”** — top up in the MartLLM dashboard.
- **Model not found** — the catalog changes; pick another model or enter the exact ID.
- **Blank model list** — check that `api.martllm.com` is reachable, then press **Retry**
  in the picker.
- **CSP blocks requests** — if you changed `apiBase`, update `connect-src` in
  `public/_headers` and `vercel.json`.

## Project layout

```
public/index.html      app shell and dialogs
public/styles.css      design system
public/js/config.js    public runtime config (no secrets)
public/js/markdown.js  small safe Markdown renderer
public/js/core.js      state, storage, key/settings handling
public/js/models.js    model catalog, search, favorites
public/js/chat-ui.js   message rendering, errors, scrolling
public/js/chat.js      streaming requests and composer flow
public/js/app.js       boot + keyboard shortcuts
public/_headers        Cloudflare Pages security headers
server.js              local static preview only
wrangler.toml          Cloudflare Pages config
vercel.json            Vercel config and headers
```
