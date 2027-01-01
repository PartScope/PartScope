# Engineering and releases

**English** · [简体中文](engineering.zh-CN.md)

Use the root npm workspace and its single lockfile. Vite builds the local studio and the static site separately. Hash routes keep product deep links working under subdirectories. TanStack Query refreshes the catalog. Fastify plugins separate package administration, resource access and the local workshop.

## Where changes belong

| Workspace | Responsibility |
| --- | --- |
| `apps/web` | React atlas, previews, builder, packages and routes. HTTP resources and a separate Node entry for tests. |
| `apps/api` | Loopback HTTP server, uploads, version control, files and workshop events. |
| `apps/workshop` | Work orders, evidence, registration, BOM, reusable parts, test fits and delivery. Working directories stay private. |
| `packages/contract` | Zod schemas, browser types, paths, versions, categories and commands. |
| `packages/store` | SQLite version pointers, archives, verification and snapshots. Exposes only declared entries. |
| `packages/publisher` | Manifests, shared resources and revisions used by the workshop and importer. |
| `packages/renderer` | Three.js scenes, materials, exploded views, animation, board inspection and assembly rendering. |
| `packages/fit` | Hardware selection, occupied slots, mounting frames, clearance and routing. Missing geometry may use a dimension envelope. |
| `packages/i18n` | Define UI message IDs in `en` and supply matching keys and placeholders in `zh-CN`. Call `msgText(id, ...args)` for UI text. Keep solver inputs and product IDs stable. |
| `tools/cli` | Installation, verification, export, rollback and audit using the same store as the API. |
| `tests/fixtures/editions` | Historical release manifests for edition regression tests. |

## Development

1. Keep shared modules independent of work orders, private evidence and one-off product lists. New products enter through packages. Define data contracts and fallback behavior before adding renderer capabilities.
2. Use strict TypeScript across the repository, including the renderer, workshop, build tools and tests. Write React components in `tsx` files. Use explicit `.ts` imports in Node entry points and keep syntax erasable. Validate external data as `unknown` and narrow it before use. The tests reject `any`, suppressed type errors and unchecked source files. Keep user data out of web roots, source and example environments.
3. Update the lockfile with dependencies. Run `npm run format`, inspect changes, then `npm run verify`. Add graphical regression tests separately. Update [manifest.schema.json](manifest.schema.json) and failure cases when changing the contract.
4. Never overwrite an ID and version pair. Validate in staging, then update the active pointer. A failed upload keeps the previous build active. Send `revision` to reject stale updates. Removal keeps history and files for restoration.
5. New model revisions need no client rebuild. Build a new client separately, upload dependencies first and replace the entry point last. Let existing tabs finish loading old chunks before cleanup. A distributable includes only that build's assets.
6. Stop the workshop and API before backup. Copy both libraries, working directories and local configuration. A model export excludes work orders. Avoid concurrent writes from dev, test and production instances.

## Local API

| Request | Purpose |
| --- | --- |
| GET `/api/v1/health` or `/api/v1/revision` | Server status or current revision |
| GET `/api/v1/catalog` or `/models/catalog.json` | Active products |
| GET `/api/v1/packages` or `/api/v1/changes` | Installed versions or change history |
| GET `/api/v1/manifest.schema.json` | Current manifest schema |
| GET `/api/v1/packages/{id}/{version}/manifest` | Version manifest |
| GET `/api/v1/packages/{id}/{version}/download` | Public export |
| GET `/models/{id}/{version}/{path}` | Declared file |
| POST `/api/v1/packages?stage=1&revision=N` | Upload `application/octet-stream`. Omit `stage` to activate by default. |
| POST `/api/v1/packages/{id}/actions` | JSON containing `action` and optionally `version` and `revision` |

The local manager obtains a token from GET `/api/v1/session` and submits it in `x-partscope-session`. The process assumes a single local workspace without multi-user isolation. Serve a [static build](public-site.md) to visitors.

## Build and archive

With an isolated library of reviewed public packages, run the following commands. The public export and tests use models in that library.

```powershell
npm run verify
npm run test:pack
npm run build:public
$env:PS_ALL='1'
npm run test:public
npm run model -- export-all --out deliveries
npm run bundle -- packages
npm run bundle -- source
npm run bundle -- site
```

Archives default to `storage/releases`. Choose an empty export destination. For the remote version, run `npm run build:cloud` before bundling the site.

The optional Windows bundle needs an empty preparation directory with the workspace manifests at their original paths, root manifest and lockfile. Run `npm ci --omit=dev` there and place the matching x64 Node binary and license at `runtime/node.exe` and `runtime/LICENSE.txt`. Import public packages with `install-all` to a clean library, stop writers and run `npm run bundle -- win --prepared <prepared> --library <library>`. The packer rejects private attachments, local samples and multiple versions in the distribution library.
