# Chassis and full-system assembly

**English** · [简体中文](chassis.zh-CN.md)

Use [adjustable mounts](mounting.md) and [wiring evidence](wiring.md) for the same revision. Collect a manual, dimension drawing, independent builds, panel removal and internal views. Identify the region, finish, bundled hardware, special edition and optional kits. Compare the closed case with a bare frame. Register known hole pitch and reference planes from multiple angles. Record the source, view, uncertainty and basis of each measurement.

## Build serviceable assemblies

| Group | Geometry and checks |
| --- | --- |
| Frame and covers | Follow the beams through occlusions. Build true cross-sections, locks, feet, seams, folds, glazing, filters, clips and gaps. Check both sides of a closed opaque panel. Model holes through the material. |
| Tray | Register standoffs, screw faces, rear I/O, access behind the socket, cable openings, tie points, depth to panel and removable rails. Test [rear connectors](../../rear-connectors.md) separately. |
| PCIe | Model covers one by one, retention screws, tabs and rails. Direct mounting uses both the slot and rear plane. For a riser, model each socket, restraint and flexible link. Check length, thickness, height, plug and cable space separately. |
| PSU | Include mount orientations, cutouts, indexing, intake, module plugs, rear AC inlet, insulator, terminals, extension and strain relief. Separate loose and installed cable poses. |
| Cooling and storage | Model trays, fan rails, slots, fasteners, guards, filter, hose clearance, cages and rear cabling. Check the fan and radiator stack including end tanks against the board, PSU and GPU. |
| Front panel | Show buttons, clips, wiring, indicators, audio and USB. Separate included and optional leads. Match finish, grain and documented markings. |

Use a stable owner ID, description, attachment, motion and evidence for each serviceable part. Fasteners, controls and cable endpoints follow their physical parent. Test assembled, exploded, open-panel and bare-frame reset. The base case includes only factory parts.

## Register in the builder

Category `chassis`. Use millimeters for assembly and meters for GLB. Prefer rear −X, front +X, top +Y, component side +Z. Declare the basis for rotated, horizontal and sandwich layouts. Use the final export center. `ps-kit.finish` may recenter after adding protrusions. Never scale hardware to make it fit.

Generate `chassis.json` alongside the GLB using the same inputs. `tools/ps/chassis.mjs` reads this contract. Identify each physical mounting face and owner. Put dimension-only options into labeled envelopes.

| Field | Meaning |
| --- | --- |
| `version, revision, layout` | Numeric version 1, manufacturer revision and a layout of `direct`, `riser` or `bkb`. Riser trials need both endpoints and mounting rules. |
| `size, center` | Nominal length, height, width and body center in mm. Convert from the drawing origin to the centered GLB, then use the layout’s fit axes. |
| `formats, maxW, maxH, maxAir` | Board formats, optional PCB width and height, air cooler height. Check overhang and board underside independently. |
| `maxGpu, gpuH, gpuD, gpuSupport` | Maximum length, height, thickness and explicitly supported cards. Record any slot-count approximation. Reserve kit-dependent limits for that configuration. |
| `power, maxPsu, psuLengthBasis` | PSU formats and length. Mark the basis `published`, `measured` or `reference`. A form factor alone gives only a reference. |
| `fanSizes, fanPos, topRad, sideRad` | Frame sizes, notes, maximum top size or zero, side sizes. Record real radiator extents separately. |
| `mounts.board` | `at` is the top left of the component face. Each `holes[]` entry is a standoff bearing center. Add the actual board thickness for Z. Record `trayZ`, `io.min/max` and tray `owner`. Use all matching holes, including four on Mini-ITX. |
| `mounts.gpu` | `at` is the rear, board-side origin at the start of card thickness. For front direct insertion, length is +X, thickness −Y and height +Z. Store `slots` and retention `owner`. Cross-check the PEG slot. |
| `mounts.psu` | Center `at` on the AC face. Unit vector `into` points inside, `across` is the orthogonal width axis. Set `owner` to the supporting mount. |
| `mounts.fans[]` | Each physical site needs `id, label, owner, size, pitch, at, into`. Use four-hole centers. Check alternate pitches, mutually exclusive holes, pads, frame depth and leads. |
| `groups.accessories` | List loose parts such as alternate fan rails. A fan or radiator seat claims parts with `retain` and removes stock parts with `hide`. Check fallback after a failed installation, removal and reselection. In the atlas expose the matching alternatives through `modules`. |
| `mounts.radiators[].stepClearance` | Where a cover protrudes, use `above` for the tank length threshold and `minFan` for required frame thickness in mm. Longer assemblies require a verified fan bank between the mounting face and core. Record `maxLength` and total stack `limit` separately. Check radiators with the same nominal size but different tank lengths. |
| `groups` | Provide `open, frame, top, front, back, bottom, sideBracket, rearBracket, power, looseCable` by ID. Put parents first. Give complete hide lists for open and frame. Side fans follow their bracket. Disable loose inlet leads after seating the PSU. |
| `manual, desc, notes` | Manual link, layout and limits. List estimated hardware, openings and guide paths. |

### PSU mounts and shared drive brackets

List `mounts.psu.positions[]` in preference order. Specify exact `factors` and the inclusive PSU `depth` range. An explicit `psuMount` takes priority. Otherwise the PSU and drive brackets use the first mount matching both factor and depth. With no PSU selected, preview the chosen or first mount and flag its conditions for review.

Each `storage.bays[].donors[]` entry lists the `psuMount` IDs that supply a bracket, plus the associated `hide` and `fanSlots` arrays. Each mount may appear once per bay. Use optional `factors` to distinguish SFX from SFX-L, `maxPsuDepth` to limit PSU length (PSU `size[0]`), and `maxHeight` to override the bay's drive thickness limit for this mount. Bay `maxWidth` and `maxDepth` refer to local drive dimensions, normally drive `size[0]` and `size[1]`. Limits are inclusive and measured in millimeters.

Test different PSU factors and lengths, then change mount positions. Verify that drives losing their brackets return to the pending list and release shared seats and hardware.

### Convertible cases and rear graphics slots

1. Keep a single physical GLB. For a case such as the V99, cite the manual page and footage timestamp for each bracket orientation, cable, cover and lock. In `chassis.json`, give `profiles` a numeric `version` of 1, a `default` ID and up to 16 `options`. Each option has a unique `id`, a `label`, a `rotation` and a `hide` list. The default uses the top-level data. Give every other option a complete `spec` without nested `profiles`. Select the demo with `example.caseProfile` in `rig.json`.
2. The atlas keeps the physical orientation. Convert GLB meters to millimeters. For each `moves[].ids` group, rotate from its original pose in XYZ Euler degrees, then add `translation`. Hide unused owners. Apply the option’s `rotation` in 90° increments to put the board upright for fitting. Write mounts, openings, limits and cable guides in that frame. Invert only the layout rotation for display. When a front fan consumes card length, record the empty clearance in `maxGpu` and set `reducesGpuLength` on that fan seat.
3. Pair `layout: "bkb"` with a [rear-slot board](board.md) without a riser. In `mounts.gpu`, use `at/slots/covers` for the rear bank. Set `rearDirect.at` to the expected installed finger tip and `along/up` to the card length and extraction directions. Register `frontSlots`, separate `frontCovers` and optional `frontLowProfile/frontMaxLength` on `rearDirect`. For a receiver whose up axis differs from +Z, supply the 3D bearing point at `receiver.windows[].lock.bearingAt`.
4. Set `caseProfile` in each build file. From `apps/workshop`, run `node tools/ps-rig.mjs <product.json> --config <build.json> --out <report.json>` per layout. Save window, plug and closed-panel clearances. Test an overlong card or thicker front fan, switch back, then compare screws, posts and covers in both full and lightweight meshes.

## Wire the installed hardware

Register each harness at the point where the cable leaves its housing in installed case coordinates. Use a unit exit `axis` and an HTTPS `source`. Keep the free route out of the model. An optional `fixed` polyline covers only the captive segment and ends at `at`. Use `hide` only for IDs of parked cable geometry replaced in the builder. Keep the sockets, tie-downs, grommets and tray walls in the collision model.

- Add one `frontIO` record per physical lead. Two USB-A receptacles on a single 19-pin cable share one `usb3` record. Other types are `typeE`, `usb2`, `audio`, `argb` and `panel`. Set `pins` to 2 only on a separate power switch. Record `length` for the free span only when measured. Reserve display-controller headers before front USB and test with the motherboard daughtercard removed.
- On an occupied fan seat register `installed` part IDs and a `lead` (or a matching entry in `fanLeads`). Include the pin count, voltage, rated current and `wireLength` when documented. For stock motors with a fixed run the solver reserves that run and the plug from this length. Identify the speed feedback port with `tach` on a powered fan hub. Test the board return and SATA cable with the first motor removed, then with all motors removed. Check again after mounting a radiator over the seat.
- For each layout list native PSU formats in `power`, then specify `factors` and the depth interval on each position. Test SFX and SFX-L separately. Document the bracket face, offset, AC lead and fasteners. An ATX adapter preview cannot establish the actual hole pattern. Test changing the power supply and reopening an old list with a conflicting pinned mount.

Compare the open side and the back with cable display enabled. Count actual header claims, follow the route through the tray openings and check both ends of every solved lead. Flag unknown plugs, ratings and cable lengths for review.

## Compare and test

Inspect front, rear, oblique, underside, bare frame and rear bracket macro under studio lighting. Check hole walls, seams, fasteners, surface grain and highlights against the same views of the case. Probe the export with sections and rays through posts, panel holes, slots and fan rails. Check screw tails, tools, plug insertion and closure.

Run `tools/ps-rig.mjs` with the exported build. Change the board, PSU, fans, GPU, drives and radiator orientation. Compare a valid assembly and a conflicting one. Confirm free covers stay installed, the correct covers come off and undo restores both. Recheck the installer, atlas, trial and builder on the same revision.

Deliver `product.glb`, `product.json`, `chassis.json`, the reproducible script, registered references and `review.md`. Keep the source inventory private where required. Report used space, limit, signed margin, affected components and corrective action for each conflict. Separate passed, review, conflicting and unplaced results. Missing registration prevents automatic placement even when a preview is available.

## Build footage, modes and cable routing

Watch an installation or teardown of the same case revision before modeling. Record the URL, type and a precise observation or timestamp in the station's `routing-guide.json` under `videos`. For every layout list the orientation, mounts, replacements, tradeoffs and checks in `modes`. Distinguish factory support, observed modifications and estimates. Check the riser host slot separately from rear window count and profile. Exercise sliding panels, removable racks, two radiators together and any displaced stock fans.

Cover atx, eps, gpu, pcie, sata, sataData, ac, pwm, pump, argb, usb2, usb3, typeE, audio, frontPanel, display, riser, hose and gpu-hose in `routes`. Provide the ordered passages and anchors in `via`, practical instructions in `route` and observed or inferred `basis`. Explain every inapplicable family with `na`. Transfer measured holes, rear channels, straps and keepouts to the solver. Run `node tools/ps-wiring.mjs products/<station> --guide`. Regress every case and layout, separating missing ports, disconnected lines, conductor length overruns, visible crossings, intersections and unknowns. Keep front, rear and connector close-ups.
