# Power supplies

**English** · [简体中文](psu.zh-CN.md)

Use the [mounting guide](mounting.md) and [wiring guide](wiring.md) when changing brackets, AC extensions or modular leads. Use existing teardown images and technical drawings for internal references.

## Register the enclosure

Identify the exact sales name, continuous wattage, region, ATX revision, body size and cable kit. Gather intake, AC end, modular end, label, underside and open-case views. Center the origin in the housing, view from the intake, place the long axis on X and height on Z. Record the AC end sign. Use asymmetric holes, switch orientation and connector keys to check mirroring. Opposite ends are viewed from opposite directions. Check text on each.

Record deviations for screws, fan center, ports, label and seams. Keep packaging size, transient power and continuous output separate. Verify cable assemblies and pinouts against the actual model. A similar wattage, brand or color is insufficient evidence.

## Build the layers

- Split the sheet metal shell along physical folds. Include hems, seams, grounding features, screws, thickness, real vent cutouts and grille. Check bar width, shape, clips, support pads and finish.
- Match the actual fan or build it from the [fan guide](fan.md). Include the hub, curved blades, fixed supports, wiring channel, shaft, soft corners and screws. Sweep the tips against the grille and guides. Register lighting only where fitted.
- On the AC face reproduce the inlet, switch shape and orientation, mode button, vent and verified warnings. On the modular face count rows, keys, latches, colors and terminals per socket. Model recesses, inserts, springs and solder tails. Distinguish PSU-side plugs from device-side connectors. Check insertion and extraction space.
- From teardown evidence place the main, control and modular boards, input filter, storage capacitors, rectification and conversion stages, magnetics, transformer, output stage, heatsinks and internal interconnects. Mark hidden groups `inferred` with the donor platform and known differences. Restrict the functional diagram to documented stages. Require both PCB faces before claiming an observed physical path.
- Rebuild the label with readable ratings, limits, connector counts and protection features. Separate powder coat, molded plastic, rubber, bearing metal, enameled copper, capacitor sleeves, solder and thermal layers. Parent fasteners once. Remove shell and grille, then fan, then boards. Ensure the modular board and main board remain supported.

## Interaction data

Use `power.json` in the product folder.

| Entry | Fields and tests |
| --- | --- |
| `nodes` | Unique `id` plus `label, description, grade, parts, hide`. Verify the selected and hidden owners. Use nonparallel `direction` and `up` to look into a connector. |
| `links` | Supply `from, to, label`. Mark sensing, feedback and speed control `kind: "control"`. Keep control loops out of the main power path. |
| `note` | State the supported topology, inferred groups and unverified electrical or spatial details. |

For every fan, declare the moving part IDs, center in final GLB millimeters, unit axis and sign in `rig.info.rotors`. Confirm that the published viewer and assembly use the same values. Viewed from the positive end of the axis, +1 is counterclockwise and −1 is clockwise. Legacy `spin` and `shafts` only identify parts and their 2D pivot.

Name the viewing side, intake, exhaust and direction evidence. Prefer a rotation arrow or same-revision video. If inferred, check the leading edge near the root, middle and tip. Track signed blade motion in adjacent frames in the atlas and both builder detail levels. Check again after remounting and transform back to local space. Confirm that the frame, braces and fixed labels stay still. Test stopping, cover removal and explosion separately.

## Review and example

Compare intake, label, both ends, open interior and a terminal or rotor macro. Inspect powder coat, stamped edges, windings and terminal reflections with a moving strip light. Measure blade, plug and screw clearance. Inspect each conversion stage, upstream output, standby and fan branches. Check Esc, reset and axial visibility of the inlet and every modular terminal. Log counts, alignment, candidate stock, supporting evidence and uncertainty in `review.md`.

For the PRIME TX-1600 Noctua Edition, compare the [Seasonic page](https://seasonic.com/product/prime-tx-1600-noctua-edition/), [data sheet](https://cdn.noctua.at/media/seasonic_prime_tx_1600_noctua_edition_datasheet_en.pdf), [Noctua specification](https://www.noctua.at/en/products/seasonic-prime-tx-1600-noctua-edition/specifications) and [teardown](https://www.tomshardware.com/pc-components/power-supplies/seasonic-prime-tx-1600-noctua-edition-power-supply-review). Check the 210 × 150 × 86 mm enclosure, NF-A12x25 HS-PWM, special grille, brown trim, cable set, two 12V-2x6 ports and split motherboard sockets. Verify the input, storage, full-bridge LLC, secondary output and modular board independently of later platforms. Leave chips hidden by heatsinks unconfirmed.
