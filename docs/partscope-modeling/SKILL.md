---
name: partscope-modeling
description: Create, update and validate an interactive PartScope hardware model, including source evidence, precise geometry, assembly registration, and a public model pull request. Use for hardware modeling, model corrections and fit checks.
---

# Model PC hardware in PartScope

Before modeling and release, read the [visual review checklist](references/visual-review.md). Apply common, category, included module and defect checks. Overview sheets are an initial screen only. For new and revised models provide matched references, details and independent review in the local proof/visual.json for the final export.

**English** · [简体中文](SKILL.zh-CN.md)

## Search completed products before making parts

List included fans, radiators, brackets and daughterboards by exact SKU and aliases. In `apps/workshop`, browse `node tools/ps-products.mjs --category fan`, then narrow down with `node tools/ps-products.mjs Mighty40 --hash`. Set `--library` for another installation or `--repo` for a Models checkout's `models` directory. Try shorter names and check unfinished stations before searching connectors with `node tools/ps-stock.mjs search KEYWORD`.

Check the side elevation as well as the top view for each I/O panel. Measure any rake from a dimensioned view or an orthogonal reference, mark inferred angles as estimates and align cutouts, sockets, buttons, PCB and cable exits to the same plane. Probe each opening along its insertion axis.

For AM5, check a closed, populated socket in section. Verify both pressure tongues land on the lower IHS shoulders while the cooler clears the frame and the contacts remain seated. Use the package contact plane as Z zero. Record a measured shoulder as `info.ihsShoulder = { z, slope }` at |X| = 17.75 mm with slope dZ/d|X|. Mark a board with modeled tongues `info.rules.frame.integralTabs = true` to avoid duplicate installed geometry. Verify both the full and lightweight assemblies.

Record candidates and reuse decisions in `plan.md`. Verify the revision, appearance, mounting holes, leads and rights. Pin the product ID, version, decoded GLB SHA-256, credits and matching assembly and viewer data. Keep draft measurements separate. Coordinate with an active author for pending work. Share the geometry between repeated instances and transform each instance's owners, rotor, lead exit and mounting frame separately. Model only verified differences, preserve replacement options and check spin, clearance and duplicate geometry in the assembly. For example, look up Mighty40 F220 twice in front and V180 once in back for HAF II 500.

## Identify the revision

Record the exact SKU, revision, finish, region, options and scale. Cite manual pages, photographs of the matching revision and timestamps in build videos. Resolve installation questions with a second source. Distinguish measured, manufacturer-specified, observed and inferred data. Keep contradictions. A guessed hole, pin, chip or cable route must remain labeled as an estimate.

Use the [workshop commands](references/commands.md) in an isolated workspace or unpack a model from [PartScope Models](https://github.com/PartScope/PartScope-Models). Preserve previous versions, parameters and reproduction steps. Keep private photos, footage, marks, PCB files and serial numbers local. Treat example paths, station numbers and dimensions as samples.

## Choose the right guide

Start with [materials, geometry and interaction](references/materials-and-ux.md).

| Components | Critical checks |
| --- | --- |
| [Motherboard](references/board.md) · [CPU](references/cpu.md) · [RAM](references/ram.md) | Board edges, holes, I/O, socket, keys, pins and installed clearance |
| [GPU](references/gpu.md) · [Expansion cards](references/expansion.md) | PCB, card edge center, rear bracket, cooling, power and fans |
| [SSD](references/ssd.md) · [Drive cages](references/expansion.md) | Format, locating holes, tray, backplane, latch and insertion |
| [Case](references/chassis.md) · [PSU](references/psu.md) | Datums, moving frames, panels, cable cutouts, ties and plugs |
| [Fans](references/fan.md) · [CPU cooling](references/cooler.md) | Rotors, airflow, mounting faces, fan swaps, radiators and hoses |

## Build and verify

1. Register dimensions in millimeters. Define local axes using hole patterns, slots, PCB and mating planes. Check pitch, lips, keys and insertion direction against matching standard parts before adding detail.
2. Build solid geometry for outlines, disassembly and collisions. Split normals at hard transitions between faces, chamfers and hole walls. Check winding, negative scales, duplicate surfaces and degenerate triangles. Extrude licensed vector outlines for metal marks, including counters and small bevels. Inspect coated surfaces, blades, PCB and reflections in grazing light and rotation.
3. Reuse standard hardware, finish variants and motion interfaces. Separate swappable fans, moving rotors, clips and brackets. Keep mounting datums across colors. Compare full and lightweight meshes for openings, dimensions, moving groups and visible parts.
4. For frames, cases, fans or liquid cooling, use [mounting](references/mounting.md) and [routing](references/wiring.md). Provide movement limits, solid obstructions, allowed channels and supporting evidence. Let the solver evaluate each build. Test several boards, card thicknesses, radiators and PSU positions, including a known collision.
5. Check all six sides, details, labels, exploded view, rear view, colors and options. In the builder read back the same version and test installation, removal, occupied slots, rotation, wiring and share-link restoration. Identify missing data.
6. Follow the [package specification](../model-packages.md) and [contribution guide](https://github.com/PartScope/PartScope-Models/blob/main/CONTRIBUTING.md). Submit editable sources, evidence links, credits, license, changes and test results. Keep nonredistributable reference material local.
