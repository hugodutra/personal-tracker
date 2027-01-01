---
name: "Six Months"
description: "A calm, warm-paper utilitarian fitness logbook designed for long-term consistency without streaks, guilt, or red warnings."
source: "Stitch project 2171915992663490304 (tokens only; feature screens deferred to Phase 5)"
---

# Six Months — Design System Tokens

## Overview

Six Months is an offline-first personal training and body-metrics logbook built around the principle that consistency over months matters more than perfection in any single week. The interface feels like a well-worn paper training journal paired with crisp Swiss tabular precision. Surfaces stay warm and quiet; interactions are immediate and one-tap friendly at the gym; missed days, skipped exercises, and lower numbers after a break are treated neutrally with zero red warnings or resetting streaks.

## Colors

The palette pairs crisp gallery linen neutrals (`#ECEAE4` ground, `#F8F7F4` elevated cards) with slate teal for primary actions and ochre clay for secondary highlights. Semantic error tones are reserved strictly for genuine system/sync failures—never for missed workouts or lower weights.

```yaml
colors:
  grid-0: "#E0DDD5"
  grid-1: "#BEE2E6"
  grid-2: "#7FB7BD"
  grid-3: "#48868D"
  grid-4: "#245D63"
  light:
    primary: "#245D63"
    on-primary: "#FFFFFF"
    primary-container: "#1B474C"
    on-primary-container: "#FFFFFF"
    secondary: "#914C18"
    on-secondary: "#FFFFFF"
    secondary-container: "#FFDBC7"
    on-secondary-container: "#311300"
    tertiary: "#5C2B33"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#FFD9DD"
    on-tertiary-container: "#360D15"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#410002"
    background: "#ECEAE4"
    on-background: "#161A1B"
    surface: "#ECEAE4"
    surface-dim: "#D8D4CB"
    surface-bright: "#F8F7F4"
    surface-container-lowest: "#F8F7F4"
    surface-container-low: "#E5E2DB"
    surface-container: "#E0DDD5"
    surface-container-high: "#DAD6CE"
    surface-container-highest: "#D2CEC5"
    on-surface: "#161A1B"
    surface-variant: "#D9E6E7"
    on-surface-variant: "#444E4F"
    outline: "#717971"
    outline-variant: "#C7C3B9"
    inverse-surface: "#30312E"
    inverse-on-surface: "#F2F1EC"
    inverse-primary: "#6BBAC2"
  dark:
    primary: "#6BBAC2"
    on-primary: "#0A2B2E"
    primary-container: "#245D63"
    on-primary-container: "#EFF9FA"
    secondary: "#E69B6C"
    on-secondary: "#3D1C06"
    secondary-container: "#6B3816"
    on-secondary-container: "#FFDBC7"
    tertiary: "#E59EA7"
    on-tertiary: "#441A21"
    tertiary-container: "#6B373F"
    on-tertiary-container: "#FFD9DD"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#1D201C"
    on-background: "#E6E4DF"
    surface: "#1D201C"
    surface-dim: "#171A16"
    surface-bright: "#3C413A"
    surface-container-lowest: "#171A16"
    surface-container-low: "#232722"
    surface-container: "#292D28"
    surface-container-high: "#323730"
    surface-container-highest: "#3C413A"
    on-surface: "#E6E4DF"
    surface-variant: "#344244"
    on-surface-variant: "#BFCACA"
    outline: "#8B938B"
    outline-variant: "#454D44"
    inverse-surface: "#E6E4DF"
    inverse-on-surface: "#292D28"
    inverse-primary: "#245D63"
```

## Typography

Editorial contrast: **Cormorant Garamond** gives headlines and key numbers expressive, sculptural presence, **DM Sans** keeps body copy and controls effortless to scan mid-set, and **IBM Plex Mono** anchors weights, reps, doses, and dates in tabular alignment.

> **Offline-First Font Policy:** External CDN font links are intentionally omitted. Phase 2 defines these token stacks with graceful system fallbacks; self-hosted font files (e.g., `@fontsource`) will be bundled locally in Phase 5 so typography works 100% offline.

```yaml
typography:
  display-lg:
    fontFamily: "Cormorant Garamond"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Cormorant Garamond"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.3px
  headline-lg:
    fontFamily: "Cormorant Garamond"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Cormorant Garamond"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.1px
  title-lg:
    fontFamily: "Cormorant Garamond"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "DM Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "DM Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "DM Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "DM Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "DM Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "DM Sans"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.25px
  mono-lg:
    fontFamily: "IBM Plex Mono"
    fontSize: 18px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: -0.2px
  mono-md:
    fontFamily: "IBM Plex Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "IBM Plex Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Mobile uses a fluid single-column layout (`390px` reference frame) with `16px` page margins and generous `48px+` touch targets for one-handed gym logging. Desktop (`1280px` reference frame) uses a persistent left navigation rail (`240px`) paired with a `max-width: 1120px` fluid content grid. All spacing follows an `8px` base rhythm with a `4px` half-step.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Depth is conveyed through tonal paper layers (`surface` `#ECEAE4` -> `surface-container-low` `#E5E2DB` -> `surface-container-lowest` `#F8F7F4` in light mode; `#1D201C` -> `#232722` -> `#171A16` in dark mode) and soft, warm ambient shadows on active cards (`0 2px 12px rgba(27, 28, 25, 0.05)`). Borders are subtle (`outline-variant` at low emphasis) and never paired with heavy drop shadows.

## Shapes

Architectural geometry: outer exercise and metric cards use crisp `12px` corners (`xl`), buttons and inner set rows use `4px`–`6px` corners (`sm`–`md`), and status pills or segmented tabs use `full`.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 6px
  lg: 10px
  xl: 12px
  full: 9999px
```

## Motion & Micro-interaction

Motion is tactile and immediate. Tapping a set to log it responds within `100ms`, while expanding an exercise accordion or opening a sheet uses a smooth `220ms` deceleration. Nothing loops or pulses unless actively syncing on the LAN.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Calm, matter-of-fact, and kind. No hype, no exclamation marks, no guilt.
- **Capitalisation:** Sentence case across all headings, buttons, tabs, and labels.
- **Terminology:** "Session" (never "workout" for non-gym activities), "Last time" (never "Target" or "Goal to beat"), "Swap for today" (makes clear the routine stays unchanged), "Saved on device" / "Synced on home Wi-Fi".
- **Action labels:** Verb-first and concrete ("Log 60 × 8", "Swap exercise", "Log weigh-in", "Record shot").
- **Numbers & dates:** Metric units (`kg`, `cm`, `mg`) with `tabular-nums` in `IBM Plex Mono`. Dates use concise day-month format (`13 Dec`, `24 Nov`).

## Stitch Reference

Screen explorations and reference sticker sheets live in Stitch project `2171915992663490304` and are intentionally deferred until Phase 5 feature implementation. Concrete CSS custom properties and SCSS variables derived from this document live in [`src/styles/tokens.scss`](./src/styles/tokens.scss) and [`src/styles/_variables.scss`](./src/styles/_variables.scss).
