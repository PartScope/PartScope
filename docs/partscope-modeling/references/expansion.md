# Drive cages and PCIe cards

**English** · [简体中文](expansion.zh-CN.md)

## Optical bay adapters

- Track the case's 5.25-inch bays, the consecutive bays occupied by an adapter and its child trays separately. Register the mounting holes and front fascia. A two-bay cage requires adjacent bays. On replacement or removal, release all parent slots and clear references to their child drives.
- For each tray record protocol, form factor, thickness and the mating planes on the sled and backplane. Check E1.S thickness, U.2 and SAS/SATA connectors, latch travel, airflow and rear cable clearance. Check host protocol support separately.
- Try an empty, partial, full and incompatible load directly in the atlas. Repeat in the builder. Check parent conflicts, device counts and restoring a shared build.

## PCIe cards

Record lane count, edge length, required physical slot length, bracket height, PCB orientation and occupied volume separately. Derive the motherboard datum and case bracket index from the same assembly transform. Remove only occupied covers. A two-slot card starting in slot 2 leaves covers 1 and 4 installed.

Verify the component grid and resolve missing packages. Distinguish prototype housings from production parts. Keep restricted CAD and PCB files local. Flag unverified manufacturing assumptions.

Test direct and riser mounts, sandwich layouts, a neighboring GPU, a short slot, a tight fit and closed panels. Check screws, power and signal routes. Report unknown electrical support separately.

## Removable housings

1. Start with the complete card. Measure both trailing edges from the same bracket plane along `edge.along`. Keep the PCB, edge fingers, fixed connectors, chip contact stack and mounting bracket in place. Record the overall length including the flange separately.
2. In `assembly.json`, put the removed owner IDs, new length, retained owner boxes and a user-facing note in `info.shellOff` (`ids`, `length`, `keepouts`, `note`). Every mesh owner belongs to exactly one group. Remove complete rotors. Use `disabledDrives` for positions that lose their carrier. In `viewer.json`, mirror only `ids`, `length`, `stockLength` and `note` in `scene.shellOff`. Check both the full and fit meshes.
3. Sweep each housing and plate combination independently. Store full-height trials in `boardChecks` and half-height trials in `lowProfileChecks`, on `info` for the stock card and `info.shellOff` for the exposed card. Key each by `board-id@version` and socket ID. An empty `windows` array means blocked. Omit untested pairs. Check the plate return lip against the PCB edge, the retention strip against the flange and the insertion path with the strip removed.
4. Test stock, removed, restored, undo, share and two separate copies of the card. Verify the active rotor count, drive availability, exposed connectors and remaining clearance. Check the first cable bend with the panel shut. List unresolved cooling, power and firmware requirements separately.
