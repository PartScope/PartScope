# CPU coolers

**English** · [简体中文](cooler.zh-CN.md)

Use category `cooler`, type 8 in the atlas and builder. Review [mounting](mounting.md), [fans](fan.md), [chassis](chassis.md) and [materials](materials-and-ux.md). Preserve the cooler revision, mounting kit, board revision and factory fan configuration. Give replacement fans independent identities.

## Identify the configuration

Check orthographic drawings, fan and bracket instructions, board support list, case manual and installed photos. Separate similar variants and updated kits. Record upper or lower fans, projection, airflow, required removals and supported directions. Match fans, screws, washers, clips and four-pin sockets in the shared library by dimensions and version.

Check the cold plate, board holes, rails, DIMMs, rear I/O, VRM, board edge, vertical cards, case beams, detachable brackets, AC inlet, side cover and GPU plug. Record nominal height, solid clearance, insertion travel and bend space individually. Label hidden profiles and unmeasured holes.

## Register the contact plane

Use meters in GLB and millimeters in assembly data. Center the pivot on the cold plate contact face. Verify IHS offset from the front, side and top. Compare heatpipe bends, fin cutouts, copper base, posts and folded returns in every allowed orientation.

- In `rig.json` record `info.size`, `sockets`, `contact`, `offset`, `zones`, `mountTurns` and `orientationUrl`. Turns 0 and 2 mean original and 180° about the plate normal.
- Put board-fixed rails and nuts in `fixedParts`. Move the clamping bridge and cooler with the plate. Define `fanParts`, `clipParts` and `fanCenter`. Add `swapMount` only for documented mounts.
- Limit `fitHidden` to display-only flexible leads and accessories actually removed for that installation. Retain clips, rubber pads, fins, rear frames and expansion cards. Record required removals.
- Supply an `example` with board, CPU, memory and count, boot drive, GPU, PSU, case, cooler, orientation and expansion card state.

## Model each interface

Build the base and plating, pipe bends and sealed ends, fin gaps and returns, supports, bridge, spring screws, insulating washers, rear fasteners, fans and wire clips. Check blade twist, inlet, hub, pads, holes, lead and key. Distinguish plated nickel, brushed or stamped aluminum, spring steel, reinforced plastic and rubber. Preserve thin bends, silhouettes, critical faces, materials, grouping and close-ups in the assembly representation.

For liquid cooling check the pump, cold plate, paired fittings, tubes, hole pitch, tanks and fan stack. Register the radiator independently and declare any unsupported variable routing.

## Compare orientations

Run from `apps/workshop` with a candidate and the active package. Substitute the current order and exported build.

```powershell
node tools/ps-mating.mjs products/23-noctua-nh-c14s/product.json --config build.json --out trial-check.json
node tools/ps-mating.mjs --id nh-c14s --config build.json --out active-check.json
node tools/ps-rig.mjs products/13-formd-t1-reference/product.json --config build.json --out case-check.json
```

The first two commands compare permitted turns and registered rear configurations. Include the board's expansion module. Save intersections and nearest points for each DIMM. The final command checks the selected chassis and surrounding parts. Record package versions, section views, commands and screenshots.

The span of intersecting line segments describes their coordinate range. Measure penetration separately. Report clearances, intersections and real-world uncertainties, including pad compression. Repeat on relevant hardware changes.

Switch orientation, rear panel and expansion card in the builder. Verify fans follow the tower, mounting rails stay on the board, and camera, measurements, export, reload and undo agree. Report manufacturer support and geometric results independently.
