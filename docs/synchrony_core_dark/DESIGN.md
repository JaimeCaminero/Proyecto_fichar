---
name: Synchrony Core Dark
colors:
  surface: '#12131c'
  surface-dim: '#12131c'
  surface-bright: '#383843'
  surface-container-lowest: '#0c0e16'
  surface-container-low: '#1a1b24'
  surface-container: '#1e1f28'
  surface-container-high: '#282933'
  surface-container-highest: '#33343e'
  on-surface: '#e2e1ee'
  on-surface-variant: '#c4c5d9'
  inverse-surface: '#e2e1ee'
  inverse-on-surface: '#2f303a'
  outline: '#8e8fa2'
  outline-variant: '#444656'
  surface-tint: '#bbc3ff'
  primary: '#bbc3ff'
  on-primary: '#001e92'
  primary-container: '#3e5cff'
  on-primary-container: '#f4f2ff'
  inverse-primary: '#2748ee'
  secondary: '#bec6e0'
  on-secondary: '#283044'
  secondary-container: '#3f465c'
  on-secondary-container: '#adb4ce'
  tertiary: '#ffb598'
  on-tertiary: '#591d00'
  tertiary-container: '#c14800'
  on-tertiary-container: '#fff1ed'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#dee0ff'
  primary-fixed-dim: '#bbc3ff'
  on-primary-fixed: '#000f5c'
  on-primary-fixed-variant: '#002dcc'
  secondary-fixed: '#dae2fd'
  secondary-fixed-dim: '#bec6e0'
  on-secondary-fixed: '#131b2e'
  on-secondary-fixed-variant: '#3f465c'
  tertiary-fixed: '#ffdbcd'
  tertiary-fixed-dim: '#ffb598'
  on-tertiary-fixed: '#360f00'
  on-tertiary-fixed-variant: '#7e2c00'
  background: '#12131c'
  on-background: '#e2e1ee'
  surface-variant: '#33343e'
  status-active: '#10B981'
  status-warning: '#F59E0B'
  status-error: '#EF4444'
  charcoal-gray: '#121212'
  deep-navy: '#0B0F1A'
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
  gutter: 24px
  margin-mobile: 16px
  margin-desktop: 40px
  container-max: 1280px
---

## Brand & Style

This design system is a high-performance, dark-mode evolution of the core identity, engineered for professional environments where visual fatigue must be minimized during extended use. The aesthetic is **Corporate Modern with Glassmorphism influences**, shifting from the "invisible" utility of the light theme to a "command center" feel.

The interface leverages deep charcoal and navy foundations to create a sense of focused authority. By utilizing translucent layers and vibrant accent glows, the UI maintains a sense of depth and sophistication. The emotional response is one of precision, stability, and high-tech efficiency, transforming complex data management into a streamlined, cinematic experience.

## Colors

The color strategy moves away from pure black to a palette of **Deep Navy (#0B0F1A)** and **Charcoal Gray (#121212)** to maintain a premium, low-strain environment.

- **Primary & Secondary:** **Vibrant Blue (#3E5CFF)** serves as the primary action color, optimized for legibility against dark backgrounds. The **Secondary Navy (#0F172A)** provides structure for sidebar and navigation elements.
- **Semantic Accents:** Accessibility is prioritized with high-contrast indicators. **Emerald (#10B981)** denotes active status, while **Amber (#F59E0B)** is used for warnings.
- **Surface Strategy:** The system uses a tiered dark approach. The background is the darkest layer, with "containers" being slightly lighter to create a sense of physical stacking. Neutral grays are used for borders and secondary text to ensure the hierarchy is clear without excessive brightness.

## Typography

This system maintains the typographic integrity of the original core using **Inter**. In dark mode, font weights are slightly adjusted visually; we avoid thin weights to prevent "ink bleed" effects on high-brightness screens.

- **Legibility:** Headlines use Semi-Bold and Bold weights to anchor the page. White text is slightly softened to a high-contrast gray (#F1F5F9) for body copy to prevent ocular strain.
- **Data Display:** Data labels and metadata use `label-sm` in all-caps with increased letter spacing to ensure technical information remains scannable even at small sizes.

## Layout & Spacing

The layout utilizes a **12-column fluid grid** that prioritizes information density without crowding. The 8px linear scale ensures a consistent rhythm across all components.

- **Responsive Behavior:** Transitions occur at standard breakpoints (640px, 1024px). On mobile, margins tighten to 16px to maximize horizontal space for data tables.
- **Sectioning:** Major functional blocks are separated by 32px or 48px gaps. In this dark theme, space acts as a vital "separator" in the absence of high-contrast background shifts.

## Elevation & Depth

In dark mode, depth is communicated through **Tonal Layering** and **Luminance**. Higher-elevation elements are lighter in color, rather than relying solely on shadows.

- **Level 0 (Canvas):** The base layer using Deep Navy (#0B0F1A).
- **Level 1 (Surface):** Standard cards and widgets use Charcoal Gray (#121212).
- **Level 2 (Interactive):** Hovered or active elements shift to a slightly lighter gray (#1E293B) and gain a soft, blue-tinted ambient glow: `0px 10px 30px rgba(62, 92, 255, 0.15)`.
- **Glassmorphism:** Overlays and dropdowns use a `blur(16px)` with a 60% opacity fill of the secondary navy, creating a sophisticated "frosted obsidian" effect.

## Shapes

The shape language is **Rounded (0.5rem base)**, creating a professional yet approachable silhouette.

- **Standard Elements:** 0.5rem (8px) for buttons and inputs.
- **Large Containers:** 1rem (16px) for main dashboard panels.
- **Pills:** Status indicators use full rounding to distinguish them as non-interactive semantic markers.

## Components

- **Buttons:** Primary buttons use the Vibrant Blue (#3E5CFF). Ghost buttons use a 1px border of the primary blue with a subtle hover fill.
- **Input Fields:** Backgrounds should be darker than the container surface. Use a subtle 1px border (#334155) that illuminates to the primary blue on focus.
- **Status Chips:** For "Active" states, use a dark emerald background with high-vibrancy Emerald text. For "Warnings," use a dark amber base with high-vibrancy Amber text.
- **Cards:** Cards should have a subtle 1px border (#1E293B) to define edges where tonal shifts are minimal. 
- **Data Viz:** Use the primary blue for main trends. Grid lines must be very dark (#1E293B) to remain unobtrusive.
- **Interactive Toggles:** Large toggle switches for "Clock In/Out" should use a glow effect when active to provide immediate visual feedback in dark environments.