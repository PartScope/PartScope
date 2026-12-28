---
name: partscope-development
description: Develop or debug the PartScope web atlas, builder, fit rules, local workshop, package store and remote catalog. Use for code, UI, performance, deployment and regression tasks.
---

# PartScope development

1. Reproduce with a minimal public product ID or share hash, browser dimensions and a fixed version. Identify which runtime owns the failure. The static site has no workshop API.
2. Read the affected workspace and its nearest tests. Keep the catalog, rendering and fitting consumers on the same version. Change the common mounting, routing or geometry rule when a defect recurs across models. Include a counterexample.
3. For a UI fix check the keyboard path, narrow layout, hover-independent actions, translations, loading, empty and failure states. For 3D performance compare the same scene, camera, pixel ratio, rotor state and machine. Preserve holes, clearances and interactive parts in reduced geometry.
4. For remote data, test a cold visit, cancellation during a part switch, failure of a corrupt object, and a repeat visit. Never turn catalog data into executable code. Never send local paths or inventory to a remote registry.
5. For 12+4 GPU cables, check both ends of the exact cable SKU against vendor views. Record the mating plane, latch, exit side and installed backshell dimensions. A split PSU lead shares one GPU housing. Keep unmeasured elbows as references only. Test the inclined socket in a roomy build and under a low panel, and inspect the visible plug against the same clearance geometry.
6. Run the smallest failing test, then `npm run verify` and `npm run build:cloud` at the root. For local installation changes, build the studio before `npm run test:pack`. Inspect the staged diff and state the evidence and limits in the PR.
