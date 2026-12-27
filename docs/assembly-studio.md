# T1 Reference fit study, lighting and PSU diagrams

**English** · [简体中文](assembly-studio.zh-CN.md)

The following figures describe a specific model revision. Check the installed versions before using the results. The local app uses port 5230 by default. On a different installation keep the fragment after `#`.

## From the cooler to a complete PC

Open the [NH-C14S](http://127.0.0.1:5230/#nh-c14s) and choose its demo build, or [open the example](https://partscope.madtom.us/?lang=en#build/demo/nh-c14s) online. The demo preserves your saved list. Use the orientation control to reverse the cooler. Under CPU cooling, change the XPANDER card or rear AC inlet position. Inspect intersections from several angles. Check the inlet from the rear, measure individual parts, then try undo, share and export.

![The original study with a 180° cooler rotation, bottom-mounted NF-A14 and XPANDER card](images/c14s-demo.png)

| Package in this study | Conditions |
| --- | --- |
| `formd-t1-reference` 1.0.3 | V2.1, two direct slots, side fan bracket removed. Keep the separate rail and mesh. Test upper and lower AC inlets. |
| `mpg-z890i-edge-ti-wifi` 1.0.1 | Reference mounting holes, rear I/O, socket, RAM, PCIe and 5-in-1 XPANDER. |
| `core-ultra-5-225f` 1.0.0 | LGA1851. Internal illustrations may use related products as references. |
| `nh-c14s` 1.0.2 | NF-A14 underneath. Fins, supports, fan and heat pipes rotate while mounting hardware stays on the board. |
| `kvr56u46bs8-16` 1.0.1 × 2 | 16 GB each, 31.25 mm tall, top edge 33.25 mm above the board when installed. |
| `s990-2tb-bare` 1.0.1 | Bare 990 PRO 2 TB in M2_1. |
| `geforce-rtx-5070-fe` 1.0.0 | Reference dual-slot card in the motherboard. See the atlas for evidence grades. |
| `corsair-sf1000` 1.0.0 | 2024 SFX. Check both the fixed bracket and modular cable space. |

### Reading the measurements

| Pair | Modeled result and limits |
| --- | --- |
| XPANDER and cooler | 18.86 mm with the heat pipe bends toward RAM, fan below. In the original orientation the fan intersects the card, and supports reach the VRM and I/O cover. Removing the card alone leaves those contacts. |
| DIMMA1 and DIMMB1 | 2.89 and 11.52 mm respectively, measured to the PCB and nearby chips. Taller heat spreaders change these results. |
| Board edge and PSU | 15.00 mm using the bracket and standoffs. A flush envelope previously suggested a false overlap of about 2.88 mm. |
| Riser trim and PSU | 12.01 mm laterally between XP_TRIM and the PSU envelope. About 52.75 mm remains for the modular cable exit. |
| Cooler and case | 115 mm in a nominal 115 mm space. The model leaves about 2.14 mm to the mesh and 1.88 mm to the rail. Recheck with a side fan bracket. |
| Rear rib and corner pads | Two potential contacts span 0.995 mm in Z. Pad compression, bracket tolerance and vibration require measurement. |
| AC inlet and fins | Both positions show intersections. The upper position spans about 1.41 mm in Z at the folded lip. This is the extent of the contact region. Penetration depth and the molded plug profile remain unknown. |
| Rear M2_3 and tray | Approx. 0.15 mm at the perforated mesh. An infinite plane gives −0.10 mm. Treat this as borderline. |
| 5070 FE power outlet | About 19.32 mm to the mesh along the plug axis at 45°. Account separately for the harness, cable bend and hardware revision. |

These are geometric checks. Physical assembly, temperature and wiring have not been validated here. A specification-only CPU such as the 225T uses envelope estimates and drops 225F measurements. Tall ROG Arcana memory can hit the lower fan independently of the XPANDER.

[Cooler orientation](https://www.noctua.at/en/support/faqs/in-which-orientation-should-noctua-coolers-be-installed) · [Cooler manual](https://cdn.noctua.at/media/noctua_nh_c14s_manual_en_web.pdf?download=true) · [Noctua compatibility](https://www.noctua.at/en/compatibility/by-components/motherboards/msi-mpg-z890i-edge-ti-wifi) · [MSI specifications](https://www.msi.com/Motherboard/MPG-Z890I-EDGE-TI-WIFI/Specification) · [Case specifications](https://formdt1.com/products/t1ref) · [Case manual pp. 8–10](https://cdn.shopify.com/s/files/1/0829/9839/5198/files/20250415_FT2.1_REFManual_V2_HY_C.pdf?v=1744687965#page=9) · [GPU manual](https://www.nvidia.com/content/geforce-gtx/geforce-rtx-5070-user-guide-r2.pdf#page=2)

## Reproduce the study

The viewer, export, fit tools and public site share `@partscope/fit`. The cooler rotates around the cold plate center. Rear mounts use the frame defined by the case. The board, slots and PSU stay fixed. Workstation publication uses three-mesh-bvh to measure triangle intersections, connected contact regions and nearest points. A changed board, case, RAM, fan or contact plane invalidates affected results. The viewer can fall back to an envelope estimate. Exported configurations retain orientation and versions.

Use `npm run test:rig` in the app checkout for the demo checks. Set `PS_URL` with a trailing slash if needed. With the matching library enabled, export the build to `build.json` and run

```sh
node apps/workshop/tools/ps-mating.mjs --id nh-c14s --config build.json --out fit-review.json
```

This checks registered orientations and rear mounts with the expansion card and stock fan. Reports are separate from installed models. See the [cooler guide](partscope-modeling/references/cooler.md) for staged candidates.

## Studio lighting

Adjust exposure, lights and quality in the lighting panel. Synchronize RGB groups, keep their individual settings or turn them off. The stock Noctua fan and ValueRAM have no RGB groups. Test with a supported lit device.

The renderer uses Three.js materials, filtered HDR, PCF shadows, a directional light and six area lights. Desktop stills can use up to eight samples, a 4096 shadow map and 4× MSAA depending on the device. Oblique views use a 65 mm equivalent lens. Measurement views use parallel projection. Screen-space contact shading and bloom feed ACES and sRGB output. Offscreen lighting and occlusion are approximate.

Supported browsers use a worker and OffscreenCanvas. Asset batches follow the latest selection. Stale batches are discarded and old resources released. Idle shared workers can take about 25 seconds to stop. Main-thread fallback, shader compilation, decoding and GPU memory can affect responsiveness.

## PSU diagrams

Try [SF1000](http://127.0.0.1:5230/#corsair-sf1000), [HYDRO Ti PRO](http://127.0.0.1:5230/#fsp-hydro-ti-pro-1000w), [K10MT](http://127.0.0.1:5230/#greatwall-k10) or [PRIME TX-1600 Noctua Edition](http://127.0.0.1:5230/#prime-tx-1600-noctua-edition). Select a node to trace a main or standby path. The four diagrams have 14, 14, 13 and 14 nodes. Sixteen comparison examples cover input and PFC, isolation, output and standby. Diagrams identify inferred elements. Board positions and actual traces require separate evidence.
