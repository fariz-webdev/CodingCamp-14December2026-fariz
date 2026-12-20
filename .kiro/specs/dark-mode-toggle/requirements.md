# Requirements Document

## Introduction

This feature adds a dark/light mode toggle to the existing Todo List Dashboard — a single-page vanilla HTML/CSS/JS app with four sections: Greeting, Focus Timer, Todo List, and Quick Links. The toggle lets users switch the page's color scheme between a light palette and a dark palette. The chosen mode persists across reloads via `localStorage`, and on first load the page respects the operating system's `prefers-color-scheme` media query when no saved preference exists. All color pairs in both modes satisfy WCAG 2.x 4.5:1 contrast for body text.

## Glossary

- **Dashboard**: The single-page application defined by `index.html`, `css/styles.css`, and `js/app.js`.
- **ThemeController**: The JavaScript logic (inside `js/app.js`) responsible for reading, writing, and applying the color-scheme preference.
- **ThemeToggle**: The interactive control rendered in `index.html` that the user activates to switch between light mode and dark mode.
- **Light_Mode**: The color scheme defined by the existing `:root` CSS custom properties (white/light-grey backgrounds, dark text).
- **Dark_Mode**: The alternative color scheme defined by the `[data-theme="dark"]` CSS attribute selector, providing dark backgrounds and light text.
- **Active_Theme**: The color scheme currently applied to the page, expressed as the `data-theme` attribute on `<html>` (`"light"` or `"dark"`).
- **Saved_Preference**: The string `"light"` or `"dark"` stored in `localStorage` under the key `tld.theme.v1`.
- **OS_Preference**: The color scheme signalled by the browser's `prefers-color-scheme` media query (`"light"` or `"dark"`).
- **WCAG_Contrast**: A contrast ratio of at least 4.5:1 calculated with the WCAG 2.x relative-luminance formula.

---

## Requirements

### Requirement 1: Theme Toggle Control

**User Story:** As a user, I want a visible toggle control on the dashboard, so that I can switch between light mode and dark mode at any time.

#### Acceptance Criteria

1. THE Dashboard SHALL render a ThemeToggle control that is visible in the page layout at all times, independent of which section is in view.
2. WHEN the user activates the ThemeToggle, THE ThemeController SHALL switch the Active_Theme from Light_Mode to Dark_Mode if Light_Mode is currently active, or from Dark_Mode to Light_Mode if Dark_Mode is currently active.
3. THE ThemeToggle SHALL display a text label or icon that communicates the mode that will be applied upon activation (e.g., "Switch to dark mode" when Light_Mode is active).
4. WHEN the Active_Theme changes, THE ThemeToggle SHALL update its visible label or icon to reflect the new state.

---

### Requirement 2: Applying the Color Scheme

**User Story:** As a user, I want the entire page to change colors when I toggle the mode, so that all sections are consistently styled.

#### Acceptance Criteria

1. WHEN Dark_Mode is active, THE Dashboard SHALL apply the `data-theme="dark"` attribute to the `<html>` element.
2. WHEN Light_Mode is active, THE Dashboard SHALL apply the `data-theme="light"` attribute to the `<html>` element (or omit the attribute entirely, since `:root` defaults to Light_Mode).
3. THE Dashboard SHALL define all Dark_Mode color tokens exclusively through CSS custom properties overridden in the `[data-theme="dark"]` selector, with no hardcoded color values in any other rule.
4. WHEN Dark_Mode is active, THE Dashboard SHALL apply Dark_Mode color tokens to every section — Greeting, Focus Timer, Todo List, and Quick Links — without any section retaining a Light_Mode color.

---

### Requirement 3: Persistence Across Reloads

**User Story:** As a user, I want the dashboard to remember my mode preference, so that I do not have to re-select it every time I open the page.

#### Acceptance Criteria

1. WHEN the user activates the ThemeToggle, THE ThemeController SHALL write the Active_Theme string (`"light"` or `"dark"`) to `localStorage` under the key `tld.theme.v1`.
2. WHEN the page loads and a Saved_Preference exists in `localStorage`, THE ThemeController SHALL apply that Saved_Preference as the initial Active_Theme before the page is painted.
3. WHEN `localStorage` is unavailable (e.g., in a sandboxed context), THE ThemeController SHALL fall back to the OS_Preference without throwing an error or degrading any other page functionality.

---

### Requirement 4: OS Preference Detection

**User Story:** As a user, I want the dashboard to default to my operating-system color scheme on first visit, so that the initial appearance matches my system settings without any manual action.

#### Acceptance Criteria

1. WHEN the page loads and no Saved_Preference exists in `localStorage`, THE ThemeController SHALL read the OS_Preference via the `prefers-color-scheme` media query and apply it as the initial Active_Theme.
2. WHEN the page loads and no Saved_Preference exists and the OS_Preference cannot be determined, THE ThemeController SHALL default to Light_Mode.
3. WHEN a Saved_Preference exists, THE ThemeController SHALL use the Saved_Preference and SHALL NOT override it with the OS_Preference.

---

### Requirement 5: Accessibility

**User Story:** As a user who relies on a keyboard or assistive technology, I want the ThemeToggle to be fully operable without a mouse and to be correctly described to screen readers, so that the feature is accessible to all users.

#### Acceptance Criteria

1. THE ThemeToggle SHALL be a native `<button>` element so that it is reachable and activatable via keyboard alone.
2. THE ThemeToggle SHALL carry an `aria-label` or `aria-pressed` attribute that accurately describes its current state and purpose to assistive technologies.
3. WHEN the Active_Theme changes, THE ThemeController SHALL update the ThemeToggle's ARIA attributes to reflect the new Active_Theme.
4. THE ThemeToggle SHALL display a visible focus indicator that meets the existing dashboard focus style (a 2 px solid outline using `--color-accent-border`).
5. THE ThemeToggle's focus indicator SHALL be visible in both Light_Mode and Dark_Mode.

---

### Requirement 6: WCAG Contrast for Dark Mode Colors

**User Story:** As a user with low vision, I want the dark mode colors to remain sufficiently contrasted, so that text is legible in dark mode.

#### Acceptance Criteria

1. WHEN Dark_Mode is active, THE Dashboard SHALL render body text (`--color-text` on `--color-bg`) at a WCAG_Contrast ratio of at least 4.5:1.
2. WHEN Dark_Mode is active, THE Dashboard SHALL render muted text (`--color-muted` on `--color-bg`) at a WCAG_Contrast ratio of at least 4.5:1.
3. WHEN Dark_Mode is active, THE Dashboard SHALL render accent-on-accent-background text (`--color-on-accent` on `--color-accent`) at a WCAG_Contrast ratio of at least 4.5:1.
4. WHEN Dark_Mode is active, THE Dashboard SHALL render done-task title text (`--color-done-title` on `--color-done-bg`) at a WCAG_Contrast ratio of at least 4.5:1.
5. WHEN Dark_Mode is active, THE Dashboard SHALL render error text (`--color-error-text` on `--color-error-bg`) at a WCAG_Contrast ratio of at least 4.5:1.
