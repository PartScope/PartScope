---
name: partscope-modeling
description: Research and model a hardware product in the PartScope workshop, fix a model or fit problem, or prepare an evidence-backed model contribution for PartScope-Models.
---

# PartScope hardware modeling

Before modeling and release, read the [visual review checklist](../../../docs/partscope-modeling/references/visual-review.md). Apply common, category, included module and defect checks. Overview sheets are an initial screen only. For new and revised models provide matched references, details and independent review in the local proof/visual.json for the final export.

Read [the full modeling guide](../../../docs/partscope-modeling/SKILL.md) and the linked product-specific reference. Read [mounting](../../../docs/partscope-modeling/references/mounting.md) for assembly and [routing](../../../docs/partscope-modeling/references/wiring.md) for wiring changes.

Before drafting geometry, search installed products, sibling model sources and active stations with `node tools/ps-products.mjs` in apps/workshop. Document reuse, revision and any gaps.

Check the side elevation as well as the top view for each I/O panel. Measure any rake from a dimensioned view or an orthogonal reference, mark inferred angles as estimates and align cutouts, sockets, buttons, PCB and cable exits to the same plane. Probe each opening along its insertion axis.

For AM5, check a closed, populated socket in section. Verify both pressure tongues land on the lower IHS shoulders while the cooler clears the frame and the contacts remain seated. Use the package contact plane as Z zero. Record a measured shoulder as `info.ihsShoulder = { z, slope }` at |X| = 17.75 mm with slope dZ/d|X|. Mark a board with modeled tongues `info.rules.frame.integralTabs = true` to avoid duplicate installed geometry. Verify both the full and lightweight assemblies.

Use an isolated work directory. Fix the exact SKU and revision, document evidence and unknowns, align mechanical datums in millimeters, then build separable geometry. Check the exported object in the atlas and the builder. Include one alternative orientation and one failing clearance case when applicable. Repack only redistributable material in the separate model repository. Do not commit a private station, source photographs or generated web output.

## Moving hardware and cooling paths

- Check the manual for board-width adjustments before fitting a wide board. For a continuous 1:1 slide, declare `boardSlides[]` with `id`, `label`, `owners`, `baseWidth`, unit `axis`, positive `travel` (mm) and `source`. Register only linked moving parts, split keepouts around actual openings and leave the fixed rail on the tray. Check the default, intermediate and end positions, then change back to a narrow board. Verify board components, lock engagement, GPU support, wiring windows and plug access at each position. Document inferred travel separately. Do not approximate discrete stops with a continuous slide.
- Limit each riser position with `maxGpu` and `gpuD` when clearances differ. Only flexible host ends with evidence of travel can use `host.follow = {ids, axis, min, max}`. Test both PEG rows, perpendicular error and travel limits. Check cable slack and rear covers separately.
- With all cables enabled, measure the entire outside of each hose against each installed fan including its frame and swept blades. Replacing a display wire leaves the rotor installed. Verify removal, replacement and reinstallation in a populated build.
- External fan brackets use a measured `bracketReach` along `into` from the mounting face to the chassis wall. Preserve the exterior datum and a separate thickness limit. Retain the bracket with the fan and inspect the rear plugs and power lead in the assembled pose.
- If the riser host plug replaces a rear blank, declare `host.covers` with an offset in millimetres along the follow axis and the cover IDs for each opening. Include zero. Check that only the occupied blank is removed and that the plug cannot sit between openings. Keep the GPU-end covers independent.
- Check paired hoses against the physical lip of every opening, the side panel, the full swept fan volume and each other. Record the minimum surface clearance after subtracting the tube radius. A solved centerline alone cannot verify a folded edge.
