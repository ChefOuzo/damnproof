---
name: DamnProof web
description: High-contrast evidence tooling for developers who need reports they can defend.
colors:
  ink: "#0b0d0c"
  paper: "#f2f0e8"
  green: "#b8ff39"
  muted: "#c1c7bf"
  line: "#2b302d"
  red: "#ff6c5c"
  yellow: "#e9d45f"
typography:
  display:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(3.8rem, 9vw, 8.4rem)"
    fontWeight: 800
    lineHeight: 0.94
    letterSpacing: "-0.065em"
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.5
  label:
    fontFamily: "ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 800
    letterSpacing: "0.08em"
rounded:
  none: "0"
spacing:
  shell: "20px"
  section: "80px"
components:
  button-primary:
    backgroundColor: "{colors.green}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "13px 19px"
---

# DamnProof web design system

## Overview

The visual language is a blunt proof console: dark ink, warm paper, electric green action, and compact monospace labels. It should feel direct and inspectable rather than ornamental. The high contrast supports a product whose job is to expose evidence gaps quickly.

**Key characteristics:** editorial scale, hard borders, square geometry, restrained motion, and findings that read like an instrument panel.

## Colors

Use the dark ink background as the field, paper for primary reading text, and green for actions and positive policy signals. Red is reserved for failures and secrets; yellow marks caution or unresolved evidence.

## Typography

Inter and system sans-serif provide the primary voice. Monospace is reserved for report paths, statuses, evidence, and compact labels.

### Hierarchy

- **Display** (800, clamp 3.8rem–8.4rem, tight tracking): make the product promise unmistakable.
- **Headline** (clamp 2.5rem–5rem, tight tracking): introduce a section or major result.
- **Body** (1rem–1.2rem, 1.5 line-height): explain the next decision without hype.
- **Label** (0.72rem–0.85rem, uppercase, tracked): classify status, severity, and navigation.

## Layout

Use a centered shell capped at 1120px with 20px side gutters. Sections use generous vertical spacing around 80px, with two-column grids collapsing to one column at 760px. Keep action groups close to the promise they support.

## Elevation & Depth

The system is mostly flat: borders and tonal blocks establish structure. The report card uses one deliberate offset shadow (`12px 12px 0 #222923`) as a physical proof artifact; do not add generic soft shadows elsewhere.

## Shapes

Use square corners and 1px borders. Green fills and red/yellow status colors carry meaning; avoid decorative gradients, rounded pills, or glow effects except for the small circular status indicator.

## Components

Buttons are compact, square, high-contrast actions with a 1px green border. Primary buttons use green on ink and lift by 2px on hover; focus-visible states use a 3px green outline with a 4px offset.

Cards are bordered, dark tonal panels with generous internal padding. Featured plan cards invert to green with ink text and remain legible on small screens.

Navigation is a quiet flex row with muted links and green hover states; it wraps at 760px so links remain reachable rather than disappearing.

Finding labels use red for high/critical, yellow for medium, and green for policy signals. The finding body remains readable and redacted values never become decorative emphasis.

## Do's and Don'ts

### Do:

- **Do** use the established ink, paper, green, muted, line, red, and yellow tokens.
- **Do** preserve square geometry, 1px borders, and the 760px responsive breakpoint.
- **Do** make evidence status visible through labels and text, not color alone.
- **Do** honor `prefers-reduced-motion` and keep focus-visible outlines prominent.

### Don't:

- **Don't** introduce gradients, soft generic shadows, or rounded SaaS-card styling.
- **Don't** use green for failures or red for ordinary navigation.
- **Don't** hide navigation or finding context on narrow screens.
