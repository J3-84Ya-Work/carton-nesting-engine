# DESIGN.md — Carton Layout UI system

Visual reference: **Pacdora** (packaging dieline + mockup tool). We borrow its
*system* — calm light canvas, product-first gallery, preview-left / parameters-right
editor, live 2D ⇄ 3D — never its logo, name, colours-as-identity or copy.

## Principles

1. **The box is the hero.** Previews (dieline, 3D, sheet) get the most pixels;
   controls sit in one narrow right-hand panel.
2. **Calm chrome.** Neutral greys, one accent colour, thin borders, soft shadows.
   Colour is reserved for meaning: cut red, crease blue, inside orange, outside violet.
3. **Live, not submit.** Changing a dimension re-renders immediately; buttons are for
   saving, exporting and solving, not for "apply".
4. **Every view answers "what next?"** One primary action per view, top-right
   (or floating bottom-right on the Gang canvas).

## Layout

| Zone | Spec |
|---|---|
| App rail | 72 px fixed, left. Logo, icon + 10 px label per section, user avatar at bottom. |
| View header | 56 px, white, bottom border. Title (16 px / 600) + context, actions right. |
| Canvas | `--canvas` grey, fills remaining space. Floating toolbars are white pills with `shadow-sm`. |
| Property panel | 320–340 px, white, **right** side, left border. Sections separated by 1 px dividers, not nested cards. |
| Gallery | auto-fill grid, min card 210 px, 16 px gap, 24 px page padding. |

## Tokens (see `apps/web/src/index.css`)

- **Radius:** controls 8 px, cards/panels 12 px, pills/segmented controls full.
- **Spacing:** 4 px grid; panel padding 16 px; section gap 20 px.
- **Type:** system UI stack. Page title 16/600, section label 11/600 uppercase
  tracking 0.06em muted, body 14/400, numbers `tabular-nums`.
- **Colour:** neutral cool grey ramp; accent indigo-blue (`--primary`); success green
  for "saved/ready"; amber for "approximate/stretched"; destructive red.
  Dieline line colours are fixed by PLAN §5 and never themed.
- **Elevation:** `shadow-xs` resting controls, `shadow-sm` floating toolbars,
  `shadow-lg` + 2 px lift on gallery-card hover, `shadow-xl` modals.
- **Motion:** 150 ms ease-out on hover/press; nothing longer than 250 ms; respect
  `prefers-reduced-motion`.
- **Dark mode:** `.dark` on `<html>`, toggled from the user menu, persisted in
  `localStorage('theme')`. Dieline paper stays white in both themes.

## Components

- **Segmented control** (2D / 3D / Split / Imposition, Auto / Manual): pill track
  `bg-muted`, active item white with `shadow-sm`.
- **Gallery card:** grey preview well (4:3) → name (14/500, 1 line) → meta line
  (category · L×W×D) → kind chip (custom / exact import). Hover: lift + accent border
  + "Customize" chip.
- **Category chips:** horizontal scrollable pills with counts replace the category
  dropdown.
- **Stat tile:** label 11 px muted above value 18 px / 600 tabular.
- **Panel section:** `PanelSection` title row + content, 1 px divider between.

## Do / don't

- Do keep every dimension field suffixed with its unit.
- Do keep the cut/crease legend visible wherever a dieline is drawn.
- Don't add new colours for decoration; don't nest cards inside panels.
- Don't hide an action that exists only on hover without a keyboard path.
