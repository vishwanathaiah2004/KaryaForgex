---
name: "KaryaAI Operations SaaS"
description: "Calm, dense, information-first B2B operations UI for Indian MSME factory owners and floor supervisors."
---

## Overview

KaryaAI is an everyday operations tool for Indian MSME factory owners and shop-floor supervisors. The visual language is **calm, dense, and information-first** (modeled after Samsara fleet ops, Linear, and Stripe Dashboard): warm neutral page canvas (`#F7F6F3`), crisp white cards (`#FFFFFF`) with 1px structural borders (`#E4E1DA`), a deep steel navy navigation sidebar (`#15202B`), and **amber (`#E39A2D`)** reserved strictly for the primary action and active alert.

Gradients, glows, neon, glassmorphism, decorative illustrations, sparkles, and fake KPI growth percentages are strictly prohibited.

## Colors

Light operations surfaces pair `#F7F6F3` (`light-surface`) with `#FFFFFF` (`light-surface-container`) and `#E4E1DA` (`light-outline`). The navigation sidebar and mobile shop-floor app use deep steel navy `#15202B` (`dark-surface`). Status colors—Red `#C93C3C` (`AT RISK`), Amber `#D98A1C` (`WATCH`), and Green `#2F8F5B` (`ON TRACK`)—always appear as small pill badges with text.

```yaml
colors:
  amber: "#E39A2D"
  on-amber: "#15202B"
  amber-tint: "#FEF3E2"
  on-amber-tint: "#5C3800"
  status-risk: "#C93C3C"
  on-status-risk: "#FFFFFF"
  status-risk-bg: "#FDECEC"
  on-status-risk-bg: "#8F1D1D"
  status-risk-dark-bg: "#3B1215"
  on-status-risk-dark-bg: "#FFD6D6"
  status-watch: "#D98A1C"
  on-status-watch: "#15202B"
  status-watch-bg: "#FEF4E4"
  on-status-watch-bg: "#7A4800"
  status-watch-dark-bg: "#332208"
  on-status-watch-dark-bg: "#FFE0B2"
  status-track: "#2F8F5B"
  on-status-track: "#151515"
  status-track-bg: "#EAF6EF"
  on-status-track-bg: "#165B37"
  status-track-dark-bg: "#0F2E1E"
  on-status-track-dark-bg: "#9BE5BC"
  light:
    primary: "#15202B"
    on-primary: "#FFFFFF"
    surface: "#F7F6F3"
    surface-container: "#FFFFFF"
    surface-container-high: "#EFEDE8"
    on-surface: "#15202B"
    on-surface-muted: "#5B6470"
    outline: "#E4E1DA"
  dark:
    primary: "#E39A2D"
    on-primary: "#15202B"
    surface: "#15202B"
    surface-container: "#1D2B39"
    surface-container-high: "#253545"
    on-surface: "#F7F6F3"
    on-surface-muted: "#9BA5B1"
    outline: "#2E3D4D"
```

## Typography

**Inter** is used for all headings, tables, transcripts, labels, and body copy. All order numbers, timestamps, piece counts, rates, and currency values use `tabular-nums`. Body copy sits at `13px–14px` for high-density operational scanning.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.4px
  headline-lg-mobile:
    fontFamily: "Inter"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.4px
```

## Layout & Spacing

Desktop screens (`1440px`) use a fixed `220px` dark navy left sidebar (`#15202B`) paired with a fluid operations workspace (`#F7F6F3`). Spacing follows a strict `8px` grid (`4px` half-step for compact table cells). Mobile screens (`390px`) use single-column layouts with thumb-reachable primary controls.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
```

## Elevation & Depth

Flat tonal surfaces separated by `1px solid #E4E1DA` borders on light screens and `1px solid #2E3D4D` on dark surfaces. No gradients, no blur, and no heavy shadows; subtle shadows are reserved strictly for popovers.

## Shapes

Consistent `8px` corner radius across cards, buttons, tables, and inputs; `4px` for compact inner chips; `9999px` for status pill badges and live indicator dots.

```yaml
rounded:
  sm: 4px
  md: 8px
  lg: 8px
  full: 9999px
```

## Motion & Micro-interaction

State transitions on buttons and table rows complete in `100ms` with no decorative looping animations.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
```

## Voice & Content Strategy

- **Tone**: Factual, terse, operations-first—written for factory owners checking status 20 times a day.
- **Numbers**: Tabular numerals everywhere (`#482`, `300 / 800`, `18 / 42 per hr`, `14:31`, `₹1,600`).
- **Status**: Always rendered as small pill badges with `AT RISK`, `WATCH`, or `ON TRACK`.

## Components

- `components/button.html`
- `components/badge.html`
- `components/card.html`
- `components/banner.html`
- `components/typography.html`
