---
name: Synchrony Core
colors:
  surface: '#fff7fb'
  surface-dim: '#e0d8dc'
  surface-bright: '#fff7fb'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#faf1f6'
  surface-container: '#f4ecf0'
  surface-container-high: '#eee6ea'
  surface-container-highest: '#e8e0e5'
  on-surface: '#1e1b1e'
  on-surface-variant: '#444657'
  inverse-surface: '#332f33'
  inverse-on-surface: '#f7eff3'
  outline: '#757688'
  outline-variant: '#c4c5da'
  surface-tint: '#2142fd'
  primary: '#002ad9'
  on-primary: '#ffffff'
  primary-container: '#2545ff'
  on-primary-container: '#d7daff'
  inverse-primary: '#bbc3ff'
  secondary: '#505a98'
  on-secondary: '#ffffff'
  secondary-container: '#b0baff'
  on-secondary-container: '#3e4885'
  tertiary: '#005438'
  on-tertiary: '#ffffff'
  tertiary-container: '#006f4b'
  on-tertiary-container: '#68f5b8'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#dfe0ff'
  primary-fixed-dim: '#bbc3ff'
  on-primary-fixed: '#000d60'
  on-primary-fixed-variant: '#0029d2'
  secondary-fixed: '#dee0ff'
  secondary-fixed-dim: '#bbc3ff'
  on-secondary-fixed: '#081351'
  on-secondary-fixed-variant: '#38427e'
  tertiary-fixed: '#6ffbbe'
  tertiary-fixed-dim: '#4edea3'
  on-tertiary-fixed: '#002113'
  on-tertiary-fixed-variant: '#005236'
  background: '#fff7fb'
  on-background: '#1e1b1e'
  surface-variant: '#e8e0e5'
  background-alt: '#FAFAFA'
  status-active: '#10B981'
  status-alert: '#FF7E67'
  border-subtle: '#E5E7EB'
typography:
  display-lg:
    fontFamily: Inter
    fontSize: 48px
    fontWeight: '700'
    lineHeight: 56px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.01em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
  headline-md:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
  body-lg:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '400'
    lineHeight: 28px
  body-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  label-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '500'
    lineHeight: 20px
  label-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.05em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  base: 8px
  container-max: 1280px
  gutter: 24px
  margin-mobile: 16px
  margin-desktop: 40px
---

## Brand & Style

The design system is engineered for high-performance employee management, balancing corporate reliability with a modern, human-centric interface. Inspired by the clarity of premium SaaS platforms, the aesthetic prioritizes "invisible" utility—where the UI recedes to highlight user data—while using vibrant accents to provide clear feedback and emotional warmth.

The style is **Corporate Modern with Glassmorphism influences**. It utilizes a "Surface-First" approach: clean white planes, soft depth through multi-layered shadows, and a sophisticated use of indigo to establish authority. The emotional response should be one of "effortless control," transforming the chore of time tracking into a seamless, high-end digital experience.

## Colors

The palette centers on **Deep Indigo (#0C1754)** and **Electric Blue (#2545FF)** to create a sense of professional trust and technological precision. 

- **Primary & Secondary:** Use the Electric Blue for primary actions and brand moments. The Deep Indigo is reserved for high-level navigation and primary headings to provide grounding.
- **Semantic Accents:** **Emerald Green (#10B981)** is the dedicated "Active" state color, used for running timers and successful submissions. **Soft Coral (#FF7E67)** provides a non-aggressive but clear alert state for missed punches or overtime warnings.
- **Surface Strategy:** Use white (#FFFFFF) as the primary surface color, paired with a faint gray (#FAFAFA) for background groupings to create a clear "card-on-canvas" distinction.

## Typography

This design system relies exclusively on **Inter** to maintain a systematic and utilitarian feel. The hierarchy is established through significant weight shifts rather than font variety.

- **Headlines:** Use Semi-Bold (600) and Bold (700) weights with slightly tightened letter spacing to create a high-impact, "locked-in" appearance.
- **Body:** Standard body text uses Regular (400) for maximum readability. 
- **Data Labels:** Use Medium (500) or Semi-Bold (600) at smaller sizes (12px-14px) for UI metadata, status chips, and table headers. All-caps should be reserved strictly for `label-sm` to denote secondary categories.

## Layout & Spacing

The system follows a **12-column fluid grid** with a fixed maximum width for desktop to prevent line lengths from becoming unreadable.

- **Rhythm:** An 8px linear scale governs all padding and margins. 
- **Desktop:** 12 columns, 24px gutters, and 40px outer margins.
- **Tablet:** 8 columns, 16px gutters, 24px outer margins.
- **Mobile:** 4 columns, 16px gutters, 16px outer margins.
- **Grouping:** Use generous whitespace (32px-48px) between major functional sections (e.g., between the "Clock In" widget and the "Weekly Summary" table) to reduce cognitive load.

## Elevation & Depth

Hierarchy is communicated through **Tonal Layering** and **Ambient Shadows**. This design system avoids harsh borders in favor of soft depth cues.

- **Level 0 (Canvas):** The base background layer (#FAFAFA).
- **Level 1 (Cards):** Standard white cards with a "Natural" shadow: `0px 4px 20px rgba(12, 23, 84, 0.05)`.
- **Level 2 (Interactive/Hover):** Elevated state for cards or buttons on hover, utilizing a more pronounced shadow: `0px 10px 30px rgba(12, 23, 84, 0.10)`.
- **Glassmorphism:** Navigation sidebars and modals should use a `blur(12px)` backdrop with a semi-transparent white fill (opacity 80-90%) to maintain context of the underlying data.

## Shapes

The shape language is **Rounded (0.5rem base)**. This softens the professional tone, making the application feel more approachable and modern.

- **Primary Elements:** Buttons, input fields, and standard cards use the 0.5rem (8px) radius.
- **Large Containers:** Dashboard widgets and main content areas use `rounded-lg` (1rem / 16px).
- **Status Pills:** Status indicators and tags should use a fully rounded/pill shape to distinguish them from interactive buttons.

## Components

- **Buttons:** Primary buttons use the Electric Blue fill with white text. Ghost buttons use a subtle indigo border. All buttons have a height of 44px for high tap-target accessibility.
- **Time-Tracking Cards:** These are the centerpiece. Use a Level 1 shadow, 16px padding, and a prominent display of the "Current Session" time in a Bold weight.
- **Input Fields:** Use a 1px border (#E5E7EB) that transitions to Electric Blue on focus. Labels must always be visible (never placeholder-only).
- **Status Chips:** Use low-saturation backgrounds with high-saturation text (e.g., light green background with Emerald Green text) for "Active," "Clocked Out," or "On Break."
- **Data Visualization:** Charts should use the primary blue for the main data line and Emerald Green for "goal" or "planned" thresholds. Grid lines in charts should be extremely subtle (#F3F4F6).
- **Clock-In/Out Toggle:** A high-impact component with a distinct visual change. When "Clocked In," the button background should shift to Emerald Green with a subtle "pulse" animation.