# AIRIS Icon System Spec

## Purpose

This spec defines a production-ready icon system for AIRIS with:

- A recognizable primary app mark
- A simplified small-size mark for dock/taskbar usage
- SVG construction rules that keep the symbol crisp from 16px to 512px

This document extends the visual direction in BRAND_IDENTITY.md.

## Brand Intent

The icon should communicate:

- Intelligence (eye motif)
- Protection (shield silhouette)
- Coding utility (hidden >\_ terminal glyph)

The mark must feel geometric, precise, and premium.

## Color Tokens

Use existing brand tokens from the app theme:

- Graphite base: #0C1118
- Graphite surface: #111824
- Electric cyan: #19D8FF
- Cyan hover: #08C2E8
- Soft violet: #8A7CFF
- Light text/accent: #F5F8FC

### Color Application Rules

- Default app icon: graphite background with electric cyan foreground
- Accent/halo details may use soft violet at <= 20% visual area
- Monochrome version must remain legible in pure black and pure white

## Construction Grid

Design on a 24x24 unit grid for vector master.

- Safe area inset: 2u on each edge
- Primary stroke weight: 1.75u (rounded caps/joins)
- Secondary stroke weight: 1.25u
- Corner radius for container/shell forms: 5u

### Geometry Rules

- Vertical symmetry tolerance: <= 0.25u visual offset
- Optical centering over geometric centering when needed
- Avoid acute interior corners under 55 degrees
- Negative-space cuts must be >= 1.25u in master

## Mark Variants

### 1. Master Mark (24+ px)

Includes:

- Shield-like outer contour
- Eye orbital cutout
- Hidden >\_ terminal glyph in negative space

Use for:

- Marketing surfaces
- Splash screens
- Docs and website hero visuals

### 2. Small Mark (16-32 px)

Simplify aggressively:

- Keep outer shield contour
- Keep a single central eye cutout
- Convert >\_ terminal hint to one angular notch and one baseline cut

Do not use micro-details below 24px.

## SVG Authoring Rules

- Prefer paths only for final assets (no stroke expansion at export time)
- If strokes are used during design, expand before shipping
- Snap anchor points to 0.5 increments when needed for pixel-fit
- No filters for default app icon exports
- Keep viewBox at 24 24 for source master

## Reference SVG - Master Direction

```svg
<svg width="256" height="256" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="#0C1118"/>
  <path d="M12 4.5C8.2 4.5 5.3 6.8 4.2 10.1C5.3 13.4 8.2 15.7 12 15.7C15.8 15.7 18.7 13.4 19.8 10.1C18.7 6.8 15.8 4.5 12 4.5Z" fill="#19D8FF"/>
  <circle cx="12" cy="10.1" r="2.05" fill="#0C1118"/>
  <path d="M8.5 18.4L10.4 17L8.5 15.6" stroke="#19D8FF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="11.5" y="17.6" width="4.1" height="1.1" rx="0.55" fill="#19D8FF"/>
</svg>
```

Notes:

- This is a directional scaffold, not a locked final drawing.
- Preserve concept while refining curves and optical balance.

## Reference SVG - Small-Size Direction

```svg
<svg width="128" height="128" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect x="2" y="2" width="20" height="20" rx="6" fill="#0C1118"/>
  <path d="M12 6.2C9 6.2 6.8 7.9 5.8 10.4C6.8 12.9 9 14.6 12 14.6C15 14.6 17.2 12.9 18.2 10.4C17.2 7.9 15 6.2 12 6.2Z" fill="#19D8FF"/>
  <circle cx="12" cy="10.4" r="1.6" fill="#0C1118"/>
  <path d="M8.9 17.7L10.3 16.7L8.9 15.7" stroke="#19D8FF" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="11.5" y="17" width="3.2" height="1" rx="0.5" fill="#19D8FF"/>
</svg>
```

## Size Constraints and Pixel-Fit

### 16px

- Use small mark only
- Minimum visible cutout thickness: 1 physical pixel
- Remove any secondary accents and all soft-violet details

### 24px

- Small mark by default
- Master mark allowed only if internal cuts survive at >= 1.25px

### 32px

- Small mark preferred for dock/taskbar
- Master mark optional for high-DPI contexts

### 48px+

- Master mark default
- Optional subtle violet accent is allowed

## Export Matrix

Generate these outputs from vector masters:

- app/icon-16.png
- app/icon-24.png
- app/icon-32.png
- app/icon-48.png
- app/icon-64.png
- app/icon-128.png
- app/icon-256.png
- app/icon-512.png
- app/icon-mono-black.svg
- app/icon-mono-white.svg

For current desktop packaging in this repo, ensure compatibility with:

- src-tauri/icons/32x32.png
- src-tauri/icons/128x128.png
- src-tauri/icons/128x128@2x.png
- src-tauri/icons/icon.png
- src-tauri/icons/icon.icns
- src-tauri/icons/icon.ico

## Do and Don't

Do:

- Keep silhouette strong and instantly recognizable
- Preserve hidden coding hint in negative space
- Validate readability on dark and light OS shells

Don't:

- Over-detail pupil/iris geometry
- Depend on glow, blur, or gradient for recognition
- Use line weights that collapse under 24px

## QA Checklist

Before shipping icon updates:

- 16px icon remains identifiable as AIRIS
- 32px icon is clear in macOS Dock and app switcher
- Monochrome variants pass contrast against light and dark backgrounds
- ICO and ICNS exports preserve edge sharpness
- No clipping in rounded container bounds

## Handoff Notes

- Keep editable source in SVG with named layers: shell, eye, terminal, accents.
- Freeze final paths before exporting raster/icon bundles.
- If animated variants are needed later, animate only opacity/position of accents; do not alter core silhouette.

## Contributing to This Document

Contributions are welcome for brand-system clarity and implementation accuracy.

- Keep token names and visual rules consistent with `BRAND_IDENTITY.md`
- Update export lists when icon artifacts change under `src-tauri/icons/`
- Include before/after visuals in pull requests when proposing visual-spec changes
