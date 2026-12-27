# Inspect processor packages

**English** · [简体中文](processors.zh-CN.md)

Use the rear view to check the lands and orientation keys. Open the internal view to lift the heat spreader, then select a die for a close-up. Selecting the cache under a compute die opens a section through the stack. Return to the die overview to see the full open package. Set separation from 0 to 100% with the slider, arrow keys or step buttons.

## Reference builds

| Part | Model and revision | Parts | Lands | Die entries | Layers | Regions |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [Ryzen 7 9800X3D](https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-7-9800x3d.html) | `cpu` 2.0.0 | 19 | 1,718 | 3 | 4 | 74 |
| [EPYC 9996](https://www.amd.com/en/products/processors/server/epyc/9006-series/amd-epyc-9996.html) | `epyc-9996` 1.0.0 | 30 | 7,536 | 10 | 30 | 268 |
| [Xeon 698X](https://www.intel.com/content/www/us/en/products/sku/243857/intel-xeon-698x-processor-336m-cache-2-00-ghz/specifications.html) | `xeon-698x` 1.0.0 | 30 | 4,710 | 4 | 12 | 82 |

These are inspection records for specific package revisions. Layers and regions count each interactive entry. Identical dies can reuse an image with different annotations. Some internal thicknesses, bonds and interconnects are estimates. The models support visual inspection and alignment. Use the manufacturer's documentation for pin assignments, electrical specifications, tolerances and firmware.

### Ryzen 7 9800X3D

The [lid sample](https://www.coolaler.com/forums/threads/amd-ryzen-7-9800x3d-2nd-gen-3d-v-cache-jia-shen-kan-you-xi-xin-ba-zhu-lian-shou-asus-x870e-hero-gskill-ddr5-8000li-ke-core-ultra-9-285k.387169/) supplied the marking layout. A [delidded sample](https://www.thermal-grizzly.com/en/amd-tg-delidded-cpu/s-tg-del-cpu-001) helped register the dies and six groups of passives. The model has 152 fitted components and 22 vacant sites. Pin 1 is upper left from above and upper right from below. The 64 MB cache sits under the CCD. The micrograph comes from a same-generation 9600X sample by FritzchensFritz. The cache section and heat flow are diagrams.

For each of MEG X870E UNIFY-X MAX, ROG CROSSHAIR X870E EDITION 20 and MEG X870E GODLIKE MAX, the model check matched 1,718 unique tips to lands. The largest projected center offset was 0.08488 mm.

### EPYC 9996

The [lid photo](https://www.storagereview.com/review/amd-epyc-venice-sp7-review), [architecture brief](https://docs.amd.com/api/khub/documents/erxSLln6OQx26yZNNjGVzw/content#page=6) and [Venice exhibit](https://www.servethehome.com/amd-takes-the-lid-off-of-next-gen-epyc-9006-venice-as-zen-6-comes-to-servers/) informed eight compute and two I/O dies. The underside uses a [9686F sample](https://www.servethehome.com/amd-epyc-9006-results-are-here-and-amd-delivers-a-knockout-part-deux/4/), an [SP7 board drawing](https://download.gigabyte.com/FileList/DataSheet/GIGABYTE%20MD25-CG0%20%28Rev.%201.x%29_datasheet.pdf?v=8fee9bc40b66da516c18f00bd5a4d7bd) and exhibit references. There are 304 vacant sites. Direct rear and delidded photos of this SKU were unavailable. Each die view is a diagram. The review counted lands only, pending an SP7 board model. The builder blocks SP3 installation.

### Xeon 698X

[Intel's ordering data](https://www.intel.com/content/www/us/en/products/sku/243857/intel-xeon-698x-processor-336m-cache-2-00-ghz/ordering.html) identifies SRWQ6 and E2A. The 6767P, 6776P and [658X](https://www.storagereview.com/review/intel-xeon-658x-review-24-cores-into-intels-new-workstation-platform) supplied package and marking references. Unverified batch and serial codes are omitted. Two compute and two I/O dies follow the [workstation](https://cdrdv2-public.intel.com/873642/Intel%20Xeon%20600%20Processors%20for%20Workstation_GNR-W_PressPresentation_Rev1.pdf) and [XCC](https://cdrdv2-public.intel.com/852810/HPC-and-AI-Workloads-with-Intel-Xeon-6-Processors.pdf#page=6) diagrams. Clear two-sided and delidded photos of this SKU were unavailable.

X14SRA-T 1.0.1 updated the assembly mesh. Installing the CPU removes the socket cover and warning label together. All 4,710 tips matched distinct lands with a maximum projected center offset of 0.18479 mm. The [board manual](https://www.supermicro.com/en/support/manuals/product/motherboard/x14sra-t-f/Content/introduction/quick-reference/motherboard-features-x14sra-t-f.htm) gives the socket and family. Verify the specific CPU support list and minimum BIOS separately.

## Reproduce the inspection

Work in `apps/workshop`. Search the local stock for `local.am5-1718-cpu-lands`, `local.sp7-7536-cpu-lands` or `local.e2a-4710-cpu-lands`. Public model packages include display geometry. Original stock inputs stay with the author. Register missing stock from matching mechanical drawings and photos.

- In `rig.json` use a common origin in millimeters for `info.contactZ` and `info.ihsZ`. Measure the working surfaces of the lands and heat spreader. Ignore raised labels and capacitors.
- Map each `kind: "die"` to its own geometry, motion and inspection target. List featured parts under `views.focus`. Optional `views.anchors` use part IDs and 3D positions inside their bounds in the same space as `components[].center`. Invalid positions fall back to the surface.
- For a previously reviewed order, `node tools/ps-sources.mjs 14 --supplement` attaches local read-only images to that revision. Keep earlier registration and approvals intact. Quarantine mismatched files and exclude them from public builds.
- Run the read-only checks below with a matching library. They measure exported contact faces and tips in builder space. An unmatched CPU returns an empty board list. A workshop `product.json` can replace the first argument. Use `node tools/ps-fit-covers.mjs <board-id> --apply` only after verifying a cover was merged with the assembly mesh by mistake.

```powershell
node tools/ps-contacts.mjs cpu lands 1718
node tools/ps-contacts.mjs epyc-9996 lands 7536
node tools/ps-contacts.mjs xeon-698x lands 4710
node tools/ps-fit-covers.mjs --all --check
```

At the project root start the local service and run this in a second terminal. `PS_ALL` exercises all regions and `PS_SHOTS` saves the views.

```powershell
$env:PS_URL='http://127.0.0.1:5230/'
$env:PS_ALL='1'
$env:PS_SHOTS='1'
npm run test:cpu
```
