# Implementation Plan: Dark/Light Mode Toggle

## Overview

Implement the dark/light mode toggle in three incremental steps: (1) add the pure ThemeController logic to `js/app.js`, (2) add the Dark_Mode CSS token overrides to `css/styles.css`, and (3) wire the toggle button into `index.html` and connect the DOM side-effects. Each step builds directly on the previous one, and the whole feature is complete once the three shipped files are updated — no new files are added to the page.

## Tasks

- [ ] 1. Add ThemeController pure functions to `js/app.js`
  - [-] 1.1 Implement `toggleTheme`, `resolveInitialTheme`, and `persistTheme`
    - Inside the existing IIFE, add `tld.theme.v1` to `STORAGE_KEYS`.
    - Implement `toggleTheme(currentTheme)`: returns `"dark"` when given `"light"` and `"light"` when given `"dark"`.
    - Implement `resolveInitialTheme(storage, matchMediaFn)`: reads `STORAGE_KEYS.theme` from `storage`; if the stored value is `"light"` or `"dark"` returns it; otherwise reads `matchMediaFn("(prefers-color-scheme: dark)").matches` (guarded with `typeof` check) and returns `"dark"` if true; defaults to `"light"`. Wraps the storage read in `try/catch`.
    - Implement `persistTheme(theme, storage)`: calls `storage.setItem(STORAGE_KEYS.theme, theme)` inside a `try/catch`; silently swallows exceptions (consistent with existing `persist()` pattern).
    - Expose all three functions on `DashboardCore`.
    - _Requirements: 1.2, 3.1, 3.2, 3.3, 4.1, 4.2, 4.3_

  - [ ]* 1.2 Write property test: theme toggle is an involution
    - **Property 1: Theme toggle is an involution**
    - **Validates: Requirements 1.2**
    - Use fast-check `fc.oneof(fc.constant("light"), fc.constant("dark"))` as the arbitrary.
    - Assert `toggleTheme(toggleTheme(x)) === x` for all generated values.
    - Tag: `// Feature: dark-mode-toggle, Property 1: theme toggle is an involution`

  - [ ]* 1.3 Write property test: persistence round-trip
    - **Property 2: Persistence round-trip**
    - **Validates: Requirements 3.1**
    - Use an in-memory storage mock (plain object with `getItem`/`setItem`).
    - Assert `persistTheme(x, mock); mock.getItem("tld.theme.v1") === x` for all generated theme values.
    - Tag: `// Feature: dark-mode-toggle, Property 2: persistence round-trip`

  - [ ]* 1.4 Write property test: saved preference always wins over OS preference
    - **Property 3: Saved preference always wins over OS preference**
    - **Validates: Requirements 4.3**
    - Generate pairs `(saved, os)` where `saved !== os`.
    - Assert `resolveInitialTheme(mockStorage(saved), mockMedia(os)) === saved`.
    - Tag: `// Feature: dark-mode-toggle, Property 3: saved preference always wins`

  - [ ]* 1.5 Write property test: OS preference applied on fresh load
    - **Property 4: OS preference applied on fresh load**
    - **Validates: Requirements 4.1**
    - Generate any valid OS preference value; use an empty storage mock.
    - Assert `resolveInitialTheme(emptyStorage, mockMedia(os)) === os`.
    - Tag: `// Feature: dark-mode-toggle, Property 4: OS preference applied on fresh load`

  - [ ]* 1.6 Write edge-case tests for ThemeController error paths
    - Test: throwing storage at read time → no exception, falls back to OS preference.
    - Test: `matchMedia` unavailable (`null`) → defaults to `"light"`.
    - Test: stored value is neither `"light"` nor `"dark"` → falls back to OS preference.
    - _Requirements: 3.3, 4.2_

- [~] 2. Checkpoint — ensure all ThemeController tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 3. Add Dark_Mode CSS token overrides to `css/styles.css`
  - [~] 3.1 Add `[data-theme="dark"]` token block
    - Add a `[data-theme="dark"]` rule block after the existing `:root` block.
    - Override all color tokens with the dark-mode values from the design document's token table.
    - Do not change any other rule — only add the new selector block.
    - Verify that no rule in the file uses hardcoded hex colors outside of `:root` or `[data-theme="dark"]`.
    - _Requirements: 2.3, 2.4, 6.1, 6.2, 6.3, 6.4, 6.5_

  - [ ]* 3.2 Write example tests: WCAG contrast ratios for dark-mode pairs
    - Implement a `wcagContrast(hex1, hex2)` helper in the test file using the WCAG 2.x relative-luminance formula.
    - Assert contrast >= 4.5 for each pair: `--color-text` / `--color-bg`, `--color-muted` / `--color-bg`, `--color-on-accent` / `--color-accent`, `--color-done-title` / `--color-done-bg`, `--color-error-text` / `--color-error-bg`.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

- [ ] 4. Add ThemeToggle button to `index.html` and wire DOM side-effects in `js/app.js`
  - [~] 4.1 Add `#theme-toggle` button to `index.html` and position it in `css/styles.css`
    - In `index.html`, add `<div id="theme-controls"><button type="button" id="theme-toggle" aria-label="Switch to dark mode" aria-pressed="false">&#9728;&#65038;</button></div>` immediately before `<main>`.
    - Add a `#theme-controls` rule in `css/styles.css` for top-right fixed positioning.
    - _Requirements: 1.1, 5.1, 5.4, 5.5_

  - [~] 4.2 Implement `applyTheme` and boot/click wiring in `js/app.js`
    - In the DOM-wiring section of `js/app.js`, implement `applyTheme(theme, docElement, btn)`: sets `docElement.dataset.theme`, updates `btn.setAttribute("aria-pressed", ...)`, and updates `btn.setAttribute("aria-label", ...)` with `"Switch to light mode"` or `"Switch to dark mode"` as appropriate.
    - In the boot sequence of `js/app.js`, call `resolveInitialTheme` using `resolveStorage(undefined)` and `window.matchMedia`, then call `applyTheme` with the result.
    - Add a `click` event listener on `#theme-toggle` that calls `toggleTheme`, then `persistTheme`, then `applyTheme`.
    - _Requirements: 1.2, 1.3, 1.4, 2.1, 2.2, 3.1, 3.2, 5.2, 5.3_

  - [ ]* 4.3 Write property test: ThemeToggle ARIA label reflects active theme
    - **Property 5: ThemeToggle ARIA label reflects the active theme**
    - **Validates: Requirements 5.2, 5.3**
    - Use a minimal DOM stub (`{ dataset: {}, setAttribute() {}, getAttribute() {} }`).
    - For any generated theme value, after `applyTheme(theme, docStub, btnStub)`, assert `btnStub.getAttribute("aria-pressed") === (theme === "dark" ? "true" : "false")` and `btnStub.getAttribute("aria-label")` is a non-empty string.
    - Tag: `// Feature: dark-mode-toggle, Property 5: ThemeToggle ARIA label reflects active theme`

  - [ ]* 4.4 Write example tests: `applyTheme` DOM attribute
    - Test: `applyTheme("dark", ...)` sets `docElement.dataset.theme === "dark"`.
    - Test: `applyTheme("light", ...)` sets `docElement.dataset.theme === "light"`.
    - _Requirements: 2.1, 2.2_

- [~] 5. Final checkpoint — ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Each task references specific requirements for traceability.
- The shipped files (`index.html`, `css/styles.css`, `js/app.js`) are the only files that change — no new files are added to the page.
- The test harness lives under `.kiro/specs/dark-mode-toggle/tests/` (dev-only); it must never be referenced by `index.html`.
- Property tests use fast-check (dev-only); the minimum iteration count per property is 100.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "1.5", "1.6"] },
    { "id": 2, "tasks": ["2"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["3.2", "4.1"] },
    { "id": 5, "tasks": ["4.2"] },
    { "id": 6, "tasks": ["4.3", "4.4"] },
    { "id": 7, "tasks": ["5"] }
  ]
}
```
