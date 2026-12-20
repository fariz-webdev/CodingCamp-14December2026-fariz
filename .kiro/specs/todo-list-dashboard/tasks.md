# Implementation Plan: Todo List Dashboard

## Overview

Build the dashboard as exactly three shipped source files (`index.html`, `css/styles.css`, `js/app.js`) with a classic script tag, a pure `DashboardCore` logic namespace inside one IIFE, guarded Local Storage persistence under keys `tld.tasks.v1` and `tld.links.v1`, and timestamp-based timer accounting. Pure core logic (validation, collection operations, salutation selection, timer transitions, storage mapping) is implemented first and verified with property-based tests from a development-only harness under `.kiro/specs/todo-list-dashboard/tests/` that requires `js/app.js` directly under Node; the harness is never referenced by the shipped page. DOM controllers and rendering are wired afterward against the already-verified core, followed by static verification checks for the three-file layout and zero external references.

## Tasks

- [x] 1. Scaffold project structure and core namespace
  - Create `index.html`, `css/styles.css`, and `js/app.js` as the only source files, with `css/` and `js/` directories
  - In `js/app.js`, create the single IIFE exposing pure logic on `window.DashboardCore`, guard all DOM wiring behind `typeof document !== 'undefined'`, and add a `module.exports` branch for Node so the harness can `require` the shipped file
  - Define the Local Storage keys `tld.tasks.v1` and `tld.links.v1` and the shared id generator (`crypto.randomUUID()` with monotonic counter fallback)
  - _Requirements: 1.1, 1.2, 3.1_

- [x] 2. Implement pure core logic with property tests
  - [x] 2.1 Set up the development-only property-test harness
    - Create `.kiro/specs/todo-list-dashboard/tests/` with `package.json` declaring fast-check as a development dependency, a runner script (`npm test` executing all test files once, no watch mode), and a loader that requires the workspace's `js/app.js`
    - Ensure the harness directory is never referenced from `index.html` and adds no network dependency to the shipped app
    - _Requirements: 1.1, 1.3_

  - [x] 2.2 Implement task text validation predicates
    - Implement `isTaskTextValid(text)` and `taskTextError(text)` returning `'required'` for whitespace-only input and `'too-long'` beyond 255 characters
    - _Requirements: 6.1, 6.2, 6.4, 7.5_

  - [ ]* 2.3 Write property test for task text validation
    - **Property 1: Task text validation classification**
    - **Validates: Requirements 6.1, 6.2, 6.4, 7.5**
    - Generate arbitrary unicode strings, whitespace-only strings, and boundary lengths (1, 255, 256); assert acceptance matches the predicate exactly and that rejected submissions leave the collection and its serialized payload unchanged

  - [x] 2.4 Implement quick link validation predicates
    - Implement `isLinkNameValid(name)` (trimmed, non-empty, at most 50 characters), `isLinkUrlValid(url)` (1 to 2048 characters, begins with `http://` or `https://`), and `linkError(name, url)` reporting name and URL validity separately
    - _Requirements: 10.1, 10.4_

  - [ ]* 2.5 Write property test for quick link validation
    - **Property 2: Quick link validation classification**
    - **Validates: Requirements 10.1, 10.4**
    - Generate arbitrary names and URLs including scheme-less, `ftp://`, empty, and boundary lengths (1, 50, 51, 2048, 2049); assert rejection identifies exactly the invalid fields and leaves the link collection unchanged

  - [x] 2.6 Implement task collection operations
    - Implement `addTask(tasks, text)`, `confirmEdit(tasks, id, text)` (trim then validate), `toggleTaskDone(tasks, id)`, and `deleteTask(tasks, id)` as pure functions returning new collections
    - _Requirements: 6.1, 7.2, 7.3, 7.4, 8.1, 8.2, 9.1_

  - [ ]* 2.7 Write property tests for task append, edit, and toggle
    - **Property 3: Task append integrity**
    - **Property 5: Task edit confirmation preserves invariants**
    - **Property 6: Done-state toggle round trip**
    - **Validates: Requirements 6.1, 6.3, 7.2, 7.3, 7.4, 8.1, 8.2, 8.3**
    - Generate random task collections (empty, single, many) and assert length, order, text, done state, fresh unique ids, and double-toggle round trips

  - [x] 2.8 Implement quick link collection operations
    - Implement `addLink(links, name, url)` and `deleteLink(links, id)` as pure functions returning new collections and validation results
    - _Requirements: 10.1, 10.3_

  - [ ]* 2.9 Write property tests for link append and deletion invariants
    - **Property 4: Quick link append integrity**
    - **Property 7: Deletion preserves remaining entries**
    - **Validates: Requirements 10.1, 9.1, 9.2, 9.3, 9.4, 10.3**
    - Generate random link and task collections; assert append and deletion preserve every remaining entry's fields and relative order, including the last-entry deletion yielding an empty collection

  - [x] 2.10 Implement salutation and clock formatting
    - Implement `salutationFor(date)` mapping 05:00:00–11:59:59 to morning, 12:00:00–17:59:59 to afternoon, and 18:00:00–04:59:59 to evening; implement `formatClock(date)` returning locale time and date strings
    - _Requirements: 4.1, 4.3, 4.4, 4.5, 4.7_

  - [ ]* 2.11 Write property test for salutation partition and distinctness
    - **Property 11: Salutation partition and distinctness**
    - **Validates: Requirements 4.3, 4.4, 4.5, 4.7**
    - Sample hours/minutes/seconds across the full 24-hour day plus the six boundary instants; assert exactly one salutation per instant, correct boundary classification, and pairwise-distinct salutation texts

  - [x] 2.12 Implement timer domain functions
    - Implement `initialTimerState()` (paused at 1500000 ms), `timerControl(state, action, nowMs)` for start/stop/reset, `timerRemainingMs(state, nowMs)` clamped to `[0, 1500000]`, and `formatTimer(ms)` producing `MM:SS`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9_

  - [ ]* 2.13 Write property test for timer state-machine integrity
    - **Property 12: Timer state-machine integrity**
    - **Validates: Requirements 5.2, 5.3, 5.4, 5.6, 5.7, 5.8, 5.9**
    - Generate arbitrary start/stop/reset control sequences interleaved with arbitrary elapsed durations; assert stop idempotence, finished-state restart at 25 minutes, reset from any state, non-negative clamped running accounting, and frozen remaining time while paused or finished

  - [x] 2.14 Implement storage mapping and guarded persistence
    - Implement `serializeTasks`/`serializeLinks` and `parseTasks`/`parseLinks` with per-entry shape validation falling back to `[]` on any malformed payload; implement `loadCollections(storage)` and `persist(section, storage)` with an injectable storage facade defaulting to `window.localStorage`, try/catch guards, and save-failure notification hooking
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

  - [ ]* 2.15 Write property tests for storage round trip and persistence failure
    - **Property 8: Storage round trip and malformed-data fallback**
    - **Property 9: Persistence failure preserves session state**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.6, 7.6, 8.3, 10.6, 3.4, 8.4**
    - Generate random collections and corrupt raw payloads (missing, empty, non-JSON, non-conforming); use in-memory, corrupt-payload, and write-throwing storage facades; assert round-trip equality, empty-collection fallback, payload replacement after a valid save, and unchanged in-memory state after a failed save

  - [ ]* 2.16 Write unit tests for core edge cases
    - Cover fixed scenarios: validation boundary lengths, salutation boundary instants, timer finished-state restart, single-entry deletion, and empty-collection serialization
    - _Requirements: 6.2, 6.4, 7.3, 7.5, 4.3, 5.8, 9.4_

- [x] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Build the static HTML page
  - Create `index.html` with semantic markup for the four sections (Greeting, Focus Timer, Todo List, Quick Links), each with a heading, the task/link input forms with validation message regions, timer start/stop/reset controls, and a shared message area; reference `css/styles.css` in `<head>` and load `js/app.js` as a classic script as the last element of `<body>`; reference no external resources of any kind
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.3, 11.1_

- [x] 5. Implement the stylesheet
  - Create `css/styles.css` with section layout, consistent section spacing and headings, base body font size of at least 16px, color tokens with contrast ratios of at least 4.5:1, distinct done-task styling (checked indicator plus visually distinct title treatment), and a visible finished-timer completion indication
  - _Requirements: 11.1, 11.4, 8.5, 5.6_

- [x] 6. Wire DOM controllers and rendering
  - [x] 6.1 Implement state, boot sequence, and restore rendering
    - Implement the `state` object (tasks, links, editingTaskId, timer), run `loadCollections()` on boot, render restored tasks with saved text and done state plus one Link Button per restored link, render empty sections when storage is empty or invalid, and show a restore-error indication when previously saved data fails validation while static content still renders
    - _Requirements: 3.2, 3.3, 3.5, 3.6, 11.5, 10.5_

  - [x] 6.2 Implement the greeting controller
    - Run a 250 ms tick loop reading `new Date()` each tick; render locale time with seconds and locale date, and update the salutation via `salutationFor` so boundary crossings settle within 1 second without reload
    - _Requirements: 4.1, 4.2, 4.6_

  - [x] 6.3 Implement the timer controller
    - Own `state.timer` with `lastTickAt` timestamp accounting recomputed every 250 ms while running; wire start/stop/reset controls to `timerControl`; render `formatTimer` output; stop at 00:00 with the completion indication until reset or a new start; restart from 25:00 after finishing; pause preserves the exact remaining second
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9_

  - [x] 6.4 Implement the todo controller
    - Handle add, edit-in-place (pre-filled field with confirm/cancel controls), toggle, and delete through `DashboardCore` operations; persist tasks after every mutation; render validation errors (`required`, `too-long`) as on-page plain-text messages; keep over-long edit confirmations open with entered text retained; restore original text on cancel or whitespace-only confirm; surface save-failure messages while keeping session state and display usable
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 8.1, 8.2, 8.3, 8.4, 8.5, 9.1, 9.2, 9.3, 9.4_

  - [x] 6.5 Implement the quick links controller
    - Handle add (validating name and URL separately so the error names the offending field), delete, and open via anchor elements with `href` assigned from the stored URL, `target="_blank"`, and `rel="noopener noreferrer"`; persist links after add and delete
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6_

  - [x] 6.6 Implement the render engine and event delegation
    - Implement `renderTasks`, `renderLinks`, `renderTimer`, `renderGreeting`, and `notify()`; rebuild task and link lists from state on each mutation using `textContent` and property assignment only (never HTML string interpolation of user data); attach one delegated listener per section container dispatching on `data-action`/`data-id`
    - _Requirements: 3.2, 3.3, 6.3, 8.5, 9.2, 10.1, 10.5, 11.3_

  - [ ]* 6.7 Write DOM integration tests in the harness
    - **Property 10: Render faithfully maps collections**
    - **Validates: Requirements 3.2, 3.3, 6.3, 8.5, 9.2, 10.1, 10.5, 10.6**
    - Using a DOM emulation and mock storage in the Node harness, assert one row per task in order with done styling exactly when `done` is true, one Link Button per link labeled with its name and targeting its stored URL, empty collections rendering zero rows, mutation-to-render timing within 100 ms on the 100-task/50-link boundary dataset, and initial-load restore within 1 second

- [x] 7. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Add static verification checks to the harness
  - [x] 8.1 Implement layout and zero-network verification script
    - Add a harness script asserting the workspace contains exactly `index.html`, `css/styles.css`, and `js/app.js` as HTML/CSS/JavaScript source files, and grepping all three for external script, stylesheet, font, and CDN references (reporting none found)
    - _Requirements: 1.1, 1.3, 2.1, 2.3_

- [x] 9. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP; property tests reference the numbered Correctness Properties from the design document
- Each task references specific acceptance criteria from `requirements.md` for traceability
- All implementation code is JavaScript in `js/app.js`; shipped files are exactly `index.html`, `css/styles.css`, and `js/app.js`
- The harness under `.kiro/specs/todo-list-dashboard/tests/` is a development-time artifact only and must never be referenced by `index.html`
- Browser-specific behaviors (cross-browser rendering, `file://` opening, network-panel checks) are manual verification steps outside this task list, per the design's Testing Strategy

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "4", "5"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3", "2.4"] },
    { "id": 4, "tasks": ["2.5", "2.6"] },
    { "id": 5, "tasks": ["2.7", "2.8"] },
    { "id": 6, "tasks": ["2.9", "2.10"] },
    { "id": 7, "tasks": ["2.11", "2.12"] },
    { "id": 8, "tasks": ["2.13", "2.14"] },
    { "id": 9, "tasks": ["2.15", "2.16"] },
    { "id": 10, "tasks": ["3"] },
    { "id": 11, "tasks": ["6.1"] },
    { "id": 12, "tasks": ["6.2"] },
    { "id": 13, "tasks": ["6.3"] },
    { "id": 14, "tasks": ["6.4"] },
    { "id": 15, "tasks": ["6.5"] },
    { "id": 16, "tasks": ["6.6"] },
    { "id": 17, "tasks": ["6.7"] },
    { "id": 18, "tasks": ["7"] },
    { "id": 19, "tasks": ["8.1"] },
    { "id": 20, "tasks": ["9"] }
  ]
}
```
