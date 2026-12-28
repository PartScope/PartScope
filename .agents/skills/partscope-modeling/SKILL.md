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
