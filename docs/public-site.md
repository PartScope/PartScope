# Host the hardware atlas

**English** · [简体中文](public-site.zh-CN.md)

## Start with the web release

Download [PartScope-Web.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Web.zip) and extract it. With Node.js 26.15.1 installed, run `node serve.mjs` in the extracted folder or double-click `start.cmd` on Windows. Open [localhost on port 5231](http://127.0.0.1:5231/). The first visit needs a network connection. The server has no npm dependencies. Run `node serve.mjs 5232` to use a different port. Stop it with Ctrl+C.

For static hosting, publish only the contents of `site/`. A `file:` URL cannot provide the required origin. For package imports, modeling or changes to the code, download `PartScope-Source.zip` from the same release and follow its README.

## Independent web and model deployments

In the app repository run `npm ci` and `npm run build:cloud`. Upload the contents of `apps/web/dist-public/`. Serve over HTTPS or localhost to enable integrity checks, WebAssembly and offline caching. Keep the trailing slash when hosting under a subdirectory. Use `npm run serve:static` to test on [port 5231](http://127.0.0.1:5231/).

In [PartScope Models](https://github.com/PartScope/PartScope-Models) run `npm ci` and `npm run build:cloud`. Publish `dist/`, including the anonymous cross-origin and cache rules in `_headers`. The reader omits credentials. Serve `catalog.json` and its objects from the same successful build. Preserve the original bytes of gzip metadata (`.psgz`) and Brotli GLB files (`.psbr`). Leave `Content-Encoding` unset for these objects. The app verifies and decompresses them.

The production Pages projects each follow their own protected `main` branch. The model registry is static. The app can also serve a feedback endpoint. Keep preview deployments disabled and cloud credentials out of CI. A new model index is picked up when the atlas opens again. Check file size, build quotas and device memory before a large update. Retain release packages for rollback.

## Website updates

The page checks the adjacent `release.json` when opened, brought back to the foreground or reconnected, and once a minute while visible. **Refresh to update** reloads the current address, including the product or build link. Save your changes first or choose **Later** to dismiss that release in the current tab.

Deploy `index.html`, `release.json`, `sw.js` and the assets together. Preserve the cache rules in `_headers`. Normal reloads fetch the current page online and use the complete cached version offline. On the first upgrade from a legacy worker, the browser may show a cached page once. Give it a few seconds and reload normally. For independent model releases, reopen the atlas to fetch the catalog.

## Community requests

Open `#community` to follow requests and view released models. The static build offers GitHub feedback. Enabling on-site submission keeps the GitHub option. A photo attached for private review never goes into the GitHub draft.

- Run `npm run preview:community` from the repository root. The loopback preview uses port 5297 by default or `PS_PUBLIC_PORT`. The local database and reviewer key are in `storage/community-preview/`.
- For the app's production Pages project, create a dedicated [D1 binding](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases) named `COMMUNITY_DB` and apply the [initial schema](../apps/community/migrations/0001_inbox.sql). Store a random secret of at least 32 characters as `COMMUNITY_ADMIN`. Build from the repository root with the setting below. Only `/api/community` uses Functions.
- Review at `#community/manage`. Write a public summary, merge duplicates or publish, update progress and link public model and issue IDs. Decisions clear details and images, retaining the receipt subject and outcome. Exclude private data from public text.
- `#community/mine` needs this browser's local random credential. Clearing site data removes access. Optional moderator-initiated issue creation requires a dedicated server-side `COMMUNITY_GITHUB_TOKEN`. Check for an existing issue before retrying an uncertain result.
- To revert, rebuild with the flag set to `0`. Unbind the database to stop intake. Retain the database for outstanding reviews.

## Build options

Set these in the build environment. Values prefixed with `VITE_` are visible to visitors. Keep credentials out of them.

| Variable | Purpose |
| --- | --- |
| `PARTSCOPE_COMMUNITY` | Set to `1` for on-site submissions and review alongside GitHub. Off by default. |
| `PARTSCOPE_CATALOG` | Public HTTPS catalog for `build:cloud`. Defaults to `https://partscope-models.madtom.us/catalog.json`. HTTP loopback is allowed for tests. |
| `VITE_PARTSCOPE_SOURCE` | Public HTTPS link to the source matching a modified deployment. Official builds default to the exact commit. |
| `VITE_PARTSCOPE_BILIBILI` / `VITE_PARTSCOPE_AFDIAN` | Optional Bilibili and Afdian pages. |
| `VITE_PARTSCOPE_X` / `VITE_PARTSCOPE_PATREON` | Optional X and Patreon pages. |

Empty entries or links on unrelated domains are hidden. Model requests and corrections go to GitHub. The app does not collect payments or verify memberships.

## Local workshop

The local workshop uses installed models by default. For public models alongside local ones, set `VITE_PARTSCOPE_CATALOG` to the public index **before** running `npm run build:all` or `npm run dev`. For example, from the source root in PowerShell run

```powershell
$env:VITE_PARTSCOPE_CATALOG = 'https://partscope-models.madtom.us/catalog.json'
npm run build:all
npm start
```

Local products take precedence for matching IDs. Only the public catalog and its objects are requested. The online library supplies optional English descriptions for matching text. A standalone package can contain only its original labels. To return to local-only mode, remove the variable and rebuild in a clean shell. Keep the API and work orders on loopback.

## Language and offline use

The language button saves a preference. An explicit `?lang=en` or `?lang=zh-CN` before the hash takes priority, followed by the saved selection and the browser language. English is the fallback for other languages. For example, [open the English G360 page](https://partscope.madtom.us/?lang=en#g360-atmos-ii-pro-gold). English product descriptions download separately. Open the English view once while online to cache them.

The service worker saves application files and visited parts. **Tools → Download entire atlas** supports pause and resume. Verify an offline reload before relying on the cache. Unvisited parts, unfinished downloads and browser eviction can limit offline access. If an update fails, the app may use a previously verified index. Export builds before clearing site data.

Check `remote.json` for the running commit and registry. If an old tab is still using the previous version, reload after the new service worker takes control. Keep `LICENSE.txt`, `NOTICE.md`, `NOTICE.txt` and `THIRD-PARTY.md` with the static files. Check HTTP status, MIME types and `application/wasm`. Hash routes need no server rewrite. Avoid overlapping service worker scopes.

## Verify and archive

Run `npm run build:cloud` followed by `npm run test:cloud`. Chrome visits a temporary subdirectory, checks on-demand loading, source and language links, then reloads offline. Use `PS_CHROME=msedge` for Edge. Set `PS_ALL=1` to exercise pause, resume, all models and a build in an isolated browser profile. Allow several hundred MiB of transfer and disk space.

For a self-contained snapshot, install and enable only reviewed public packages and run `npm run build:public`. This replaces the same output directory. Save the two variants separately. Exclude the API, work orders, evidence, SQLite files, private models and accounts from every public export.
