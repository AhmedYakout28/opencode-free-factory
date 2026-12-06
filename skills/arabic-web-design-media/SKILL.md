---
name: arabic-web-design-media
description: Craft non-generic Arabic RTL editorial web interfaces with paired typography, high contrast, and authentic visual assets instead of gray placeholders. Use when building marketing, agency, landing, or UI projects.
compatibility: opencode
metadata:
  tier: S
  category: design-and-media
---

# Arabic Web Design & Media Protocol

1. **Typography & RTL Integrity**:
   - Set `<html lang="ar" dir="rtl">`, pair a distinct heading face (`Cairo` or `IBM Plex Sans Arabic`) with a crisp body face (`Tajawal` or `IBM Plex Sans Arabic`), and apply `dir="ltr"` isolation (`unicode-bidi: isolate`) on phone numbers, URLs, emails, and tabular metrics.
   - Maintain WCAG AA contrast (`>= 4.5:1` body text, `>= 3:1` headings/UI).
2. **Anti-AI-Slop Visual Restraint**:
   - Use 1 dominant neutral surface, 1 deep ink primary, and 1 deliberate brand accent (avoid purple/cyan neon gradients, cluttered icon-in-circle walls, and gimmicky hover bounce).
   - Prioritize breathing room, scannable hierarchy, and localized domain copy tailored to the user's real market.
3. **Real Visuals & Media Policy (Ban Generic Gray Placeholders)**:
   - Never recycle a single generic `placeholder.svg` across service, portfolio, or branch cards.
   - For each service/hero/case study, EITHER (a) author dedicated editorial SVG artwork/diagrams matching the brand palette (`svg` per service with distinct geometry) OR (b) fetch/bind verified royalty-free photography URLs (Unsplash/Pexels) with explicit aspect ratios, `loading="lazy"`, Arabic `alt` text, and an inline branded SVG fallback on `onError`.
   - Flag any demo domain, phone number, or sample testimonial once in a concise `PRE-LAUNCH CHECKLIST` inside `README.md`.
