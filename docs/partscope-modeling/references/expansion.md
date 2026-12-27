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
