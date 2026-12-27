# Processor packages and dies

**English** · [简体中文](cpu.zh-CN.md)

## Identify the sample

Record the full CPU name, generation, boxed and tray OPNs, socket, package drawings and die revision. Gather front, rear, low-angle and delidded views. Distinguish a mechanical drawing from an electrical map. Check which face the drawing shows. Rectify with the substrate corners and use two independent dimensions. Cross-check pin 1, gold triangle, keys, asymmetrical land islands and central opening. Mirror the rear view once.

In `plan.md` give each layer a material, thickness or reasoned range, orientation, parent, separation vector, source and confidence. Exclude transport carriers, socket retention and cooler from package dimensions. When using a similar package, specify which shape or template can transfer. Verify passives, markings and batch codes on the intended revision.

## Build from the substrate out

1. Reproduce the substrate thickness, edge core, corner transitions, cutouts, upper and lower solder mask, visible copper, fan-out, vias, test points and orientation marks. Place pads, metal ends and dielectrics for each group of passives. Measure clearance to the lid feet. Mark hidden stack diagrams as illustrative.
2. For LGA use a measured mask of flat lands and openings. Preserve vacant rows, central islands, test areas and passives. For PGA model the pin roots, shafts, tips and keyed omissions. For BGA or flip-chip interfaces check ball or bump height and underfill in profile. Keep processor lands, socket springs and substrate connections distinct.
3. Build the heat spreader's face, step, feet, openings, cavity, slopes and plating. Distinguish machining, nickel, exposed copper, adhesive and thermal interface layers. Recreate verified markings with correct orientation. Omit illegible serial or lot codes.
4. Model each compute, I/O, cache and bridge die separately. Register projection, top and bottom faces, standoff, bond and gap to the lid. Explain the order of buried layers with an exploded section. Separate documented architecture from estimated dimensions. State any inferred connections or microstructures.
5. Give each die a selectable inspection entry and a matching GLB ID. For microscopy record the sample relationship, orientation, scale and source. Trace only supported regions such as core groups, memory interfaces and caches. A clearly labeled architectural diagram can cover missing or restricted imagery.

## Measure and inspect

Search `node tools/ps-stock.mjs search AM5 --origin library`. For matching geometry, `local.am5-1718-cpu-lands@1.0.0` supplies processor-side pads and mask openings. Socket contacts and signal assignments require independent evidence.

Report per-row counts, duplicates, missing sites, outliers, pitch and orientation. Hold back an independent corner and an asymmetric gap for checking registration. Validate hits and empty positions on a second sample. Without a matching board report only the land count. Follow the [processor inspection procedure](../../processors.md) for `ps-contacts.mjs`, unique tip matches and maximum projected displacement.

Use rays on locating features, feet, lid cavity and die edges. Separate designed contact, preload and intersection. At 0, 25, 50, 75 and 100 percent separation check gaps, occlusion and label targets. Remove the socket cover and its sticker when a CPU is installed. After lifting the lid check adhesive and interface visibility, exposed dies and a dedicated close-up for buried cache.

Save front, back, edge, oblique, lid-off and contact or die-step detail. Document references, measurements, reusable stock and differences in `review.md`.

## Worked example · Ryzen 9 9950X3D2 Dual Edition

Use the [product specification](https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-9-9950x3d2-dual-edition.html) to identify the AM5, 16-core, 32-thread model with 192 MB L3 and 16 MB L2. Boxed OPN `100-100001978WOF` and tray OPN `100-000001978` are separate identifiers. Check the marking on the actual part. Compare [AMD's cache description](https://www.amd.com/en/products/processors/technologies/3d-v-cache.html), a [dual-die review](https://www.tomshardware.com/pc-components/cpus/amd-ryzen-9-9950x3d2-review) and a [delidded example](https://www.thermal-grizzly.com/en/amd-tg-delidded-cpu/s-tg-del-cpu-006). In this version both compute dies sit near the lid above their cache layers. Check I/O die orientation, thickness and residue on the sample. Two reference projections covered 1,718 lands and 20 missing sites each. Recheck other revisions independently.
