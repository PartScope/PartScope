# Contribute to PartScope

**English** · [简体中文](CONTRIBUTING.zh-CN.md)

Use this repository for the application, renderer, fit rules, local workshop and user interface translations. Send geometry, product descriptions, mounting data and model corrections to [PartScope Models](https://github.com/PartScope/PartScope-Models/blob/main/CONTRIBUTING.md). For a change spanning both repositories, keep the reader compatible with existing data and link the two pull requests.

## Start locally

1. Fork the repository and branch from an up-to-date `main`. Use [the pinned Node.js version](.node-version) and npm 11, then run `npm ci`. Use a clean working directory with a disposable library.
2. Use `npm run dev` for local development or run `npm run build:cloud` and `npm run serve:static` for the [public site](docs/public-site.md). The public build excludes workshop services.
3. Add a minimal regression test. Cover units, orientation, occupied space, edge cases, installation order or resource loading as appropriate. For a rendering change, compare the same view at the same pixel ratio.
4. Run `npm run verify` and `npm run build:cloud`. For installation changes, run `npm run test:pack` after building the workshop. It requires Chrome. Set `PS_CHROME=msedge` to use Edge. Use a separate library for full-catalog tests.
5. Open a pull request with the expected behavior, steps, results and any gaps. Include desktop and narrow screenshots for UI changes. For fit issues, attach a link to a reproducible public build. Keep the branch current, resolve conversations and let the required checks finish.

## Improve a translation

Use a stable message ID such as `shell.hardwareAtlas` with `msgText`. Keep English defaults in [en](packages/i18n/en/) and the same keys in [zh-CN](packages/i18n/zh-CN/). Use indexed placeholders such as `{0}` and `{1}`. Reserve `$t` for display values from existing model packages and solver output. Translate at the display boundary so a language switch preserves the selection, scene and export. Check the visible label, accessible name, title and any error message in both languages. Run `node --test tests/i18n.test.ts`.

Product-specific translations live in [the model library](https://github.com/PartScope/PartScope-Models/tree/main/locales/en). Report technical wording problems with the product ID, the original wording and a proposed replacement.

## Modeling and AI tools

Read the [modeling guide](docs/partscope-modeling/SKILL.md) for evidence, part separation and fit checks. [AGENTS.md](AGENTS.md) and the [project skills](.agents/skills/) supply repository context to compatible tools. Contributors remain responsible for evidence, test results and redistribution rights.

## Rights and privacy

Contribute original code under AGPL-3.0-only and preserve third-party licenses and sources. Exclude credentials, workshop directories, customer material, unlicensed photos and generated files. Use the [security policy](SECURITY.md) for sensitive reports.
