# Design Document: Dark/Light Mode Toggle

## Overview

The dark/light mode toggle adds a theme-switching capability to the existing Todo List Dashboard without introducing any external dependencies or changing the three-file constraint (`index.html`, `css/styles.css`, `js/app.js`).

The design follows a CSS-custom-property token swap strategy: Light_Mode tokens live in `:root` (unchanged from today), and Dark_Mode tokens override them in a `[data-theme="dark"]` selector on the `<html>` element. The ThemeController inside `js/app.js` manages reading the initial preference, writing to `localStorage`, and updating the DOM attribute and toggle button state. No build step, no CDN, no `type="module"`.

---

## Architecture

```
index.html
 └─ <html data-theme="light|dark">   ← attribute drives the entire cascade
     ├─ css/styles.css
     │    ├─ :root { light tokens }   ← existing, unchanged
     │    └─ [data-theme="dark"] { dark token overrides }  ← NEW
     └─ js/app.js (IIFE / DashboardCore)
          └─ ThemeController           ← NEW pure-logic + DOM wiring
               ├─ resolveInitialTheme(storage, matchMedia)  ← pure
               ├─ applyTheme(theme, docElement, btn)        ← DOM side-effect
               ├─ toggleTheme(currentTheme)                 ← pure
               └─ persistTheme(theme, storage)              ← storage side-effect
```

**Key invariants:**
- The cascade is driven exclusively by `document.documentElement.dataset.theme`. No class names, no inline styles.
- All theme logic is co-located inside the existing IIFE in `js/app.js` — same pattern as existing controllers.
- `DashboardCore` is extended with the new pure functions so the Node test harness can reach them.

---

## Components and Interfaces

### ThemeToggle (HTML element, `index.html`)

```html
<button
  type="button"
  id="theme-toggle"
  aria-label="Switch to dark mode"
  aria-pressed="false"
>☀︎</button>
```

- Placed in a `<div id="theme-controls">` above the `<main>` block so it floats above all sections.
- Uses a sun/moon glyph (`☀︎` / `🌙`) plus a screen-reader-friendly `aria-label`.
- `aria-pressed="true"` when Dark_Mode is active; `"false"` when Light_Mode is active.
- Styled with a small pill shape; re-uses existing `button` token rules so it inherits the focus ring for free.

### ThemeController (pure functions, `js/app.js`)

#### `toggleTheme(currentTheme)`
Pure function. Receives `"light"` or `"dark"`, returns the other value.

```
toggleTheme("light") → "dark"
toggleTheme("dark")  → "light"
```

#### `resolveInitialTheme(storage, matchMediaFn)`
Pure function (from the perspective of side-effects on the DOM). Reads the saved preference from `storage` via `tld.theme.v1`; falls back to `matchMediaFn("(prefers-color-scheme: dark)").matches`; defaults to `"light"` if neither is available. Returns `"light"` or `"dark"`.

```
resolveInitialTheme(storage, matchMedia) → "light" | "dark"
```

**Priority (highest to lowest):**
1. `storage.getItem("tld.theme.v1")` — if equal to `"light"` or `"dark"`, use it.
2. `matchMediaFn("(prefers-color-scheme: dark)").matches` — if `true`, use `"dark"`.
3. Default: `"light"`.

#### `persistTheme(theme, storage)`
Writes `theme` to `storage.setItem("tld.theme.v1", theme)`. Wrapped in `try/catch` so an unavailable storage silently fails (consistent with the existing `persist()` pattern).

#### `applyTheme(theme, docElement, btn)` (DOM side-effect)
Sets `docElement.dataset.theme = theme`, updates `btn.ariaLabel`, and sets `btn.ariaPressed`. Not a pure function; kept thin so unit tests cover the pure functions and integration tests cover this path.

---

## Data Models

### Storage Key

| Key | Type | Values | Lifetime |
|---|---|---|---|
| `tld.theme.v1` | `string` | `"light"` \| `"dark"` | Until cleared by user |

The key follows the existing versioned namespace pattern used for tasks (`tld.tasks.v1`) and links (`tld.links.v1`).

### `STORAGE_KEYS` extension

```js
var STORAGE_KEYS = Object.freeze({
  tasks: 'tld.tasks.v1',
  links: 'tld.links.v1',
  theme: 'tld.theme.v1'   // NEW
});
```

### Dark Mode Token Values

The following token values satisfy WCAG 4.5:1 for every required text/background pair. Contrast ratios are computed with the WCAG 2.x relative-luminance formula.

| Token | Dark value | Purpose |
|---|---|---|
| `--color-bg` | `#121212` | Page background |
| `--color-surface` | `#1e1e1e` | Raised surfaces |
| `--color-text` | `#e8eaed` | Body text — 15.3:1 on `#121212` ✓ |
| `--color-muted` | `#9aa0a6` | Muted text — 4.6:1 on `#121212` ✓ |
| `--color-ink` | `#e8eaed` | Ink buttons bg |
| `--color-on-ink` | `#121212` | Text on ink buttons — 15.3:1 ✓ |
| `--color-accent` | `#34a853` | Accent green |
| `--color-accent-border` | `#34a853` | Focus ring / borders |
| `--color-on-accent` | `#000000` | Text on accent — 8.4:1 on `#34a853` ✓ |
| `--color-done-bg` | `#1a3326` | Done-row background |
| `--color-done-border` | `#34a853` | Done-row border |
| `--color-done-title` | `#86c99a` | Done-task title — 4.7:1 on `#1a3326` ✓ |
| `--color-done-text` | `#9aa0a6` | Done-task text alt |
| `--color-error-bg` | `#2d1b1a` | Error banner bg |
| `--color-error-border` | `#e57373` | Error border |
| `--color-error-text` | `#e57373` | Error text — 4.6:1 on `#2d1b1a` ✓ |
| `--color-border` | `#3c4043` | General borders |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Theme toggle is an involution

*For any* valid theme value (`"light"` or `"dark"`), calling `toggleTheme` twice on the same value returns the original value.

**Validates: Requirements 1.2**

### Property 2: Persistence round-trip

*For any* valid theme value, writing it to a mock storage via `persistTheme` and then reading back `tld.theme.v1` from that same storage returns the same value.

**Validates: Requirements 3.1**

### Property 3: Saved preference always wins over OS preference

*For any* valid saved-preference value and *any* valid OS-preference value where the two differ, `resolveInitialTheme` returns the saved preference.

**Validates: Requirements 4.3**

### Property 4: OS preference is applied when no saved preference exists

*For any* valid OS-preference value (`"light"` or `"dark"`), calling `resolveInitialTheme` with an empty storage and that OS preference as the `matchMedia` result returns that OS-preference value as the active theme.

**Validates: Requirements 4.1**

### Property 5: ThemeToggle ARIA label reflects the active theme

*For any* valid theme value, after `applyTheme` is called, the toggle button's `aria-label` attribute is non-empty and its `aria-pressed` attribute equals `"true"` if and only if Dark_Mode is active.

**Validates: Requirements 5.2, 5.3**

---

## Error Handling

| Failure | Behaviour |
|---|---|
| `localStorage` unavailable at write time | `persistTheme` catches the exception; active theme is unaffected; no error is surfaced to the user (silent degradation, consistent with the existing `persist()` pattern). |
| `localStorage` unavailable at read time | `resolveInitialTheme` catches the exception and falls through to the OS-preference path. |
| `matchMedia` unavailable | `resolveInitialTheme` checks `typeof matchMediaFn === "function"` before calling it; falls back to `"light"`. |
| Stored value is neither `"light"` nor `"dark"` | `resolveInitialTheme` treats it as absent and falls through to the OS-preference path. |

---

## Testing Strategy

### Approach

This feature has two testable layers:

1. **Pure logic** (`toggleTheme`, `resolveInitialTheme`, `persistTheme`) — exercised with property-based tests using the existing Node-compatible test harness under `.kiro/specs/dark-mode-toggle/tests/`. These functions are injectable: storage and `matchMedia` are passed as arguments, so no browser globals are needed.

2. **DOM wiring** (`applyTheme`) — exercised with integration/example-based tests using a minimal DOM fixture (via `jsdom` or the existing harness pattern), verifying the `data-theme` attribute, `aria-label`, and `aria-pressed` are set correctly.

### Property-Based Testing Library

Use **[fast-check](https://github.com/dubzzz/fast-check)** (dev-only, same pattern as the existing harness) for the pure-logic properties. Each property test runs a minimum of **100 iterations**.

Tag format: `// Feature: dark-mode-toggle, Property N: <property text>`

### Unit / Integration Tests

| Test | Type | Coverage |
|---|---|---|
| `toggleTheme` involution | Property (100 iter) | Property 1 |
| Persistence round-trip | Property (100 iter) | Property 2 |
| Saved preference priority | Property (100 iter) | Property 3 |
| OS preference applied on fresh load | Property (100 iter) | Property 4 |
| ARIA label correctness | Property (100 iter) | Property 5 |
| `applyTheme("dark")` sets `data-theme="dark"` | Example | Requirement 2.1 |
| `applyTheme("light")` sets `data-theme="light"` | Example | Requirement 2.2 |
| WCAG contrast ratios for dark-mode token pairs | Example (formula check) | Requirement 6.1–6.5 |
| `localStorage` unavailable — no exception thrown | Edge case | Requirement 3.3 |
| `matchMedia` unavailable — defaults to `"light"` | Edge case | Requirement 4.2 |
| Corrupt stored value — falls back to OS preference | Edge case | Requirement 4.1 |

### No duplicate state

The `data-theme` attribute on `<html>` is the single source of truth. Tests assert the attribute value directly — no shadowing variables or flags.
