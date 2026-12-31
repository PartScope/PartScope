---
name: partscope-modeling
description: Create, update and validate an interactive PartScope hardware model, including source evidence, precise geometry, assembly registration, and a public model pull request. Use for hardware modeling, model corrections and fit checks.
---

# Model PC hardware in PartScope

Before modeling and release, read the [visual review checklist](references/visual-review.md). Apply common, category, included module and defect checks. Overview sheets are an initial screen only. For new and revised models provide matched references, details and independent review in the local proof/visual.json for the final export.

For unexpected gaps, misaligned holes, unsupported parts, overlaps or disagreements between a real build and the solver, follow the [fit discrepancy review](references/mounting.md#review-fit-discrepancies). Look first for footage of the **same case, same accessory and same mounting method**. Check how the parts locate, fasten and clear the closed panels before assigning a cause.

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

## PCIe slot surveys and removable parts

Survey every front and rear PCIe socket, including chipset slots. Enter each seat in `rig.json` under `info.rules.frame.seats[id].at` and its survey in `info.expansionSlots`. A board with no sockets needs `noExpansionSlots` and a reason in `slotEvidence`.

- Separate wired `lanes`, physical `mechanical` width and `gen`. Record CPU dependencies, lane splits, M.2 exclusions and reduced link modes. Apply the same insertion test to GPUs and add-in cards. A full-length slot wired for ×4 can take an ×16 edge.
- Verify `open` with an end-on photo of the actual revision and a GLB section. Measure usable edge length from the leading end of the fingers along the slot to the first fixed obstruction. Record `maxLength` in mm for open slots and null for closed ones. Record the largest tested edge width in `maxEdge`. Check the insertion sweep and seated position against batteries, M.2 sockets, cooling bases, network modules, inductors, locks and solder joints. Check the card body separately.
- List removable trim, attached screws and pads by owner ID in `removableParts`. List permanent obstacles in `fixedBlockers`. Use disjoint arrays, even when empty. Record the manual page, photo angle and clearance measurement in `survey`. Keep these owners independently selectable in both exports. On insertion remove only the required covers and restore them on removal. Removing a cover must preserve any installed drive and all lane exclusions.
- Try short and long cards in each slot and swap the order of two GPUs. Verify slot covers, collisions, adjacent thickness, rear windows, cabling, link speed, bifurcation and saved builds. Regress the complete board library and keep evidence of accepted and blocked placements.

## Build footage, modes and cable routing

Watch an installation or teardown of the same case revision before modeling. Record the URL, type and a precise observation or timestamp in the station's `routing-guide.json` under `videos`. For every layout list the orientation, mounts, replacements, tradeoffs and checks in `modes`. Distinguish factory support, observed modifications and estimates. Check the riser host slot separately from rear window count and profile. Exercise sliding panels, removable racks, two radiators together and any displaced stock fans.

Cover atx, eps, gpu, pcie, sata, sataData, ac, pwm, pump, argb, usb2, usb3, typeE, audio, frontPanel, display, riser, hose and gpu-hose in `routes`. Provide the ordered passages and anchors in `via`, practical instructions in `route` and observed or inferred `basis`. Explain every inapplicable family with `na`. Transfer measured holes, rear channels, straps and keepouts to the solver. Run `node tools/ps-wiring.mjs products/<station> --guide`. Regress every case and layout, separating missing ports, disconnected lines, conductor length overruns, visible crossings, intersections and unknowns. Keep front, rear and connector close-ups.

## Raised badges and lettering

Check the mounting surface of each separate stroke, emblem, diffuser and hub badge. Record the supporting part and the contact geometry in the marks review. Derive each base from the local shell surface, including slopes, steps and bevels. Join contrasting finishes along a shared boundary. A carrier, standoff or adhesive layer needs visible evidence or an explicit estimate. Preserve cutouts and airflow.

Save a frontal comparison and grazing close-ups from both ends. Check each disconnected island against the exported support triangles in the full model and the installed asset. Report unsupported islands, maximum gap and any penetration, with the numerical tolerance. Test the installed, exploded and spinning states as applicable. Reject floating strokes and unsupported stacked layers even if the front view looks correct.

## Fan and radiator depth

Record the complete envelope in `thickness` and `stackDepth`. Register `padDepth` on each fan and each stock radiator fan in millimetres. It is the combined axial protrusion of compressible pads or seals beyond rigid contacts on both sides. A flush insert contributes zero. Measure from the actual frame, sleeves and hard bosses. Keep screw heads, grilles, reservoirs and spacers in the clearance budget. Never add the depth of fans arranged side by side. Check the thickest mounted station with original, mixed and replacement fans. Verify the boundary with pads shown and removed, and record the uncompressed specification separately.


## Factory fan hubs and prewired leads

Trace every included fan from the motor to its connector in same-revision rear build footage. Record the source, timestamp, factory state and optional kits. Distinguish direct headers, passive chains and a powered hub. A hub badge or an ARGB controller alone does not establish PWM support.

- For a powered PWM hub register `fanHub`, all keyed ports with position, axis, up, occupancy, tach and documented current limits, one `control` return to a real motherboard header and a `power` SATA inlet. Record lighting separately. Keep the SATA pigtail visible when stowing demonstration leads. Leave unverified limits unknown.
- Use `ports[].slots` for preferences. Bind each prewired fan with `ports[].factory` containing its unique `slot`, `source`, `grade` (observed or inferred) and `via` waypoints in installed case millimetres. Match both plug tangents after straight sections. Register the captive segment as `lead.fixed` up to `lead.at`. Keep the PSU cable bend volume and occupied trays explicit.
- Inspect both sides in the shipped viewer, with and without the radiator, fan swaps, disconnection, hub movement and blocked passages. Verify keyed seating and sweep full wire diameters through grommets, straps, hinges, tray walls and the top rail. Reuse a factory path only when the installed geometry, bends, length and neighbouring wires permit it. Prove a single board return and independent SATA power, release empty ports and report failed and unverified links separately.

## DIMM registration

Cross-check board and module against the memory modeling guide. Register the seated PCB edge and polarity with `at`, `axis` and `edgeTurn`. Measure the pad gap and mechanical notch independently. Check every substrate layer against the key and retain views of both latches and adjacent populated slots in full and compact geometry.

## Catalogue and comparison

Check the [category requirements](../catalog-fields.zh-CN.md) and [field definitions](../../packages/fit/src/catalog-fields.js) before publishing. Supply measured assembly data and evidence for every required value. Keep extra specifications grouped and link each row to its part where available. Compare at least two models from the same category, checking that units, optional rows and links align. Keep unknown values distinct from zero.
