# Geometry, surfaces and interaction

**English** · [简体中文](materials-and-ux.zh-CN.md)

Use the same renderer and inspection methods in the workshop, atlas and builder. Calibrate against the physical revision. The studio presets live in `packages/renderer/src/studio/finishes.js` and `packages/renderer/src/studio/surface.js`.

## Geometry and scale

Work in millimeters. Convert to meters on GLB export by multiplying by 0.001. Recheck the final bounds, wall thickness, board thickness and hole pitch. Build screws, fins, recesses, seams, backs, clips, pins, edge breaks, small chips and any feature that changes the silhouette or a fit. Keep mounting holes and I/O openings clear through the full stack.

Use manufacturing-scale bevels and weighted normals. Split hard edges between caps, bores, chamfers and walls. Keep intended fillets smooth. Verify flat faces on plates, rings and lettering under moving lights. Resolve overlapping surfaces and depth fighting. Use a continuous finish across all faces of each molded chip and consistent plating and mask edges on both sides of a connector.

## PBR starting points

Adjust these reference values in the shared studio for the actual finish, lighting and scale.

| Finish | Metalness | Roughness | Check |
| --- | ---: | ---: | --- |
| Bright-cut aluminum | 1 | 0.18–0.29 | Directional tool lines and microtexture |
| Brushed aluminum | 1 | 0.28–0.32 | Grain direction and anisotropy |
| Anodized aluminum | 0.62–0.77 | 0.35 | Fine bead blast, clearcoat 0.32 |
| Stamped steel or aluminum | 0.99–1 | 0.33–0.37 | Fold radius and edge highlights |
| Chrome or mirror trim | 0.98–1 | 0.04–0.09 | Reflections travel with the camera |
| PCB mask | 0 | 0.36–0.40 | IOR 1.54, clearcoat 0.38 |
| Bare copper | 0.99–1 | 0.29–0.33 | Warm base around `#f6c9af` |
| Reflow solder | 0.96 | 0.36 | Silver fillets and granular sheen |
| Metal contacts | 1 | 0.20–0.27 | Gold `#ffdb89` or tin `#d3d3d2` |
| Hard gold edge | 1 | 0.21 | Individual pads and bevels on both faces |
| Button cell casing | 1 | 0.26 | Radial brushing and etched markings |
| Molded epoxy | 0.01 | 0.56–0.60 | Fine resin grain, corner breaks and pin 1 |
| Engineering plastic | 0 | 0.38–0.49 | Mold texture and IOR 1.53–1.55 |
| Clear or frosted guide | 0 | 0.05 or 0.32 | Clear transmission 0.97–0.99 and IOR 1.50–1.52, frosted transmission 0.73 |
| Laminated label | 0.02 | 0.46 | Paper sheen, clearcoat 0.13 and crisp typography |

## Markings and attribution

1. Locate the matching chip face. Record source, original dimensions, orientation, crop, pin 1 and text placement. If needed, use a manufacturer, generation, capacity, width and package match for comparison. State the relationship and unknowns.
2. Keep the raw crop. Correct perspective and remove reflection gradients and color casts. Separate markings, dust and substrate. Reconstruct the real-scale grain with continuous normals and roughness. Keep substrate, metal lid, silicon and solder distinct.
3. Use transparent, high-resolution OpenType or TrueType artwork for readable characters. Laser etching is usually a muted gray. White ink retains its own matte finish. Check all sides for mirroring. Use `BLEND` or `MASK` as appropriate and a small offset such as 0.01–0.02 mm where needed to avoid depth fighting. Use precise contours for raised metal lettering. Resolve stroke widths, inner loops and corner radii at macro scale.
4. Keep `packages.json` and `proof/packages.jpg` for the source, restored surface, isolated ink and final straight and oblique views. See [workshop commands](commands.md). Keep raw reference photos local. Publish only redistributable artwork. If the reconstruction cannot be shared, document the omission. A typed name does not count as a reconstructed mark.
5. Compare distinctive lettering, crossing strokes, counters, registration symbols and orientation against the same revision. Rebuild the contours independently and leave unreadable production codes blank. Check front and grazing views of the full and installed models.
6. For a dedicated transparent decal declare `marks` on the package. Each entry takes a `label`, a `method` of `vector` or `traced`, a pixel box `rect: [x,y,w,h]` in the isolated ink, and a `minHoles` count based on the reference. List ordinary codes in `lines`. The inspector checks enclosed spaces and the decoded alpha on every linked owner. Review the actual outline visually as well.

## Lighting, microscopy and thumbnails

Use teardown evidence for LED positions. Treat controller profiles as evidence for zones. Build physical emitters, transparent or frosted light guides and adjustable GLB channels using `emissiveFactor`, `emissiveTexture` and `KHR_materials_emissive_strength`. Inspect off, static color, moving patterns, bloom and spill with actual glass and occlusion.

For `microscopy` or `dieShot` bind the correct `partscopeId`, aligned crop, orientation, sample relationship and supported functional regions. Give each region a label and explanation. Distinguish a die photo, an original drawing, a comparison sample and a package section. Leave restricted photos local. On the deployed origin open deep links, inspect every layer, zoom tile and source. Investigate 404s, HTML fallbacks or empty crops against the active library revision.

Use the shared `brand-key.js` registry. On the deployed site verify each permitted mark loads locally, decodes and leaves the share button accessible on a narrow screen. Regenerate covers from each published model using `catalogArt` and `portrait-scene` with the same orthographic framing, HDR environment, softboxes and color pipeline. Check revision, orientation and decoding in navigation, search, comparison and the builder. Document fallback rendering.

## Debug broken highlights and motion

- Inspect the final GLB first. Run `node tools/ps-surface.mjs path/product.json --part part-id` in the workshop. Compare flagged triangles with the image. Check poles, winding, flat cap normals and bevel boundaries before adding more geometry.
- On curved blades keep UVs and tangents consistent along the loft. Check folded UVs, degenerate triangles, duplicate faces, back faces, tangent handedness and normals across seams. Disable normal maps and anisotropy separately. Rotate the light to isolate the cause.
- Group the impeller, hub decal and rotating pieces around the measured shaft. Compare stopped and rotating frames in product and assembly views. Frames, braces, stators and leads remain fixed.
- Match HDR image lighting, key, fill and rim, tone mapping and linear-to-sRGB conversion. Check shadow acne, detached shadows, light leaks and transparency sorting on the actual web surface.
- Reuse category controls for close-ups, exploded views, topology and zoom. Verify mouse, wheel and keyboard paths. Instance repetitive passives, contacts and fins where selection and movement permit. Compare frame time and memory at fixed camera, pixel ratio and rotor state. The desktop target is 60 FPS. Record measured results separately.
