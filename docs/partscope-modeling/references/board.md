# Motherboards

**English** · [简体中文](board.zh-CN.md)

Begin with the exact model, regional SKU, revision and firmware range. Get the manual and block diagram, dimension drawings, both PCB faces, real I/O close-ups and views with the heatsinks removed. Keep unpublished CAD, board files and unlicensed images local. Register by mounting holes, rear datum and socket. Record independent measurements and what remains hidden. Verify the width even within one form factor. For example, a 305 × 244 mm ATX board and wider 305 × 277 or 305 × 285 mm boards have different overhangs.

## Board stack and connectors

- **PCB**. Build the actual contour, edge, solder mask, plated through holes, both faces, visible traces, rear SMDs, backplates and protrusions. Probe every mounting hole through the final GLB. Align the I/O shield and main slot in the same coordinate frame. Check [rear connectors](../../rear-connectors.md) on reverse-connector boards.
- **CPU**. Model the insulating insert, independent contact tips, keying, frame, load plate, latch, cover and mounting hardware. Preserve missing contacts and keep openings clear. Count first hits with the cover removed, in a partial explosion and in the assembly mesh. See [processor checks](../../processors.md).
- **Chipset**. Model both PROM21 packages separately where the X670E or X870E board uses them. Include substrates, package surfaces, pads and the actual cooler contact. Locate the PCH on boards that use one. A single SoC without an external chipset keeps a single root.
- **Power**. Register EPS sockets, input capacitors, PWM controller, drivers, power stages, chokes and output capacitors. Match `ps.choke-6x7@1.0.0` only when it fits. Keep fins, heatpipes, pads and armor clear of adjacent slots and mounting screws. Check relative heights beside M.2 and audio covers.
- **Rear I/O**. The shield stands square to the PCB. Cut one real opening per port. Check order, button travel, shields, tongues, contacts, latch springs, lights and legible legends against the actual view. Cover USB-A/C, USB4, Ethernet, PS/2, audio, optical outputs and firmware buttons as fitted. Inside a removable wireless shield include the actual E-key slot, module, RF connections and antenna mounts.
- **Slots**. Include DIMM keys, contacts, reinforcement, latches, full PCIe slot lengths, release links and secondary connectors. Register each DIMM.2 or other vertical module independently. Give every M.2 position its socket, supported screw or latch points, pads and removable covers.
- **Controllers and headers**. Place USB, Ethernet, Wi-Fi, audio, Super I/O, clock, storage, switching and power components from evidence on both faces. Search stock for `ps.fan-4`, `ps.argb-3`, `ps.audio-9`, `ps.front-9`, `ps.usb2-9`, `ps.tpm-11` and suitable passives. Match pin gaps and orientation. Check the actual edition's display, glass, mirror strips, logos and addressable zones under the shared [studio setup](materials-and-ux.md).

## Route and select

Write `board.json` to the `PartScope/BoardUX/1` contract. For every interface record the printed identifier, controller, endpoint, protocol, rate, width, possible modes and physical evidence. Keep logical connectivity separate from undocumented inner-layer traces.

1. Selecting CPU or chipset opens 3D routing with close-up and whole-board I/O options. Selecting a controller, heatsink, power component or port opens its physical detail with a route action.
2. Selecting the storage group lifts the M.2 shields, highlights every socket and overlays supported lengths such as 2242, 2260, 2280 and 22110. Draw each overlay in the actual mounting frame.
3. Show direct CPU paths, chipset cascades and documented memory topology. Distinguish daisy-chain and T-topology. Match line count to lane count and distinguish generations and protocols. For a registered MUX, route through its physical package before branching.
4. If only lane allocation is known, use `allocationOnly: true`, `side: "logic"`, `part: null` and `packages: []`. Cite the manual page and label the unknown location. A sharing rule alone cannot locate a chip.
5. In the interactive topology include separate chipset nodes, controllers, storage, expansion and switches. Recalculate allocation as modes or devices change. Leave inactive endpoints unallocated.

For SlimSAS, populate `edges`, `wires` and `routes.slim` per printed number. Point `targets.slim` to the group. Include direct endpoints in CPU routes. Describe supported protocols with `controls` and `variants`. In SATA mode clear the PCIe width and give each SATA channel a path.

For upright, stacked or rotated SATA connectors, check the actual keyed opening. When the insertion axis alone leaves the long edge ambiguous, specify one `sataAcross` unit vector per entry in `sataNames`, perpendicular to its insertion axis. Select each port separately in the atlas and check the plug and cable in the builder.

In the [ROMED4ID-2T example](https://download.asrock.com/Manual/ROMED4ID-2T.pdf#page=18), G3, G2 and G1 reach ports 1/4, 2/3 and 5/6 respectively. Each PCIe endpoint is Gen 4 ×8. Only SLIM1 and SLIM2 independently switch to eight SATA channels each. The group selects six connectors. M.2, X550 and BMC remain separate. Recheck every mapping for other boards.

## Rear PCIe graphics slots

For a board such as the MS-Terminator B850BKB WIFI, use matching photos of both faces, the manual and installation footage to establish insertion direction, finger tip, bracket plane and locks. Keep separate owners for sockets and covers. Identify each measured or inferred dimension.

- In `rig.json`, an example `info.pegMount` is `{"kind":"rear-direct","along":[1,0,0],"up":[0,-1,0]}`. Point `info.peg`, `board.json`’s `targets.peg` and the single `primary` entry in `expansionSlots` at the same owner. The rear primary and first front slot both use `position: 1` with distinct IDs.
- Measure `info.rules.frame.seats[id].at` in millimeters from the upper left of the PCB component face. X goes right, Y goes down and rear Z is negative. For an upright board, use `board origin + [x,-y,z]`. Direction vectors already use Y up. Keep them perpendicular and derive thickness from `along × up`.
- Seat the GPU on the bare board, then add a front card in a [rear-direct case](chassis.md). Remove each card separately and check both covers. Try the rear board in a conventional case and a front-slot board in the rear layout. Both mismatches must explain why the affected parts remain unplaced.

## Builder and review

Export PCB origin, orientation, primary slot, socket cover, contacts, recommended DIMMs and each drive's insertion direction, width axis, normal, retention points and conflicts. Test rotating the board with a vertical module, a dual-slot card starting in slot 2, replacement hardware and restoration from a shared build.

Capture front, back, square-on rear I/O, oblique material view, uncovered explosion and a distinguishing macro. Check socket tips, chipset count, fitted VRMs, shield alignment, port interiors, mounting access, readable labels and highlights. Exercise routing from the specification row, hotspot, topology and deep link. Verify counters, speed colors, allocation states and M.2 overlays.

## PCIe slot surveys and removable parts

Survey every front and rear PCIe socket, including chipset slots. Enter each seat in `rig.json` under `info.rules.frame.seats[id].at` and its survey in `info.expansionSlots`. A board with no sockets needs `noExpansionSlots` and a reason in `slotEvidence`.

- Separate wired `lanes`, physical `mechanical` width and `gen`. Record CPU dependencies, lane splits, M.2 exclusions and reduced link modes. Apply the same insertion test to GPUs and add-in cards. A full-length slot wired for ×4 can take an ×16 edge.
- Verify `open` with an end-on photo of the actual revision and a GLB section. Measure usable edge length from the leading end of the fingers along the slot to the first fixed obstruction. Record `maxLength` in mm for open slots and null for closed ones. Record the largest tested edge width in `maxEdge`. Check the insertion sweep and seated position against batteries, M.2 sockets, cooling bases, network modules, inductors, locks and solder joints. Check the card body separately.
- List removable trim, attached screws and pads by owner ID in `removableParts`. List permanent obstacles in `fixedBlockers`. Use disjoint arrays, even when empty. Record the manual page, photo angle and clearance measurement in `survey`. Keep these owners independently selectable in both exports. On insertion remove only the required covers and restore them on removal. Removing a cover must preserve any installed drive and all lane exclusions.
- Try short and long cards in each slot and swap the order of two GPUs. Verify slot covers, collisions, adjacent thickness, rear windows, cabling, link speed, bifurcation and saved builds. Regress the complete board library and keep evidence of accepted and blocked placements.
