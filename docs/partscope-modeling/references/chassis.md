# Chassis and full-system assembly

**English** · [简体中文](chassis.zh-CN.md)

Use [adjustable mounts](mounting.md) and [wiring evidence](wiring.md) for the same revision. Collect a manual, dimension drawing, independent builds, panel removal and internal views. Identify the region, finish, bundled hardware, special edition and optional kits. Compare the closed case with a bare frame. Register known hole pitch and reference planes from multiple angles. Record the source, view, uncertainty and basis of each measurement.

## Build serviceable assemblies

| Group | Geometry and checks |
| --- | --- |
| Frame and covers | Follow the beams through occlusions. Build true cross-sections, locks, feet, seams, folds, glazing, filters, clips and gaps. Check both sides of a closed opaque panel. Model holes through the material. |
| Tray | Register standoffs, screw faces, rear I/O, access behind the socket, cable openings, tie points, depth to panel and removable rails. Test [rear connectors](../../rear-connectors.md) separately. |
| PCIe | Model covers one by one, retention screws, tabs and rails. Direct mounting uses both the slot and rear plane. For a riser, model each socket, restraint and flexible link. Check length, thickness, height, plug and cable space separately. |
| PSU | Include mount orientations, cutouts, indexing, intake, module plugs, rear AC inlet, insulator, terminals, extension and strain relief. Separate loose and installed cable poses. |
| Cooling and storage | Model trays, fan rails, slots, fasteners, guards, filter, hose clearance, cages and rear cabling. Check the fan and radiator stack including end tanks against the board, PSU and GPU. |
| Front panel | Show buttons, clips, wiring, indicators, audio and USB. Separate included and optional leads. Match finish, grain and documented markings. |

Use a stable owner ID, description, attachment, motion and evidence for each serviceable part. Fasteners, controls and cable endpoints follow their physical parent. Test assembled, exploded, open-panel and bare-frame reset. The base case includes only factory parts.

## Register in the builder

Category `chassis`. Use millimeters for assembly and meters for GLB. Prefer rear −X, front +X, top +Y, component side +Z. Declare the basis for rotated, horizontal and sandwich layouts. Use the final export center. `ps-kit.finish` may recenter after adding protrusions. Never scale hardware to make it fit.

Generate `chassis.json` alongside the GLB using the same inputs. `tools/ps/chassis.mjs` reads this contract. Identify each physical mounting face and owner. Put dimension-only options into labeled envelopes.

| Field | Meaning |
| --- | --- |
| `version, revision, layout` | Numeric version 1, manufacturer revision, `direct` or `riser`. Direct placement needs registered datums. Riser trials need both endpoints and mounting rules. |
| `size, center` | Nominal length, height and width, then nominal body center in final GLB space in mm. Convert from the BOM's top-left origin. |
| `formats, maxW, maxH, maxAir` | Board formats, optional PCB width and height, air cooler height. Check overhang and board underside independently. |
| `maxGpu, gpuH, gpuD, gpuSupport` | Maximum length, height, thickness and explicitly supported cards. Record any slot-count approximation. Reserve kit-dependent limits for that configuration. |
| `power, maxPsu, psuLengthBasis` | PSU formats and length. Mark the basis `published`, `measured` or `reference`. A form factor alone gives only a reference. |
| `fanSizes, fanPos, topRad, sideRad` | Frame sizes, notes, maximum top size or zero, side sizes. Record real radiator extents separately. |
| `mounts.board` | `at` is the top left of the component face. Each `holes[]` entry is a standoff bearing center. Add the actual board thickness for Z. Record `trayZ`, `io.min/max` and tray `owner`. Use all matching holes, including four on Mini-ITX. |
| `mounts.gpu` | `at` is the rear, board-side origin at the start of card thickness. Length is +X, thickness −Y and height +Z. Store `slots` and retention `owner`. Cross-check the PEG slot. |
| `mounts.psu` | Center `at` on the AC face. Unit vector `into` points inside, `across` is the orthogonal width axis. Set `owner` to the supporting mount. |
| `mounts.fans[]` | Each physical site needs `id, label, owner, size, pitch, at, into`. Use four-hole centers. Check alternate pitches, mutually exclusive holes, pads, frame depth and leads. |
| `groups` | Provide `open, frame, top, front, back, bottom, sideBracket, rearBracket, power, looseCable` by ID. Put parents first. Give complete hide lists for open and frame. Side fans follow their bracket. Disable loose inlet leads after seating the PSU. |
| `manual, desc, notes` | Manual link, layout and limits. List estimated hardware, openings and guide paths. |

## Compare and test

Inspect front, rear, oblique, underside, bare frame and rear bracket macro under studio lighting. Check hole walls, seams, fasteners, surface grain and highlights against the same views of the case. Probe the export with sections and rays through posts, panel holes, slots and fan rails. Check screw tails, tools, plug insertion and closure.

Run `tools/ps-rig.mjs` with the exported build. Change the board, PSU, fans, GPU, drives and radiator orientation. Compare a valid assembly and a conflicting one. Confirm free covers stay installed, the correct covers come off and undo restores both. Recheck the installer, atlas, trial and builder on the same revision.

Deliver `product.glb`, `product.json`, `chassis.json`, the reproducible script, registered references and `review.md`. Keep the source inventory private where required. Report used space, limit, signed margin, affected components and corrective action for each conflict. Separate passed, review, conflicting and unplaced results. Missing registration prevents automatic placement even when a preview is available.
