# Adjustable hardware and mounting

**English** · [简体中文](mounting.zh-CN.md)

Use the [wiring guide](wiring.md) for leads, hoses and closing the rear panel. When parts do not align, check the source geometry, mounting data, solver and displayed transforms independently.

## Recover the assembly sequence

Identify the exact revision, orientation, included hardware and options. Record manual pages and timestamps before removal, as the part lifts off, from the rear, after reversing it and after reassembly. A related product may clarify the motion. Verify dimensions, thread, finish and accessories for the actual revision.

Test competing explanations. Could a pair of short bars be one continuous rail hidden behind a panel? Does a cover sit on top of the lip or inside it? Can a slotted rail move continuously? Track the same fasteners, seams, pitches, folds and end nuts from both sides. Use known pitch and mechanical drawings to correct perspective. Record chamfers, radii, separate corners, contact planes and protrusions. Distinguish specifications, photo registration and model measurements.

For each removable assembly record its parent, insertion side, locating feature, clamp, release sequence and swept space. Rehearse insertion, tool access and closure.

## Review fit discrepancies

1. **Reproduce the reported build.** Save the original selection, part IDs, revisions, mounting face, hole set, orientation and spacers. Measure hole offsets, gaps or penetration from a shared datum. Record the axis, distance in mm and uncertainty. Rule out artifacts from an exploded view, display transforms, simplified collision geometry or the solver.
2. **Find matching build footage first.** Check the case, accessory and mounting method, including revisions, reversed parts, alternate holes, standoffs and modifications. Watch insertion, front and rear fastening, final seating and panel closure. Record the URL, time range, visible features and occlusions. A finished build, related model or modified assembly can only establish what is visible. For hidden fasteners, seek another angle, a matching manual, dimensioned drawings or direct measurements. Avoid reading precise hole spacing from perspective footage alone.
3. **Isolate the cause.** Compare matched views and sections of the export. Change one condition at a time.

| Evidence | Action |
| --- | --- |
| The datums agree but hole spacing, thickness or profile differs from the measured revision. | Correct the model geometry and retest layouts that reuse the part. |
| Dimensions agree but the build uses another mounting face, hole set, orientation, spacer or installation sequence. | Correct the mounting data or assembly steps. Preserve verified geometry. |
| The intended installation still encounters a physical obstruction confirmed by a matching build or dimensions beyond measurement uncertainty. | Record the two parts, blocked step, affected configuration and viable alternatives. Limit incompatibility claims to the confirmed combination. |
| Only the model collides, the key feature is hidden, the deviation lies within uncertainty or sources disagree. | Record what remains open, sources checked and missing views or dimensions. Do not move holes, shrink parts, relax tolerances or declare incompatibility on a guess. |

4. **Retest the original configuration.** Check neighbors, fasteners, insertion and closure in both the final export and the lightweight builder model. Keep matched reference and before/after views, measured changes and an adjacent setting or a blocked case. Success with a substitute only establishes that alternative. Keep layouts with unresolved critical fits in preview and list verified configurations separately.

## Encode physical relationships

| Assembly | Model data and behavior |
| --- | --- |
| Frame | Record beam section, end locks, overlap, supports, stops, panel groups and solid IDs. Trace both ends. Load-bearing rails stay when covers come off. |
| Adjustable mount | Store a fixed frame, local axes, hole groups or travel, pivot, moving parts, fasteners, sequence, occupied space and exclusions. Separate sliding, indexing, flipping and swapping layers. Move endpoints and washers with the correct parent. |
| Block, card and radiator | Attach the block to the socket and the card to PCIe. Register an independent radiator plane, long axis, inward normal, all holes, tanks, fittings, guards and fan stack. Transform its subtree and solve hoses from new endpoints. If a mount or subtree is missing, show the unplaced part and reason. |
| Fans | Per instance record pitch, front and rear depth, pads, guard, flow, pivot, rotation and lead. Track stock, optional, radiator and replacement fans independently. Recheck alternative holes sharing the same space. |
| Flexible parts | Seat rigid connectors first. Record allowable swivel, exit axes, diameter, length, straight ends and bend angle per arc length. Derive minimum radius with consistent units. A bend adjustment cannot fix a rigid elbow hitting memory. |

Generate `chassis.json` and `rig.json` from the work order. Use the final millimeter coordinates and validate orthogonal axes and rotation signs. Use nominal compatibility for filtering only. Keep unsupported motion in the evidence record and describe it explicitly.

## Challenge each fit

1. Project every mount onto the same plane. Shrink holes and slots by the shank radius. Take the union of candidates for each hole and intersect the results across the entire array. Keep disconnected intervals and require distinct fasteners. Test both directions, limits and outer envelopes.
2. Probe the exported GLB along and around each shaft. Check layer order, bearing annulus, support width, screw tails and lid clearance. Subtract the clamped stack from under-head length to determine insertion. Check tubes, PCB and opposing screws. Record unknown threads or lengths.
3. Screen by envelopes, then inspect critical triangles and nearest points. Separate intended contact, penetration, missing evidence and conservative warnings. Test travel and endpoints, including full rotation or justified samples. Preserve names, holes and pivots in the assembly mesh. Isolate shared index buffers before reordering triangles.
4. Recompute rigid parts and all flexible connections after a rail, radiator, DIMM, fan or GPU change. Compare full and reduced meshes. Test removal, replacement, mixed parts, undo and restoring a share link. Inspect exposed edges under moving light. Compare two slow-spin frames for every axis. Hubs turn with rotors while stators and frames stay fixed.

Save scripts, part IDs, source frames, matched views, the minimum gap and its two owners. Include a fitting build and an explained failure for the same case. Preserve earlier confirmed results and identify remaining estimates.

## Worked example · MasterFrame 400

Panel removal reveals the ends of two apparently short horizontal rails. Follow their locks to the octagonal aluminum frame, separate vertical brackets and track all three outer covers. Pages 21 and 23 of the related manual show releasing the upper rails, attaching them to a radiator and reinstalling the unit. Even with every hole aligned, reversing the tank can put it against a lock screw. Recheck rail spacing and cover clearance after a fan-size change.

Replay the [Gold build](https://www.bilibili.com/video/BV1knjR6NEap/?t=93), [panel removal](https://www.bilibili.com/video/BV1DwSyBYETE/?t=188), [bracket reversal](https://www.bilibili.com/video/BV1DwSyBYETE/?t=387), [front mount](https://www.bilibili.com/video/BV1DwSyBYETE/?t=423) and [top mount](https://www.bilibili.com/video/BV1DwSyBYETE/?t=444). Repeat the investigation for each case revision.
