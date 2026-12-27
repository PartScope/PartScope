# Solid-state drives

**English** · [简体中文](ssd.zh-CN.md)

Identify capacity, full part number, revision, firmware reference, controller, storage type, cache and enclosure. Compare both faces, a square-on drive connector, side holes and teardown. Keep original and neighboring boards distinct. For example, a P5800X photo marked `M22614-001` needs explicit qualification before use for `K78020-006`. Describe substitutions and estimated internals in `scopeNote`. Keep product identifiers separate from individual serials.

## Mechanical checks

The dimensions below are reference examples in millimeters. Use the exact revision drawing to settle thickness, mounting and connector details.

| Family | Reference envelope | Verify |
| --- | --- | --- |
| M.2 | 22 × 30, 80 or 110, nominal PCB 0.8 thick | Key, tip bevels, screw notch, both faces and any heatsink |
| U.2 or U.3 | 100.45 × 69.85 × 15 or 7 | SFF-8201 side and bottom mounting positions, guide and recessed plug |
| E1.S | 111.49 × 31.5 × 5.9, 9.5, 15 or 25 | Profile, latch, carrier and matching cage |
| E3.S | 112.75 × 76 × 7.5 or 16.8 | Width, insertion and clearance |
| E1.L | 318.75 × 38.4 × 9.5 | Rail and end support |
| E3.L | 142.2 × 76 × 7.5 or 16.8 | Envelope and rear depth |
| 2.5-inch SATA | 100 × 69.85 × 7 | Screw holes, power and signal keys |

## Device connectors

Find matching device-side stock. Check the host receptacle separately. Align the insertion axis, number of contacts on each face, key walls, exposed pads, guides, body lip, solder tails and substrate notch. Keep matching plating on both faces. Verify the solder tails reach the board when the housing is off.

- For U.2 or U.3 check the 68-contact SFF-8639 plug, `local.standard-sff-8639@1.0.0`. The reference part is 7.1 × 42.73 × 5.05 mm.
- For EDSFF identify the actual connector width and keying. Check `local.standard-sff-ta-1002-1c@1.0.0` for matching 1C ends. Its reference dimensions are 7.5 × 18.48 × 1.57 mm.
- For M-key M.2 inspect `local.mesh-m2-m-8eb0a98158c6c90f1b@1.0.0` and check the offset and edge contacts against the target.
- For a 22-contact SATA end verify `local.standard-sata-22@1.0.0`. Select a housing such as `local.mesh-ssd-chassis-a605d4c9adda2fdc72@1.0.0` only after confirming the machined shape and hole pattern.

## Internal stack

Model the actual milled or stamped enclosure halves, seams, fins, screw heads and through holes. Match anodizing, exposed cut edges, foil and label contours. Build contact pads, board supports, top and bottom solder mask and the complete controller, flash or 3D XPoint, DRAM when fitted, power conversion and enterprise power-loss protection. Confirm package count, size and population on both sides, including passives.

Map drive revision and capacity to PCB, package markings and die revision. Save marking evidence in `packages.json`. Correct perspective and illumination, use continuous fine molded epoxy across all faces and keep a metal lid separate. Retype legible codes on transparent layers. Omit unknown batch marks. Check the markings under final light with the reference crop and a sidewall macro.

For [DieLens and microscopy](materials-and-ux.md) distinguish matching decaps, same-generation samples and labeled architecture diagrams. Supply the source and crop for each layer. Link only verified internal regions to the corresponding chip.

## Trial and review

Anchor the assembled PCB and connector. Move upper label, cover and pads along +Z, lower parts along −Z. Check the connector and components stay on their board through removal. Verify mounting in the correct direction and test a compatible tray and an incompatible profile.

Capture front, rear, connector detail, oblique housing, full explosion and a controller or memory macro. Check mounting holes, surface grain, metal reflections, package count, legible markings, microscopy targets and disclosure of any `inferred` geometry.
