# Workshop commands

**English** · [简体中文](commands.zh-CN.md)

Use Node.js 26.15.1 from `apps/workshop` unless a step specifies the repository root. The root package is `partscope-project`. Set `PARTSCOPE_LIBRARY` for the workshop and `PS_MODELS` for installed versions in the environment or root `.env.local`. Use an isolated test library. The examples below use local work orders. Substitute your own slot IDs and paths. Public model packages can be inspected without the original authoring folder.

## Start a revision

1. Check for `tools/ps-stock.mjs`. Run `node tools/ps-slots.mjs list` or create a slot with `node tools/ps-slots.mjs add job.json`. Use a single product directory per model. Record its SKU, revision, components, sources and assembly datums.
2. For initial migration run `node tools/ps-stock.mjs project 2`. Reuse an existing `products/02-godlike-max/input/baseline.json` if available. Read `input/document.json` for registration and the BOM, `input/sources/` for originals, `input/baseline.glb` for the latest usable frame and `input/inventory.json` for legacy geometry provenance.
3. Write `plan.md`. List source coordinates, facts, stock matches, geometry, tests and unknowns for each feature. Validate counts, pin maps, memory organization, markings and holes on the correct revision. Keep unlocated switches in the logic layer. Use the [mounting review](mounting.md) for adjustable brackets, replacement fans and radiators.

## Compare packages and markings

Put `packages.json` in the product directory. Use relative paths and actual GLB owner IDs. Crop in original pixels and place lines as percentages of the corrected crop. Use `verified`, `observed` or `inferred` for grade and `same-device`, `same-package`, `comparison` or `unresolved` for the relationship. With no usable sample, choose `unresolved` and explain the gap.

```json
{
  "version": 1,
  "packages": [{
    "id": "dram",
    "label": "DRAM package",
    "parts": ["dram-1", "dram-2"],
    "grade": "inferred",
    "relationship": "comparison",
    "source": {"title": "Sample credit", "url": "https://example.org", "path": "evidence/original.jpg", "crop": [0, 0, 800, 800]},
    "raw": "proof/crop.png",
    "restored": "proof/mould.png",
    "ink": "inks/sample.png",
    "proof": "proof/macro.jpg",
    "lines": [{"text":"Legible marking","family":"Typeface used","weight":"500","rect":[10, 10, 70, 15]}],
    "note": "How the sample relates to this revision and what remains unknown"
  }]
}
```

Reuse identical markings. For a different installed face, add `installedNote`, `installedInk` and `installedLines`. For a switchable comparison use two meshes on one owner. Set material extras `partscopeMarkId` to the entry ID and `partscopeMark` to `installed` or `sample`. Default to the installed face. Give the sample `BLEND` with zero alpha and put its selected opacity in `partscopeOpacity`. Verify that a hidden layer cannot intercept picks, cast shadows or write depth.

```powershell
node tools/ps-stock.mjs search sff-8639
node tools/ps-stock.mjs search USB --origin kicad --pins 9 --limit 5
node tools/ps-stock.mjs export local.standard-sff-8639@1.0.0 --out products/07-p5800x/stock/u2.glb
node tools/ps-stock.mjs preview local.standard-sff-8639@1.0.0 --out products/07-p5800x/stock/u2.jpg
```

For new stock use `download CANDIDATE`, `create spec.json` or `import metadata.json model.glb`. Use the same `--session <slot>` for a candidate throughout. Run `preview draft-... --out ...jpg` and check drawings and rights before `add draft-... --review "evidence and limitations"`. Preserve the key and license on version bumps. Stock previews demonstrate geometry only.

Run `node tools/ps-ink.mjs spec.json --out ink.png`. A spec uses `source` relative to itself, a pixel `crop`, a `span` such as 2048 and `lines` with `label, rect, ink, family, weight`. Put only readable text and clean vector artwork on transparent layers. Keep texture, gloss and normals on the package. Inspect each printed side.

## Build the model

Create `build.mjs` beside the product. Use `@gltf-transform/core` directly or start with the shared kit. Replace placeholders and stale marking layers individually. Use real owners in place of the example IDs.

```js
import * as T from 'three'
import {openProduct} from '../../tools/ps-kit.mjs'
const p=await openProduct(import.meta.url) // Use {empty:true} as the second argument to start without baseline geometry.
// p.doc and p.scene are glTF Transform objects. p.base holds input/baseline.json.
// p.parts maps IDs to metadata. p.node(id) gets an owner. p.remove(id) removes the old part and meshes.
// p.part({id,name,kind,grade,detail,explode:[0,0,0],side:'front'}) creates or updates a part and returns its node.
// p.xyz(x,y,z) converts top-left BOM millimeters to centered, Y-up world millimeters.
// const mat=await p.material('epoxy',{color:'#353537',metalness:.01,roughness:.58,texture:'polymer',grain:.22})
// p.mesh('owner-id',threeBufferGeometry,mat) expects geometry transformed into world millimeters.
// await p.stock('owner-id','stock/u2.glb',worldCenterMM,[rx,ry,rz]) uses XYZ angles in degrees and a stock export.
// await p.decal('owner-id','ink.png',worldCenterMM,[width,height],[rx,ry,rz],{roughness:.52,emission:0})
// Supported textures include 'brushed'|'polymer'|'matte'. Tune grain, coat, coatRough, ior, transmission, anisotropy, emission, light and zone.
await p.finish({
 scopeNote:'Photo revision, estimates and missing evidence',
 checks:[{label:'Contact check',ids:['insert'],note:'Method and measured result'}],
 views:{port:'left',hide:['housing'],focus:['insert'],macro:'hero',
   references:[{path:'input/sources/s-....jpg',view:'top',label:'Front photo',crop:[0,0,800,900]}]},
 // Set emitting:true only for lighting. Add board.json for board I/O.
})
```

`p.finish` writes `product.glb` and `product.json`. Custom exporters must provide `id, name, category, sku, dimensions, model, scopeNote, components, checks, views`. Dimensions hold width, height and depth. Each component needs `id, label, kind, grade, detail` plus an explanation for estimates. Use BOM millimeters for `center` and full bounding extents for `size`.

Drawing coordinates start at top left with X right and Y down. New `explode` offsets use world millimeters with Y up and `explodeSpace` set to `world`. Reserve `drawing` for an entirely legacy list. The kit converts older baselines. Child motion adds to the parent, so a rigid follower uses zero local offset. List every removable obstruction in `views.hide`.

## Test the chassis

Write `chassis.json` alongside the product as described in the [chassis guide](chassis.md). Use an exported build for the second command. With no configuration, a registered case can load its example. Others test known mounts.

```powershell
$product = 'products/13-formd-t1-reference/product.json'
node tools/ps-rig.mjs $product --out ../qa/chassis/fit.json
node tools/ps-rig.mjs $product --config ../qa/chassis/build.json --out ../qa/chassis/fit-custom.json
```

Read `layout`, `unplaced`, `outside`, `board.frameContacts`, `board.trayClearances` and `board.envelopes`. Check `#live/<id>/trial` before opening the complete trial. The trial leaves the user's build unchanged. Rerun contact checks on the same revision when old results expire. After publication compare `#<id>` and `#build/case/<id>`. Adding one part and opening an example build have different effects.

## Preview and review

```powershell
node products/02-godlike-max/build.mjs
node tools/ps-publish.mjs products/02-godlike-max/product.json --preview --label "Initial assembly under review"
node tools/ps-render.mjs products/02-godlike-max/product.json
node tools/ps-publish.mjs products/02-godlike-max/product.json --check
node tools/ps-publish.mjs products/02-godlike-max/product.json --stage
```

Send a preview once a first GLB and matching component list exist. Read back the frame number and record it in the work order. Preview again after structural changes. Use `--stage` after review. Compare queue, live URL and local ID, count and frame. `--apply` changes the local workshop. Use a pull request in the model repository for the public library.

Inspect top, bottom, port, hero, inside and macro. Port and macro accept a direction vector or `top, bottom, left, side, north, front, hero, inboard, low, rim, rear`. Set `focus` to the actual close-up target. Reference originals relative to `product.json`. Use `--view macro` for diagnostics. Compare `proof/sheet.jpg` and `proof/compare.jpg`. Keep the first sheet and record findings in `review.md`. After two full visual proofs, leave unresolved work in preview with concrete gaps.

Record confirmed installation data in `rig.json`. Use `ps-publish` to generate an independent package with an unused version, for example `--version 1.0.1`. Read back the installed manifest, sources, dimensions, atlas, builder and exclusion of private files. Product additions use data packages without changing frontend lists.

## Check motion and contacts

- Define board tips in `contacts.json`. An example is `{"arrays":[{"owner":"insert","material":"contact","count":1718,"faces":8,"endFaces":8,"covers":["cap","cap-label"]}]}`. Use the actual tip material, count, faces per tip and trailing faces. Keep tip faces contiguous. Only true protective covers belong in `covers`. Inspect `inspection.json` after each check, preview or stage.
- Inspect cover on, cover off, half and full separation, and the website overview. Count first hits, ray direction and nearest obstructions. Keep the load plate in view. When tips disappear, inspect frame apertures, shared edges, stray triangles and registration. Preserve the correct contact height.
- Set molded package material extras `partscopeSurface: "mould"` and `partscopeStockMM: [width, height]` per physical footprint.
- In `p.finish` a clearance like `clearances:[{low:'pcb',high:'guide',axis:'Y',min:0,open:20}]` samples world-axis gaps at 0, 25, 50, 75 and 100 percent. Verify nested parts with rays and sections. Check both individual separation and full explosion.
- In `optics.json` set `microscopy` from `microType` in `engine/production/contract.mjs`. Source fields are `id, title, url, width, height, image`. Normalize polygons within the crop to 0–1. Identify the actual die, a matching model or a comparison. For restricted images link to the source or draw a labeled diagram.

## Register photographs and rehearse

Put original `file, url, label, view, owner, role, note` and optional `batch, terms` in `sources.json` for new orders. Keep originals inside their own work order. Preview `node tools/ps-sources.mjs 9 10`, then add `--save` after review. Read back `source-index.json` and the evidence store. Preserve approved upstream records and keep unlicensed originals local.

Open `http://127.0.0.1:5193/#workshop/crew`. Compare the source, the same camera in the product, the trial and the exploded assembly. Inspect `#live/<id>/part/<part-id>?view=explode` and the return path. Select the correct frame even if two frames share geometry. For interaction-only changes run `node tools/ps/trial.mjs 6` with one or more slot numbers. Geometry changes need a new frame.

## Final checks

From the workshop, run a small local batch. The check command does not publish. For microscopy repairs, verify the revision before adding `--apply`. Map chip IDs to relative files in `optics-media.json`, for example `{"chip-id":{"file":"evidence/sample.jpg"}}`. Reserve `authored:true` for original diagrams.

```powershell
node tools/ps-slots.mjs list
node tools/ps-slots.mjs batch check --limit 2
node tools/ps-optics.mjs --slots 7
node tools/ps-publish.mjs products/02-godlike-max/product.json --check
```

With the matching fixtures and local services, run these checks from the repository root.

```powershell
$env:PS_URL='http://127.0.0.1:5230/'
npm run model -- verify
npm run test:viewer
npm run test:gallery
node apps/web/test/slimsas-live.mjs
node apps/web/test/builder-live.mjs
npm run test:pack
```

For a standalone snapshot run `npm run build:public` followed by `npm run test:public` with `PS_ALL=1`. Verify subdirectory hosting, offline reload, markings, microscopy, switching and assembly. Check that private materials remain local. Compare the full atlas GLB and compact assembly mesh. Check decoding under the public content policy, coverage warnings, conflicts, undo, share and export. After a board swap recheck socket, BIOS, memory, drives, shared lanes and mounting. Record any unverified mechanical, electrical or thermal limits.
