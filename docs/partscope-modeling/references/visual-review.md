# Visual review by product category

## Evidence and decision

1. Read Common and the relevant class before drafting. Add the checks for included fans, radiators, screens, cages and cards. A reused asset may cite the exact revision's evidence. Recheck each instance for orientation, position, connections and occlusion. Define checks before adding a category. Turn each reported defect into a regression with matching before, reference, after and opposite views.
2. Locate every distinct feature in a same-revision source and the final export. Record source page or time, owner, view, state, deviation and decision. Find extra side or teardown evidence when missing. Keep unresolved silhouettes, marks or critical mechanics in preview. Explain the bounds and effects of inferred hidden details. Use N/A only for a verified absence.
3. Six orthographic and four oblique views establish the overall shape. Add identifiable local comparisons for each task. Use face-on for proportion, grazing views for relief, disassembly for the reverse and sections for thickness. For disputed details supply two independent angles or one angle plus a section. Aim for at least 320 px on the long side of the local subject. Match perspective, focal length, exposure, crop and assembly state. Reject duplicates, single-sided renders and unreadable tiles. Keep full resolution originals. Review regional sheets one or two at a time and open details at native resolution.
4. Check the final full and lightweight assets again after baking, merging, compression or revision. Inspect solids for open seams, inverted normals, degeneracy and non-manifold edges, accounting for intentional films. Register a same-revision bare PCB, holes and both face exclusions before placing parts. Run `node tools/ps-pcb.mjs path/product.json` against the exported parts, pads and fastener paths as well as the board.
5. Reject missing surfaces, floating geometry, obstructed holes, incorrect profiles or marks, misaligned plugs, wrong blanks and missing states. Recheck neighbors, the opposite side, explosion and installation after repairs. An independent reviewer opens the evidence and records differences and limitations. Automation checks record completeness only. Keep evidence and source photographs local.

## Workshop procedure

From `apps/workshop` run `node tools/ps-visual.mjs path/product.json --init` on the final GLB to create `proof/visual.json`. Extend checks with distinct keys for options, subassemblies, layouts and reported defects. Record status (pass, fail, na), source locator, observation (difference or reason for absence) and images (station-relative paths, including a current render). Set reviewer after independent review. Archive the old file and initialize again after geometry changes. The command refuses overwrite. Run without --init to verify. New fixed stations and migrated stations require a complete record for release. Previews stay available. Migrate legacy stations before revising them.

Keep a distinct detail image for every applicable product region. Overviews may be shared. Renaming identical images adds no evidence. At least one product region must apply. For crossing braces, trace each member through the junction. Use a reverse view or a section to distinguish openings, fillets and blind recesses. Check the rear roof folds, crossmember, fasteners, panel joints and stamped screw seats. Count perforations separately for each zone. For pump accessories, verify the supplied parts, removal path, default cover, detached parts, installed option, rotation and wiring in a build.

## All products · common

- `identity` Match SKU, revision, finish and included parts. Mark differences from siblings and unknown areas on each face.
- `silhouette` Register six orthographic sides for scale, spacing and contour. Check thickness, joints and bevels from four opposing corners.
- `section` Expose mating faces and internal returns. Section the load path. Check backfaces, missing walls, overlaps, floating parts and flicker.
- `finish` Compare neutral diffuse and opposing raking light for roughness, brushing, transmission and reflections. Inspect perforations for parallax.
- `marks` Inspect both sides of every mark for orientation, contour, relief and recess. Reconstruct graphic logos as shapes. Reject font substitutes.
- `atlas` In the atlas check the exported default, rear, inside, exploded start/middle/end, picks, variants and moving states.
- `assembly` Compare builder and full model at the same angle. Record a fit and a boundary or rejection, removal, connections and share restoration.
  For a [fit discrepancy](mounting.md#review-fit-discrepancies), use `assembly` or a separate check. In `source`, record the footage URL, timestamps and revision match, or the search scope and alternative evidence if the view is missing. In `observation`, separate visible facts, model measurements and inferences. Include the cause, before/after values and remaining gaps. Attach matched views and retest images in `images`. The reviewer checks the cited footage or same-revision measurements. Mark unresolved critical fits `fail` with the missing evidence noted. Never skip them with `na`.

## Case · chassis

- `nose` Compare front, high, low and both grazing angles. Cut at top, middle, bottom and each break. Measure rim, shoulders, rib taper, bridges, openings and mesh relief.
- `filter` Peel off fascia, mesh, filter and fans. Check backing ribs, catches, magnets, tracks, spacing and intake visibility.
- `left` Inspect both faces and edges of the display side. Verify frit, transmission, notches, returns, catches and hinges.
- `right` Independently check the cable side for pressing, vents, sound liners, tabs, releases and closed depth.
- `badges` Match separate close-ups and sections of both side badges, front emblem and model tags. Check substrate, edge cutout, layers, stand-off, orientation and sheen.
- `roof` Inspect roof on and off, folded steps, vents, filter, retainers, radiator rails, slots and front seam.
- `io` Inspect I/O from above, in true profile and along each insertion axis. Check rake, cutouts, travel, LEDs, depth, bracket, PCB, tails and plug access.
- `rear` Check rear inside and out for I/O lip, fan slots, each PCIe blank, lock, vertical cage, PSU flange and screws.
- `floor` Inspect underside for feet, ground gap, vents, filter travel, bottom fasteners and folded returns.
- `tray` Remove both sides. Match tray contour, rear connector cutouts, posts, bores, cooler access, partitions and grommets.
- `cables` Inspect empty and wired rear. Check tie points, channels, hubs, every stock fan and front lead, pass-throughs and panel clearance.
- `frames` Strip to the frame. Trace closed beams, fasteners and loads. Verify PSU frame, cages, optical bays, GPU braces and reversible parts.
- `cooling` Verify stock fan SKU, airflow, mounts, light, slow spin and sweep. Check thick radiator against RAM, VRM and PSU.
- `modes` For every layout capture empty, populated and closed states. Check posts, rear window, riser, actual blanks removed, access and cable bends.
  - Check the manual for board-width adjustments before fitting a wide board. For a continuous 1:1 slide, declare `boardSlides[]` with `id`, `label`, `owners`, `baseWidth`, unit `axis`, positive `travel` (mm) and `source`. Register only linked moving parts, split keepouts around actual openings and leave the fixed rail on the tray. Check the default, intermediate and end positions, then change back to a narrow board. Verify board components, lock engagement, GPU support, wiring windows and plug access at each position. Document inferred travel separately. Do not approximate discrete stops with a continuous slide.
  - Limit each riser position with `maxGpu` and `gpuD` when clearances differ. Only flexible host ends with evidence of travel can use `host.follow = {ids, axis, min, max}`. Test both PEG rows, perpendicular error and travel limits. Check cable slack and rear covers separately.
  - With all cables enabled, measure the entire outside of each hose against each installed fan including its frame and swept blades. Replacing a display wire leaves the rotor installed. Verify removal, replacement and reinstallation in a populated build.

## Motherboard · board

- `pcb` Register bare PCB both sides. Mark every bore, annulus, head, tool and exclusion region. Inspect components, pins, print and edges.
- `socket` Inspect open, empty, populated and locked socket, pin field, key, hinge, tongues, backplate and cooler section.
- `armor` Remove each shield, sink and display. Inspect ends, underside, pads and supports. Trace each attachment to PCB.
- `headers` Check rear ports individually and verify EPS, ATX, USB, fan and rear header keys, tilt, latch and access.
- `slots` Test DIMM, M.2, PCIe and daughterboard on both sides empty, full and at length limits. Verify clips, ordinals, lids and brackets.

## Processor · cpu

- `lid` Check lid ledges, chamfers, notches, plating, index, etch and substrate edges.
- `lands` Match pin or land regions, vacancies, keys and rear capacitors. Register A1 on both sides.
- `stack` Section package, verify die evidence, clamping points, socket fit and cooler contact.

## Graphics card · gpu

- `pcb` Check bare PCB both sides against teardown for all hole exclusions, die, memory orientation, power rows, vias, pads and backplate contact.
- `shroud` Section shroud facets, fan wells, tail vents, side mark, backplate and frame. Inspect inner faces and supports.
- `cooling` Check fins, cold plate, pipes, pads and rotor airflow or fittings, both hoses, radiator and screen states.
- `bracket` Match edge fingers, bracket tongue, screw tabs, all display ports and occupied rows in rear window.
- `power` Check latch, tilted mating axis, straight and angled plug envelopes, exit and closed-panel space in profile and along socket axis.

## Memory · ram

- `module` Verify bare faces, chips, PMIC, keyed fingers, end notches and board thickness.
- `spreaders` Check spreader insides, pads, diffuser, top marks, label direction and attachment.
- `population` Test one and adjacent full slots for latch, cooler clearance, lighting and orientation.

## Storage drive · ssd

- `drive` Inspect both faces, packages, controller, label, enclosure ends, sink and actual populated thickness.
- `key` Verify connector end, key, polarisation, fixing notch, thread and mounting length.
- `bay` Inspect insertion, seating, locking and removal with carrier, lid, pads and adjacent drives.

## Fan · fan

- `blade` Inspect blade handedness, twist, tips, hub and ring. Check full swept volume and stator clearance.
- `frame` Match corner pads, bores, struts, bearing, side links, LEDs, lead root and plug.
- `spin` Record two timed frames from a specified face. Compare leading edge, airflow arrow, reverse blades and installed spin.

## Power supply · psu

- `shell` Check shell folds, joins, intake and exhaust mesh, label, countersinks and mounting holes.
- `ports` Inspect every modular port for pins, key, latch, mark and tilt. Verify AC inlet, switch and harness.
- `fan` Inspect stock rotor through and without grille, supports, blades and slow spin. Test intake when inverted.
- `seat` Check normal frame, adapter and orientations. Plug in leads near fans and cages.

## CPU cooler · cooler

- `base` Inspect base, contact, brackets, posts and backplate. Section clamped CPU and nearby clearances.
- `sink` Inspect air fins, pipe bends, top and clips or pump cover, tanks, both hoses and fittings.
- `options` Test orientations, stock and replacement fans, leads, spin, hose sag, lighting, display and RAM, power and panel limits.

## Bay adapter · bay

- `cage` Check doors, latches, indicators, empty tray, internal rails, backplane, airflow and all occupied external bays.
- `ports` Inspect every drive and external socket for key, pin direction, power and cable space.
- `trial` Test each slot, full load, ejection and rejection of incompatible thickness or interface in atlas and builder. Check tray spacing.

## Add-in card · aic

- `pcb` Check bare PCB hole exclusions both sides, fingers, controller, connectors and cooler contact.
- `fit` Verify supported bracket heights, retainers, shell removal, power and exits. Inspect PCIe insertion and occupied slots.
- `trial` For storage slots test empty, single, full and overheight on each side. Verify retention and lid interference in atlas and builder.

## GPU support · support

- `base` Inspect feet, magnets or screws, track and stops. Section the load path to chassis.
- `pad` Inspect pad contact on a structural area at min, max and intermediate settings, clear of blades, holes and leads.
- `display` Inspect screen and rear shell, rotation, power states, USB key and lead clearance.
