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

<!-- impeccable:design-map -->
Name: DamnProof web
Colors: ink #0b0d0c, paper #f2f0e8, green #b8ff39, muted #c1c7bf, line #2b302d, red #ff6c5c, yellow #e9d45f
Fonts: Inter (display, body); ui-monospace (label)
Type sizes: display clamp(3.8rem, 9vw, 8.4rem), body 1rem, label 0.75rem
Spacing: shell 20px, section 80px
Radius: none 0
Don't:
- Don't introduce gradients, soft generic shadows, or rounded SaaS-card styling.
- Don't use green for failures or red for ordinary navigation.
- Don't hide navigation or finding context on narrow screens.
Do:
- Do use the established ink, paper, green, muted, line, red, and yellow tokens.
- Do preserve square geometry, 1px borders, and the 760px responsive breakpoint.
- Do make evidence status visible through labels and text, not color alone.
- Do honor `prefers-reduced-motion` and keep focus-visible outlines prominent.
Full: .impeccable/design-full.md (read a section when you need its detail)
