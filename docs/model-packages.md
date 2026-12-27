# Create a model package

**English** · [简体中文](model-packages.zh-CN.md)

Each product has a stable ID and a three-part version. The installer keeps versions separately. A `.psmodel` is a ZIP with `manifest.json` at its root. Exclude wrapper directories, scripts, plugins, traversal paths and external GLB buffers.

## Package structure

```text
rocket-2230/
  manifest.json
  product.json
  geometry/model.glb
  assembly.json
  cover.webp
  sources.json
  viewer.json
  media/
  printing/
```

Follow the [manifest schema](manifest.schema.json). `entries` identifies the entry files. `files` records paths and sizes. JSON refers to resources with URIs such as `pkg:/media/1.webp`, resolved within this product and version. Evidence links use HTTP or HTTPS. Public fields must exclude `private/`. Build-time components may be shared. Every runtime dependency belongs in the package.

| Entry | Contents |
| --- | --- |
| `catalog` | Model, brand, tags, specifications, groups, sources and optional `brandMark` image |
| `geometry` | A self-contained GLB or supported recipe |
| `cover` | Thumbnail, ideally transparent with consistent lighting and scale |
| `sources` | `links`, revision, batch, evidence grades and limits |
| `assembly` | Fit `info` and optional `example`. Use `{"info":{"unavailable":true}}` if unsupported. |
| `viewer` | Groups, cameras and supporting material for workshop and assembly inspection |
| `fit` | Optional lightweight GLB, usually gzip compressed, with the same mounting datums |
| `study` | Optional micrographs. Keep restricted originals local. |

## Alignment

Register CPU coolers under `cooler` with the [contact face, mounting hardware and rotating parts](partscope-modeling/references/cooler.md). A `rig.example` can supply a complete demonstration. Check the actual models at every supported orientation before writing `coolerSurvey`. Match board and case versions, align the CPU to the cold plate, and check memory and fans. Repeat with `ps-mating.mjs` when the board or case changes. See [assembly checks](assembly-studio.md).

## Plain GLB entry

Select `glb` for a plain GLB. The numeric `type` is the index in this sequence, starting at zero.

| 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Board | CPU | GPU | RAM | SSD | Fan | PSU | Case | CPU cooler | Drive cage | Expansion card |

Use glTF meters in geometry and millimeters in catalog and fit data. Map every named node to its `components` ID. Keep `parts` in matching order. A minimal metadata example follows.

```json
{
  "id": "example-cpu",
  "type": 1,
  "name": "Example CPU",
  "brand": "Example",
  "tags": ["AM5"],
  "parts": [["Lid", "Metal heat spreader", "Record measured dimensions"]],
  "specs": [["Platform", [["Socket", "AM5"]]]],
  "data": {
    "id": "example-cpu",
    "dimensions": {"width": 40, "height": 40, "depth": 3},
    "components": [{"id": "lid", "center": [20,20,1.5], "size": [40,40,3], "explode": [0,0,8]}]
  }
}
```

For a collaboration, keep the manufacturer in `brand` and list the other brands in the catalog, for example `{"brand":"Seasonic","coBrands":["Noctua"]}`. List each partner once and only for a documented collaboration. The atlas uses its local marks in the supplied order and falls back to the individual brand name if an image is unavailable. See [vendor marks](../apps/web/brand-sources.md).

An optional `brandMark` could be `{"src":"pkg:/vendor.webp","width":82,"cn":"Example"}`. Store covers and marks in the package. Rear I/O, cabling and linked slots need a `profile` or workshop scene. Without these, the viewer can display groups and cameras only.

Use `workbench` for workshop geometry and scenes, `assembly` for assembly inspection packages and `recipe` for supported CPU, GPU and fan parameters with included public parts. The viewer requires model data for boards, RAM and SSDs. Ship new rendering code in the application. Model packages are data only.

## Stage an example update

Use a disposable installation or specify `--root` per command. Make your changes between unpack and seal.

```sh
npm run model -- export rocket-2230 --out sample.psmodel
npm run model -- unpack sample.psmodel --out sample-work
npm run model -- seal sample-work --version 1.1.0
npm run model -- check sample-work
npm run model -- pack sample-work --out sample-1.1.0.psmodel
npm run model -- install sample-1.1.0.psmodel --stage
```

The `sample` function in [tests/fixture.ts](../tests/fixture.ts) builds a minimal example. Run `npm run test:pack` to check a fresh installation. Review the underlying dimensions, geometry, pin assignments, evidence and fit separately.

## Publish from the workshop

Start with the [modeling guide](partscope-modeling/SKILL.md). In `apps/workshop` run `node tools/ps-slots.mjs list` and read the job feedback. Prepare `product.json`, `product.glb` and `rig.json` from the same revision. Add `board.json`, `chassis.json`, `contacts.json`, `optics.json` and `vendor.webp` as appropriate.

| Command or option | Effect |
| --- | --- |
| `node tools/ps-publish.mjs path/to/product.json --check` | Local validation only |
| `--preview` | Refresh work in progress |
| `--stage` | Prepare a review candidate |
| `--apply --version 1.1.0` | After review and authorization, publish a new immutable version and update the active pointer |

Generate the embedded public snapshot separately with `npm run build:public`. Keep internal directories out of the website. Bump the version even for edits to packaged metadata, cameras or labels. Keep the old revision available for rollback.

For workstation CPU packages, `rig.info.contactZ` and `rig.info.ihsZ` are the contact and heat spreader planes in local GLB Z coordinates, measured in millimeters. Follow [CPU inspection](processors.md) to check seating, visibility and version switches.
