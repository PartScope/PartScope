# Graphics cards

**English** · [简体中文](gpu.zh-CN.md)

For liquid cooling use the [mounting review](mounting.md) and [routing guide](wiring.md). Record the exact edition, including OC status. Compare complete length, height, thickness and fractional slot envelope with the physical PCB. Identify short boards, tail cutouts, blow-through sections, daughterboards and detached I/O. Register both faces with mounting holes and the edge connector. Rectify perspective before placing repeated packages. Check alignment from above and at a grazing angle.

## PCB and interfaces

1. Build the actual PCB thickness, usually a measured 1.6 or 2 mm in the reference models. Include the outline, solder mask, legends, full-depth fastener holes, four core holes and modular board joints. Keep both sides of the edge connector consistent.
2. Match the library revision. Check `local.standard-pcie-x16@1.0.0` and `local.standard-pcie-x16-cem4@1.0.0` against the required standard. For split boards check `local.standard-j3-main-4x30@1.0.0` and `local.standard-j3-pcie-4x30@1.0.0` as a pair. Verify the key, contact count, bevel, latch and slot datum.
3. Identify the exact GPU package and die. Stock candidates include `local.standard-gb202-870-face@1.0.0`, `gb203-400-face`, `ad103-301` and `carrier202/203`. Model the substrate, exposed silicon, protective frame and surrounding passives separately. Link DieLens regions to the correct die revision.
4. Verify GDDR generation, part, count and placement on each face. Check `local.standard-gddr7-fbga266@1.0.0` or `local.standard-micron-d8bzf@1.0.0` where appropriate. Rebuild readable markings. Check VRM controller, phase rows, power stages, chokes, capacitors and thermal contact. Match real orientation and offset for every row.
5. Confirm side, tail or angled power entry. Check covered, open or FE variants of `local.standard-power-12v2x6-covered@1.0.0`, the older `local.standard-power-12vhpwr@1.0.0` or measured eight-pin alternatives. Verify sense contacts, latch and plug clearance.
6. Match the real DP and HDMI order. Check `local.standard-dp20-receptacle`, the 90° stamped bracket, L tab, lower tongues, vent and individual openings. Count bracket spaces separately from the cooling envelope. Test that a two-slot bracket starting in slot 2 retains covers 1 and 4.

## Cooling and enclosure

For air cooling, build the nickel-plated base or vapor chamber, pads for core, memory and regulators, swept pipes, fin pitch and exhaust openings. For liquid cooling, inspect the copper microchannels, lid material, seals, trim, documented fittings and radiator ports. Register both hose ends. A separate radiator assembly follows its own case mount. Test independent fan replacement.

Build frames, hubs, swept blades, pads, supports and leads. Verify handedness and any rear rotor. Use matching `local.standard-fan-nf-a12x25-*` stock where applicable. Check slow rotation in both the atlas and a build. Model shroud walls, intake and edge radii. Separate illuminated zones. Include the brushed or stamped backplate, cutouts, lettering and any X-bracket with spring screws.

## Explode and inspect

Anchor the assembled PCB and I/O bracket. Move pads, cooler, fans and shroud outward on +Z in layers. Move rear pads, plate and retaining bracket toward −Z. Keep packages on the right face. Confirm the closed assembly has no artificial gaps.

Capture the front, back, I/O end, top power edge, complete explosion and die or memory detail. Compare silhouettes, terminal seating, component grids, both gold faces, blade rotation and markings. Verify interactive die regions and label all `inferred` internals.

For a swappable bracket, author separate full-height and low-profile meshes at the same PCIe tip. Declare exclusive `full` and `low` options in `rig.info.modules`. Key the measured hold-downs in `rig.info.rearPlates` by the same IDs and keep the stock `rearPlate` for existing readers. Swap in the atlas without moving display connectors. Verify that the builder uses the GPU receiver independently of the front expansion bank. Test both detail levels, the fastener holes, connector openings and a missing plate.
