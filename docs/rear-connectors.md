# Rear connectors and motherboard trays

**English** · [简体中文](rear-connectors.zh-CN.md)

The builder evaluates boards that declare `rig.info.rules.frame.rearConnectors`. It checks the form factor, the connector body and the straight plug envelope separately. See `evaluate(...).fit.rearConnectors` or the compatibility list. All dimensions are in millimeters.

## Board data

Use the upper left corner on the component side of the PCB. X points right, Y down and Z toward the components. Include the latch in `box`. Set `at` to the center of the mating face. Extend `straight` toward the rear, allowing for a wider latch. The values below are test data.

```json
{
  "rearConnectors": [{
    "id": "PWR24",
    "at": [22.5, 25, -14],
    "out": [0, 0, -1],
    "box": {"min": [17, 20, -14], "max": [30, 33, -1.8]},
    "straight": {"min": [16, 19, -38.4], "max": [31, 34, -14], "grade": "inferred"}
  }]
}
```

If the plug is unmeasured, omit `straight` or mark it `grade: "inferred"`. A board's `frame.trayWindows` only suggests where openings should go. Automatic evaluation currently requires a registered frame with no in-plane rotation and connectors exiting along −Z. Other cases need review.

## Chassis data

Inside `chassis.json` add the following fields to `mounts.board`. Use absolute chassis coordinates with Y pointing up. Measure usable openings after subtracting hems, lips and grommets.

```json
{
  "trayZ": -8,
  "trayWindows": [
    {"id": "top", "min": [-103, 88], "max": [-90, 101], "backZ": -36}
  ]
}
```

- `trayZ` locates the surface facing the board. The XY rectangles may touch. Preserve any metal between them.
- Supply the complete usable set of `trayWindows`. Omit it when evidence is incomplete. An empty array `[]` explicitly confirms a solid tray.
- `backZ` describes a local obstruction. If `sideInnerZ.negative` also exists, take the nearer limit. Without a side panel reference, local limits must cover the whole projected area before calculating clearance.

The standoff bearing surface plus board thickness sets front Z. The union of windows must contain the full body projection where it crosses the tray. Check the straight plug segment separately. Subtract the required straight length from the distance between the mating face and the rear limit. A confirmed body collision unplaces the board and its dependents. Plug conflicts stay local to the affected connector. Estimated plugs trigger a review. Check latch access, bends and cable routing independently.

## Regression

Run `node --test apps/workshop/tests/skill-rear-connectors.test.mjs` at the repository root. It covers axis reversal, PCB thickness, complete windows, narrow ribs, local depth, missing data and conventional boards.

In the reference test with B850M AORUS STEALTH ICE, neither MasterFrame 400 Mesh nor FLP02 had complete tray data. Of 21 connectors, SATA3_0 was tightest. Its estimated 24.4 mm plug left about +13.01 mm and −1.35 mm respectively against panel limits alone. Both results require review. In memory, six synthetic openings passed all 21 bodies and a solid tray blocked all 21. These fixtures leave real chassis data unchanged.

