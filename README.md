<a href="https://partscope.madtom.us/?lang=en"><img src="docs/media/cover.jpg" width="100%" alt="PartScope · Build your PC in 3D with a motherboard and CPU"></a>

<p align="center">
  <a href="https://partscope.madtom.us/?lang=en"><strong>Open the atlas</strong></a>　·　<a href="https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold">Try a build</a>　·　<a href="https://github.com/PartScope/PartScope/releases/latest">Download</a>　·　<a href="https://partscope-models.madtom.us/?lang=en">Model library</a>　·　<a href="README.zh-CN.md">简体中文</a>
</p>

# PartScope

Open a PC component in your browser, take it apart and see how it fits in a complete build. PartScope loads the models you choose. You can try it without an account or a local installation.

[![CI](https://github.com/PartScope/PartScope/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/PartScope/PartScope/actions/workflows/ci.yml)　[English](https://partscope.madtom.us/?lang=en) · [简体中文](https://partscope.madtom.us/?lang=zh-CN)　·　[Source license](LICENSE)　·　[Discussions](https://github.com/PartScope/PartScope/discussions)

## Follow a cooler from the bench to the case

[Open the G360 in the atlas](https://partscope.madtom.us/?lang=en#g360-atmos-ii-pro-gold) and select **Exploded view**. Follow the screws through the fan guards into the radiator, or select the pump cover to inspect the fan underneath. **Data sources** shows what the model is based on.

[![G360 exploded view showing three gold fans, guards, radiator and pump parts](docs/media/atlas.jpg)](https://partscope.madtom.us/?lang=en#g360-atmos-ii-pro-gold)

[Fit the same cooler in the MasterFrame 400](https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold). Open the side panel, change the PSU mount and check how much room remains for the radiator, its hoses and the graphics card. **Share** creates a link to the parts list.

[![The same cooler mounted in the gold MasterFrame 400, with the PSU mounting options open](docs/media/builder.jpg)](https://partscope.madtom.us/?lang=en#build/demo/g360-atmos-ii-pro-gold)

For a tighter fit, [rotate an NH-C14S above the memory](https://partscope.madtom.us/?lang=en#build/demo/nh-c14s). Check the listed assumptions before ordering parts. Measurements depend on the modeled revisions, and a missing measurement can leave a fit question open.

## Run PartScope

| Goal | What you need |
| --- | --- |
| Browse online | [Open the atlas](https://partscope.madtom.us/?lang=en). Use the language button to switch between English and Simplified Chinese without losing your selection. |
| Keep a browser copy | Visit the parts you need or use **Tools → Download entire atlas**. Test an offline reload before disconnecting. Browser storage can be reclaimed. |
| Host the web app | Extract [PartScope-Web.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Web.zip). With Node.js 26.15.1, run `node serve.mjs` or double-click `start.cmd` on Windows. For static hosting publish the contents of `site/`. |
| Create and install models | Use [PartScope-Source.zip](https://github.com/PartScope/PartScope/releases/latest/download/PartScope-Source.zip) or clone this repository. Follow the workshop steps below. |

### From source

Use the [pinned Node.js version](.node-version) and npm 11. In the repository root run

```sh
npm ci
npm run build:cloud
npm run serve:static
```

Open [localhost on port 5231](http://127.0.0.1:5231/). The first visit needs network access. The app reads a [public index](https://partscope-models.madtom.us/catalog.json) and fetches geometry on demand. See [hosting and offline use](docs/public-site.md) to point it at another registry.

### Local workshop

After `npm ci`, build the local application and its API in a separate terminal.

```sh
npm run build:all
npm start
```

Open [Packages](http://127.0.0.1:5230/#packages) and import an individual [model package](https://github.com/PartScope/PartScope-Models/releases/latest). Create a job in the [Workshop](http://127.0.0.1:5230/#workshop). The local library starts empty. You can [opt in to the online library](docs/public-site.md#local-workshop) for public parts and English descriptions. Keep the workshop on loopback. Use `npm run dev` for development.

## Contribute

| If you want to… | Start here |
| --- | --- |
| Fix a UI problem or fit rule | [Contributing](CONTRIBUTING.md) · [Engineering guide](docs/engineering.md) · [Development skill](.agents/skills/partscope-development/SKILL.md) |
| Make a model or correct one | [Modeling guide](docs/partscope-modeling/SKILL.md) · [Package format](docs/model-packages.md) · [Model repository](https://github.com/PartScope/PartScope-Models) |
| Test an assembly | [Install and roll back models](docs/install-models.md) · [Assembly checks](docs/assembly-studio.md) · [Routing](docs/partscope-modeling/references/wiring.md) |
| Suggest a part or complete build | [Request a model](https://github.com/PartScope/PartScope-Models/issues/new?template=request.yml) · [Report a model issue](https://github.com/PartScope/PartScope-Models/issues/new?template=model-fix.yml) |

The software is licensed under [AGPL-3.0-only](LICENSE). If you run a modified version over a network, use **Open source & community** to give users access to its corresponding source. Original models live in a separate [CC BY-SA 4.0 library](https://github.com/PartScope/PartScope-Models/blob/main/LICENSE). See the [notices](NOTICE.md) for third-party work and trademarks.
