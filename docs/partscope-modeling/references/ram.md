# Memory modules

**English** · [简体中文](ram.zh-CN.md)

Identify the full kit and individual DIMM, color, revision, generation, form factor, capacity, ranks, device width and PCB. Compare product specifications with matching teardown images and available SPD records. Confirm the DRAM vendor and die, PMIC, SPD hub and the CKD on a CUDIMM. Verify package population per side independently. If a limited colorway shares a donor board, document exactly which internals came from that board in `scopeNote`.

## Register both sides

- Verify the mechanical drawing. A reference full-height UDIMM measures 133.35 × 31.25 × 1.27 mm before accessories. Measure the finished height and thickness separately for cooler clearance. Check 288-contact DDR4 and DDR5 desktop modules and 260 or 262-contact SO-DIMMs against their own key positions.
- Search `local.standard-d5-udimm`, `local.mesh-d5-udimm-*`, `local.standard-d4-udimm` or `local.standard-d5-sodimm`. Register both gold faces, bevels, notch, mask, trace edges, cutouts and passives. Inspect each end. Confirm contact alignment in the correct slot.
- Match `local.mesh-fbga-*` packages to the actual dimensions and placement. Use a continuous `mould` finish and separate markings. Match the fitted PMIC, clock driver, flat coils, SPD and thermal components. Useful stock families include `local.mesh-d5-pmic28-*`, `local.mesh-d5-flat-coil-*` and `local.mesh-d5-spd8-*`. Verify codes such as P8911 or RTQ5132 before printing them. Register small capacitors and resistors against the board.
- Build real thermal pads at contact locations. Keep both heatspreaders, adhesive, folds, tabs, reliefs, applied labels and trim separate. Match finish, typeface and weight from each side. Keep back lettering readable. Mirror trim needs moving environment reflections. See [package and finish review](materials-and-ux.md) and [commands](commands.md).

## Continuous light guides

Verify LED positions against an uncovered module or controller data. Distinguish control zones from measured LED count. Match `local.mesh-d5-side-led-*` or `kicad.led-0603@1.0.0` only when appropriate. Model the physical LEDs and an independent crystal, PMMA, glass or frosted guide. Use `emissiveFactor` or `emissiveTexture` with `KHR_materials_emissive_strength` for adjustable output.

Build a continuous strip as a single closed object including top, side faces, returns, bevels and ends. Split only real seams. Share one physical length coordinate and one position table. In material `extras.partscopeDiffuser` record ordered `zones`, normalized `centers`, spread `sigma` and optional original `colors`. Keep the emission texture neutral. Label simulated zones explicitly.

## Review

Hold the board fixed. Separate the front spreader and pad toward +Z, the guide upward along +Y and rear components toward −Z. Check shared seams, movement clearance, package ownership and final seating.

Capture front, rear, top, oblique mirror response, full explosion and a PMIC or DRAM macro. Test off, factory colors, one zone, all colors and animated patterns. Freeze one frame and compare the strip from four angles. Check contact symmetry, keying, assembly height, both markings, donor disclosures and internal materials.

## DIMM seating and polarity

- In the board's `rig.json`, give each slot an `at` and an `axis` under `info.rules.frame.seats[slot]`. Measure in millimetres from the front upper-left corner of the PCB, with X right, Y down and Z out. Place `at` at the midpoint of the module PCB insertion edge when seated on the hard stop. Point `axis` toward the standard module's +X end. A latch can project beyond the stop and shift the centre of the housing.
- Measure the gold pads, the cuts in every board layer and the socket key separately in the exported files. The workshop DDR5 UDIMM fixture has 75 and 69 pads from left to right on its front face at 0.85 mm pitch. Relative to the centre of the 133.35 mm PCB, the pad gap is centred at +2.55 mm and the physical notch at +1.425 mm. The notch is 1.50 mm wide and 3.85 mm deep. Reverse both offsets for an opposite-face build and set `info.edgeTurn` to 2 for a 180° turn about local Y. Use 0 for the standard face. Check each other form factor against its own drawing.
- Test one module, adjacent modules and all slots populated. Repeat after board rotation, slot changes and reload. In both full and compact models check all 288 spring contacts, the card stop, clearance on each side of the key, both latch windows and spreader clearance. Section the triangles to distinguish contact from overlap. Save a reversed example, matched views from both sides and close-ups of both ends. Route around the actual spreader dimensions. For bridged kits treat each module and the bridge separately.
