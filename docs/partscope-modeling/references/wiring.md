# Cable routing from build videos

**English** · [简体中文](wiring.zh-CN.md)

Follow the [mounting review](mounting.md) when revising a case, bracket, PSU, motherboard, GPU, cooler or fan. The case supplies candidate paths. Each device supplies physical connectors and leads. The builder solves them again for the selected parts.

## Sample independent builds

1. Map supported layouts from manuals and teardowns. Vary orientation, board, GPU mount, PSU position and inlet, radiator and tank direction, rails, fans, drives, shrouds and panels. Start with crowded layouts or a change in assembly sequence. Track AC, EPS, 24-pin, GPU power, PWM, lighting, front I/O, storage and hoses separately.
2. Search across platforms for the exact model, regional aliases, build logs, failed fits, teardown, behind-tray routing, cable management and panel closure. Start with a dozen candidates if available. Follow gaps in coverage. Count distinct machines. Reposts, episodes and alternate camera angles of one machine count once.
3. Watch the original footage. Record the connector, both sides of each pass-through, the bundle, ties and the closed cover. Exclude mirrored, unrelated or spliced shots. Keep inaccessible material as a lead only. Separate layout differences, same-revision observations, same-family clues and estimates. Calibrate dimensions with drawings and registered solids.
4. Keep `evidence/wiring.json` in the work order. Record `id, url, author, build, scope, shots` for each video. Reuse `build` for the same machine and set `scope` to `exact`, `series` or `other`. Each shot has `id, start, end, layout, family, visible, note`. Use seconds and one of `direct`, `partial`, `hidden`, `conflict` or `context` for visibility. Record failed closures and detours. Leave unseen spans unknown. Publish only necessary links and summaries.

## Describe usable space

Use the final GLB in millimeters. Model openings in the tray itself, subtracting grommets, screws and hems. Measure rear depth to the closed panel. Separate cable bridges, tie points, slack pockets and rigid obstacles. Transform each moving owner once. Disable its guides when the owner is removed.

Emit `chassis.json.routing` version 1 from the product script.

| Data | Fields | Interpretation |
| --- | --- | --- |
| `zones` | `id, owner, label, role, at, size` | Center and full XYZ extents. Use `channel` for corridors, `window` for holes, `anchor` for ties and `slack` for spare length. |
| `patterns` | `id, family, label, via, when, steps, evidence` | Short ordered zone IDs from source to destination. Filter by `psuMount`, `rail`, `flipRail`, `rearMount`, `present` and `absent`. |

Shrink guides by the outer cable radius. Allow entry space on both faces of thin panels. A guide cannot cut through a solid. Trace rear inlet to PSU, PSU to consumer, fan to board and cold plate to radiator. Cite timestamps for observed spans. Describe when to thread a connector, plug it in and replace a panel. Keep unsupported endpoints in the workshop.

Represent individual power conductors through to their pins. Group them at real tie points where possible. Follow supported rear channels and keep visible runs short. Record bundled signal sleeves separately. Device packages give local endpoints, exit directions, rigid plugs, strain relief, diameter, available or fixed length, bend per unit length and known minimum radius. If length is unknown report only the required run. Avoid SKU branches and fixed display curves.

## Exercise the solver

- Try straight plugs first. For a registered PCIe 6/8 or EPS 8 connection that fails, try all four keyed side exits. Check the rigid housing, strain relief, longest conductor, nearby wires and closed panel. Flag estimated dimensions and extra accessories. Keep 12+4 connectors out of this search.
- Reassign modular positions only within a documented shared bank on the same PSU revision, with matching mechanical frames. Keep each cable's own electrical role and device end. Re-solve the full set and preserve existing connections.
- Recompute active guides and unavailable reasons for every mount. Compare guided and free routes under identical length, straight exit, bend, panel, obstacle and separation constraints. Include gravity for flexible hoses. Solve runs jointly. Preserve feasible fixed lengths and maximize completed runs before preferring suggested paths.
- Check the final rounded curve against the ordered, reduced zones. Explain missed zones. Check connector insertion, removal, EPS access before fitting a radiator, sleeves, ties, excess lead and cover pressure separately. Mark unseen installation steps for review.
- Vary PSU position, tank direction, fan count, cable length and GPU length. Remove a bridge, block a hole, tighten bend limits and disable suggestions. Reproduce a guided route, a detour and a disconnected lead. Older packages without guidance should retain free routing.

## Review

Replay the cited shots. Compare both faces, connector close-ups and the closed case in the GLB, assembly data and builder. Save a reproducible configuration, script, source record and the output of `apps/workshop/tools/ps-wiring.mjs`. Report per-run length, bend, clearance, guide choice and remaining uncertainty. A failed search describes the current bounds and budget only.


## Factory fan hubs and prewired leads

Trace every included fan from the motor to its connector in same-revision rear build footage. Record the source, timestamp, factory state and optional kits. Distinguish direct headers, passive chains and a powered hub. A hub badge or an ARGB controller alone does not establish PWM support.

- For a powered PWM hub register `fanHub`, all keyed ports with position, axis, up, occupancy, tach and documented current limits, one `control` return to a real motherboard header and a `power` SATA inlet. Record lighting separately. Keep the SATA pigtail visible when stowing demonstration leads. Leave unverified limits unknown.
- Use `ports[].slots` for preferences. Bind each prewired fan with `ports[].factory` containing its unique `slot`, `source`, `grade` (observed or inferred) and `via` waypoints in installed case millimetres. Match both plug tangents after straight sections. Register the captive segment as `lead.fixed` up to `lead.at`. Keep the PSU cable bend volume and occupied trays explicit.
- Inspect both sides in the shipped viewer, with and without the radiator, fan swaps, disconnection, hub movement and blocked passages. Verify keyed seating and sweep full wire diameters through grommets, straps, hinges, tray walls and the top rail. Reuse a factory path only when the installed geometry, bends, length and neighbouring wires permit it. Prove a single board return and independent SATA power, release empty ports and report failed and unverified links separately.

## Seated assemblies and visible cable runs

- Record the actual pass-throughs, ties, factory hub and both ends of each lead from build or teardown footage for this layout. Check side, rear and close-up views with all stock fans, the chosen board and the GPU installed. Compare the length projected in front of the tray. Keep both halves of a split ATX loom in a common opening when every core can pass. Return left and right headers through nearby openings. A momentary dip behind the tray does not establish a good route.
- Ordinary flexible leads may share space. Keep plugs, strain reliefs, splices, PCIe ribbons, hoses, fan sweeps and solid hardware in the collision checks. For loose individual signal cores with no specified limit, record the assumed insulated diameter and static bend estimate. Never apply this estimate to shielded USB, a ribbon or a measured minimum. Distinguish a geometric solution from a confirmed cable length.
- For a rotating fitting register the local pivot and axis, angle limits, swept radius, linked parts and evidence grade on each hose. Exercise both extremes, cross the two fittings as a negative test and check the seated ferrules and both swept hoses together. Test automatic rail travel and an explicit zero. Verify the rendered pose after reload.
- Test rear direct slots independently of the GPU riser. Check profile, retaining rail, screws, external plug clearance and the full ribbon in each carrier position. Identify replacement brackets and tight folds as estimates when no physical trial is available.
