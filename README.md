<a href="https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/cover-mobile.jpg">
    <img src="docs/media/cover.jpg" width="100%" alt="PartScope · Will it fit? Open a MasterFrame 400 with the G360 installed">
  </picture>
</a>

<p align="center">
  <a href="https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold"><strong>Try&nbsp;this&nbsp;build</strong></a>  ·  <a href="https://partscope.madtom.us/?lang=en">Hardware&nbsp;atlas</a>  ·  <a href="https://github.com/PartScope/PartScope/releases/latest">Download</a>  ·  <a href="https://partscope-models.madtom.us/?lang=en">Model&nbsp;library</a>  ·  <a href="README.zh-CN.md">简体中文</a>
</p>

**PartScope** is an open-source 3D hardware atlas and PC builder. Take a component apart, put it in a build and check how much room it leaves for other parts. Try it in your browser without an account.

## What happens if you raise the power supply 40 mm?

[Open this MasterFrame 400 build](https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold) and try making more room for the graphics card.

1. Select **Case**, then **Open side**. Under **PSU mount**, start with **Low, outside upright**. Look for the G360 radiator at the top and the two hoses leading to the pump.
2. Switch to **High, outside upright**. The power supply moves up 40 mm. **Build checks** flags a radiator conflict. The G360 stays on the parts list, but the preview removes the cooler.
3. Switch back to the low position to bring the cooler back. Use **Share** to send someone the parts list.

<a href="https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/mounts-mobile.jpg">
    <img src="docs/media/mounts.jpg" width="100%" alt="The G360 is installed with the PSU low. Raising the PSU 40 mm creates a radiator conflict and the builder removes the cooler from the preview.">
  </picture>
</a>

<details>
<summary>Where is the PSU mount selector?</summary>

Choose the case in the build list. Its available mounts appear on the right. The comparison uses two heights on the same upright.

<a href="https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/builder-mobile.jpg">
    <img src="docs/media/builder.jpg" width="100%" alt="The power supply mounted low in the MasterFrame 400, next to the PSU mount selector">
  </picture>
</a>

</details>

Fit checks depend on the modeled revisions. Before ordering, review any open checks, especially hose bends, connectors and cable clearance.

## Inspect a part and photograph it

[Open the G360 on its own](https://partscope.madtom.us/?lang=en#g360-atmos-ii-pro-gold). Choose **Exploded view** to follow the screws through the guards and fans into the radiator. **Data sources** lists the references behind the model.

Return to **3D view** and select the focal length to open **Camera & studio**. Set the light direction to −33° to see the reflections move across the fan blades. Adjust depth of field and exposure, then export a PNG on desktop.

<a href="https://partscope.madtom.us/?lang=en#g360-atmos-ii-pro-gold">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/media/atlas-mobile.jpg">
    <img src="docs/media/atlas.jpg" width="100%" alt="G360 pump and three gold fans beside the Camera &amp; studio controls for lighting, focus and exposure">
  </picture>
</a>

## Run locally

- **Use the atlas and builder.** Get [PartScope-Web.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Web.zip), check it against `SHA256SUMS` on the [release page](https://github.com/PartScope/PartScope/releases/latest) and extract it. With Node.js 26.15.1 installed, run `node serve.mjs` or double-click `start.cmd` on Windows. Open [localhost on port 5231](http://127.0.0.1:5231/).
- **Prepare for offline use.** While online, visit the models you need or select **Tools → Download entire atlas**. Test an offline reload before disconnecting. Browsers can reclaim cached data.

### Build from source

Clone this repository or extract [PartScope-Source.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Source.zip). Use the [pinned Node.js version](.node-version) and npm 11. In the repository root, run

```sh
npm ci
npm run build:cloud
npm run serve:static
```

Open the [local atlas](http://127.0.0.1:5231/). The first visit needs the [online catalog](https://partscope-models.madtom.us/catalog.json). Geometry loads on demand. For static hosting, publish the release’s `site/` directory or the contents of `apps/web/dist-public/` from your build. See [hosting and offline use](docs/public-site.md).

<details>
<summary>Import model packages or run the local workshop</summary>

After `npm ci`, open another terminal in the repository root and start the full application and API.

```sh
npm run build:all
npm start
```

The local library starts empty. Import a [model package](https://github.com/PartScope/PartScope-Models/releases/latest) in [Packages](http://127.0.0.1:5230/#packages) or [connect the online library](docs/public-site.md#local-workshop). Create a job in the [Workshop](http://127.0.0.1:5230/#workshop). Keep the workshop on loopback. Use `npm run dev` for development.

</details>

## Contribute

[![CI](https://github.com/PartScope/PartScope/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/PartScope/PartScope/actions/workflows/ci.yml) · [Contributing](CONTRIBUTING.md) · [Engineering guide](docs/engineering.md) · [Development skill](.agents/skills/partscope-development/SKILL.md) · [Discussions](https://github.com/PartScope/PartScope/discussions)

- **Reproduce a fit issue.** [Assembly checks](docs/assembly-studio.md) · [Cable routing](docs/partscope-modeling/references/wiring.md) · [Report a bug](https://github.com/PartScope/PartScope/issues/new?template=bug.yml)
- **Build or edit a part.** [Model repository](https://github.com/PartScope/PartScope-Models) · [Modeling guide](docs/partscope-modeling/SKILL.md) · [Package format](docs/model-packages.md) · [Install and roll back](docs/install-models.md)
- **Expand the atlas.** [Request a component or build](https://github.com/PartScope/PartScope-Models/issues/new?template=request.yml) · [Report a model issue](https://github.com/PartScope/PartScope-Models/issues/new?template=model-fix.yml)

The software uses [AGPL-3.0-only](LICENSE). If you serve a modified version over a network, provide its corresponding source through **Open source & community**. The separate library’s original models and the renders on this page use [CC BY-SA 4.0](https://github.com/PartScope/PartScope-Models/blob/main/LICENSE). See [image credits and third-party notices](NOTICE.md).
