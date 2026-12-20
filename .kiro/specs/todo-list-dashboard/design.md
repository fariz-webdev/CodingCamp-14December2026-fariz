# Design Document

## Overview

The Todo List Dashboard is a client-side single-page application composed of exactly three source files: `index.html`, `css/styles.css`, and `js/app.js`. The JavaScript file is plain vanilla script (no modules, no bundler) so the page works when opened directly from the filesystem (`file://`) in Chrome, Firefox, Edge, and Safari. All state lives in memory and mirrors to Local Storage after every user action. The design separates pure logic (validation, storage mapping, salutation selection, timer state transitions) from DOM side effects (rendering, event handling), so that the pure layer can be verified with property-based tests loaded from the single `js/app.js` file.

Key design decisions:

1. **Plain script tag, not ES modules.** `type="module"` scripts are blocked on `file://` origins in Chrome and Firefox due to CORS rules. A classic `<script src="js/app.js">` at the end of `<body>` works everywhere with no server.
2. **One IIFE with internal modules.** `js/app.js` is wrapped in an IIFE that exposes pure logic on a `DashboardCore` namespace for tests (and `module.exports` when loaded under Node) while keeping the DOM wiring private. This preserves the single-file constraint and the zero-network constraint.
3. **Timestamp-based timer accounting.** The Focus Timer stores `remainingMs` and a `lastTickAt` timestamp and recomputes the display from wall-clock deltas instead of trusting one `setInterval(1000)` tick per second. This keeps drift under the one-second tolerance required by Requirement 5.9 and survives browser timer throttling.
4. **Full section re-render on data change.** Task and Quick Link lists are rebuilt from in-memory state on each mutation. With the dataset ceilings from Requirement 11.2 (100 tasks, 50 links), a rebuild is well under 100 ms, and it makes display and persisted state impossible to diverge structurally. Edit mode is tracked as `editingTaskId`, and render respects it.
5. **Fail-safe persistence.** Every save goes through one guarded `persist()` wrapper; every load goes through one guarded `load()` wrapper that treats malformed data as empty (Requirements 3.5, 3.6, 11.5).

## Architecture

The application has three layers inside the single page: a pure logic core, a stateful controller layer per dashboard section, and a persistence boundary to Local Storage. DOM rendering listens only to controller state; controllers are the only writers of state; the persistence layer is the only reader/writer of Local Storage.

```mermaid
flowchart TD
    subgraph Page["index.html"]
        HTML["Semantic markup: 4 sections + message area"]
    end
    subgraph JS["js/app.js (single IIFE)"]
        CORE["DashboardCore (pure)\nvalidation / storage mapping /\nsalutation / timer transitions"]
        STORE["State + Persistence\n tasks, links, save/load guards"]
        C1["Greeting controller\n(1s clock loop)"]
        C2["Timer controller\n(timestamp countdown)"]
        C3["Todo controller\n(CRUD + edit mode)"]
        C4["QuickLinks controller\n(add / open / delete)"]
        RENDER["Render functions\n(rebuild section DOM)"]
        MSG["notify() message area"]
    end
    LS[("Local Storage\nkeys: tld.tasks.v1, tld.links.v1")]
    CSS["css/styles.css\nsection layout, typography,\ndone styling, timer states"]

    C1 --> CORE
    C2 --> CORE
    C3 --> CORE
    C4 --> CORE
    C3 --> STORE
    C4 --> STORE
    STORE --> LS
    STORE --> RENDER
    C2 --> RENDER
    C1 --> RENDER
    STORE --> MSG
    HTML --- C1
    HTML --- C2
    HTML --- C3
    HTML --- C4
    HTML --- RENDER
    HTML --- CSS
```

**Load sequence** (satisfies Requirements 2.3, 3.2, 3.3, 4.1, 5.1, 11.2): parse static markup → run `loadCollections()` → render Todo and Quick Links from restored state → start greeting clock loop → initialize timer display at 25:00 paused → attach delegated event listeners. The script tag is the last element of `<body>`, so all referenced DOM exists before wiring.

**Event handling** uses delegation: one listener per section container handles add/edit/toggle/delete/open actions by `data-action` attributes, avoiding per-item listener churn across re-renders.

## Components and Interfaces

All code lives in `js/app.js`, organized as internal modules inside one IIFE. Public surface for tests: `window.DashboardCore`.

### Pure core (`DashboardCore`)

```js
// Task text validation (Requirements 6.1, 6.2, 6.4, 7.2, 7.5)
isTaskTextValid(text)                 // -> boolean: /\S/.test(text) && text.length <= 255
taskTextError(text)                   // -> 'required' | 'too-long' | null

// Quick link validation (Requirement 10.1, 10.4)
isLinkNameValid(name)                 // trimmed non-empty, <= 50 chars
isLinkUrlValid(url)                   // /^https?:\/\//.test(url) && url.length <= 2048
linkError(name, url)                  // -> {name: boolean, url: boolean}

// Salutation selection (Requirements 4.3–4.5, 4.7)
salutationFor(date)                   // -> 'morning' | 'afternoon' | 'evening'
formatClock(date)                     // -> {time, date} locale strings

// Timer domain (Requirement 5)
initialTimerState()                   // -> {status: 'paused', remainingMs: 1500000}
timerControl(state, action, nowMs)    // -> next state; action in {'start','stop','reset'}
timerRemainingMs(state, nowMs)        // -> clamped remaining, never negative
formatTimer(ms)                       // -> 'MM:SS'

// Collection operations (Requirements 6, 7, 8, 9, 10)
addTask(tasks, text)                  // -> {ok, tasks, task?, error?}
confirmEdit(tasks, id, text)          // -> {ok, tasks, error?} (trims, validates)
toggleTaskDone(tasks, id)             // -> tasks (done flipped)
deleteTask(tasks, id)                 // -> tasks (others keep order/text/done)
addLink(links, name, url)             // -> {ok, links, link?, error?}
deleteLink(links, id)                 // -> links

// Persistence mapping (Requirements 3.1–3.6)
serializeTasks(tasks) / serializeLinks(links)  // -> JSON strings
parseTasks(raw) / parseLinks(raw)              // -> collections; malformed/empty -> []
```

### State and persistence

```js
const state = {
  tasks: [],           // Task[]
  links: [],           // QuickLink[]
  editingTaskId: null, // string | null
  timer: initialTimerState(),
  lastTickAt: 0
};

loadCollections(storage)   // guarded read + parseTasks/parseLinks; on failure -> []
persist(section, storage)  // guarded write of serialize*(state[section]); on failure -> notify(saveFailed)
```

`storage` is an injectable storage facade (defaults to `window.localStorage`) so tests can supply a mock or throwing object. A save-failure notification is sticky in the message area until the next successful action, while in-memory state and display stay unchanged (Requirement 3.4).

### Controllers

- **Greeting controller**: `startGreeting()` runs `setInterval(tick, 250)`. Each tick reads `new Date()`, renders locale time/date and `salutationFor(date)`; because the interval is 250 ms, the displayed time and any salutation boundary crossing settle well inside the 1-second bounds of Requirements 4.2 and 4.6.
- **Timer controller**: owns `state.timer`. On `start`, sets `lastTickAt = now`; every 250 ms while `status === 'running'`, it computes `remainingMs = timerRemainingMs(state.timer, now)`, renders `formatTimer`, and on reaching 0 sets `status = 'finished'`, renders `00:00`, and shows the completion indication (Requirement 5.6). `stop` freezes `remainingMs` at the exact clamped value computed from the stop moment; `reset` returns to paused 25:00 and clears the completion indication.
- **Todo controller**: handles add/edit/toggle/delete through `DashboardCore` collection functions, then `persist('tasks')` and re-render. Edit mode swaps the task row's static text for a pre-filled input with confirm/cancel controls; confirm applies `confirmEdit` (trim + validate, Requirements 7.2–7.5); cancel and whitespace-only confirm both restore the original text without touching storage.
- **QuickLinks controller**: handles add (validate name and URL separately so the error message can name the offending field, Requirement 10.4), delete, and open. Link Buttons render as `<a href="{url}" target="_blank" rel="noopener noreferrer">`, which opens a new tab without altering the section (Requirement 10.2).

### Rendering

`renderTasks()` and `renderLinks()` rebuild their `<ul>` contents from `state`, mapping each Task to a row with done-class styling plus edit/toggle/delete controls (`data-action`, `data-id` attributes), and each Quick Link to a Link Button labeled with its name. `renderTimer()` and `renderGreeting()` update single text nodes. A single `notify(message)` targets a fixed message region under the active section; messages are plain text (no HTML interpolation of user input anywhere — task/link text is inserted via `textContent` and attribute-safe `href` assignment), which keeps user data out of markup injection paths.

## Data Models

```ts
Task = {
  id: string,        // crypto.randomUUID() with fallback counter (crypto.randomUUID is unavailable on file:// in some browsers)
  text: string,      // 1..255 chars, at least one non-whitespace; stored as submitted for creation, trimmed on edit
  done: boolean,     // false on creation
  createdAt: number  // Date.now()
}

QuickLink = {
  id: string,
  name: string,      // trimmed, 1..50 chars
  url: string,       // 1..2048 chars, begins with "http://" or "https://"
  createdAt: number
}
```

Local Storage schema (versioned keys so a future migration can swap the format without reading stale shapes):

| Key               | Content                                          | Written when                                    |
| ----------------- | ------------------------------------------------ | ----------------------------------------------- |
| `tld.tasks.v1`    | JSON array of Task objects                       | After every task create/edit/toggle/delete       |
| `tld.links.v1`    | JSON array of QuickLink objects                  | After every link add/delete                      |

Load contract: missing key, empty string, non-JSON, or JSON that is not an array of well-formed entries yields `[]` for that collection (Requirements 3.3, 3.5, 3.6). Parsing validates each entry (`id` string, `text`/`name`/`url` strings, `done` boolean); any invalid entry makes the whole collection fall back to `[]`, and the first subsequent valid save overwrites the invalid payload (Requirement 3.6).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Because `DashboardCore` is a pure logic layer (validation predicates, collection operations, storage mapping, salutation selection, timer transitions) with no DOM or network dependencies, property-based testing applies to this feature. DOM rendering, browser compatibility, and load-time smoke behavior are covered by example, snapshot, and manual integration checks instead (see Testing Strategy).

### Property 1: Task text validation classification

For any string `s`, task text submission is accepted if and only if `s` contains at least one non-whitespace character and `s.length <= 255`; when rejected, the reported error is `'required'` for whitespace-only strings (including empty) and `'too-long'` for strings longer than 255 characters, and the task collection and its serialized storage payload remain byte-identical to their pre-submission values.

**Validates: Requirements 6.1, 6.2, 6.4, 7.5**

### Property 2: Quick link validation classification

For any strings `name` and `url`, a Quick Link submission is accepted if and only if `name.trim()` is non-empty with length at most 50 and `url` has length from 1 to 2048 beginning with `http://` or `https://`; when rejected, the rejection identifies exactly which field(s) were invalid, and the link collection and its serialized storage payload remain byte-identical to their pre-submission values.

**Validates: Requirements 10.1, 10.4**

### Property 3: Task append integrity

For any existing task collection and any valid task text, adding the task yields a collection whose length is exactly one greater, whose last element is a new task with `text` equal to the submitted text, `done === false`, and a fresh unique id, and whose earlier tasks are unchanged in order, text, and done state.

**Validates: Requirements 6.1, 6.3**

### Property 4: Quick link append integrity

For any existing link collection and any valid name and URL, adding the link yields a collection whose length is exactly one greater, whose last element is a new link with `name` and `url` equal to the accepted values, and whose earlier links are unchanged in order, name, and url.

**Validates: Requirements 10.1**

### Property 5: Task edit confirmation preserves invariants

For any task collection, any task id in it, and any entered text: confirming the edit with valid text updates exactly that task's text to the trimmed value while all other tasks remain unchanged; confirming with whitespace-only text or cancelling leaves the collection and its serialized storage payload byte-identical to their pre-edit values.

**Validates: Requirements 7.2, 7.3, 7.4**

### Property 6: Done-state toggle round trip

For any task collection and any contained task id, toggling completion changes exactly that task's `done` value to its opposite while every other task remains identical; toggling the same task twice yields a collection equal to the original.

**Validates: Requirements 8.1, 8.2, 8.3**

### Property 7: Deletion preserves remaining entries

For any task collection or link collection, deleting a contained entry yields a collection that excludes exactly that entry while every remaining entry keeps its stored fields and its relative order; deleting the only entry yields an empty collection, which renders as an empty section without error.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 10.3**

### Property 8: Storage round trip and malformed-data fallback

For any valid task or link collection, serializing the collection and parsing the serialized payload yields a collection equal to the original; and for any raw stored payload (missing, empty, non-JSON, or non-conforming structure), parsing yields the empty collection, after which applying any valid mutation and saving replaces the stored payload with the well-formed serialization of the resulting collection.

**Validates: Requirements 3.1, 3.2, 3.3, 3.6, 7.6, 8.3, 10.6**

### Property 9: Persistence failure preserves session state

For any collections, any attempted mutation, and a storage facade that throws on write, performing the mutation leaves the in-memory collections, their derived display state, and the previously displayed content unchanged, surfaces a save-failure message, and leaves a subsequent mutation usable against a recovered storage facade.

**Validates: Requirements 3.4, 8.4**

### Property 10: Render faithfully maps collections

For any task collection and link collection, rendering produces exactly one task row per task, in collection order, each row's completion indicator and done styling present exactly when that task's `done` is true and its displayed text equal to its stored text; and exactly one Link Button per link, each labeled with the link's stored name and targeting its stored url — including the empty-collection case producing zero rows and zero buttons.

**Validates: Requirements 3.2, 3.3, 6.3, 8.5, 9.2, 10.1, 10.5, 10.6**

### Property 11: Salutation partition and distinctness

For any instant of the local 24-hour day, `salutationFor` returns exactly one of the three salutations, chosen according to the time ranges 05:00:00–11:59:59 (morning), 12:00:00–17:59:59 (afternoon), and 18:00:00–04:59:59 (evening), with the boundary instants 05:00:00, 11:59:59, 12:00:00, 17:59:59, 18:00:00, and 04:59:59 classified on the correct side; and the three salutation display texts are pairwise distinct.

**Validates: Requirements 4.3, 4.4, 4.5, 4.7**

### Property 12: Timer state-machine integrity

For any timer state and any sequence of start/stop/reset controls interleaved with arbitrary elapsed wall-clock durations: a stop never changes the displayed remaining time and repeated stops are idempotent; a start from the finished state produces a running countdown at 25 minutes; a reset from any state produces a paused timer at 25 minutes; while running, the recomputed remaining time equals the previous remaining minus the elapsed running time clamped at zero (never negative, never above 25 minutes); and while paused or finished the remaining time does not change with elapsed time.

**Validates: Requirements 5.2, 5.3, 5.4, 5.6, 5.7, 5.8, 5.9**

## Error Handling

- **Save failures (Requirements 3.4, 8.4).** `persist()` wraps `localStorage.setItem` in `try/catch` (quota exceeded, security errors, storage disabled). On failure it leaves `state` untouched and calls `notify()` with an on-page "change was not saved" message. The next successful save clears it. The app never blocks or throws through the UI.
- **Load failures (Requirements 3.5, 3.6, 11.5).** `loadCollections()` wraps reads and JSON parsing in `try/catch` and validates entry shapes in `parseTasks`/`parseLinks`. Any failure path returns `[]` for that collection; when the failure is detectable corruption of previously saved data (parse error or shape violation on a non-empty payload), a load-error indication is shown while static sections still render. The first subsequent save overwrites the invalid payload.
- **Input validation errors (Requirements 6.2, 6.4, 7.3, 7.5, 10.4).** All validation lives in `DashboardCore` predicates that return an error kind (`'required'`, `'too-long'`, link name/url flags). Controllers branch on the kind and render a plain-text message naming the offending field; invalid submissions never mutate collections or storage. Over-long edit confirmations keep the edit field open with entered text retained.
- **Timer edge cases (Requirement 5.6).** `timerRemainingMs` clamps at zero; reaching zero stops the countdown, renders `00:00`, and shows a completion indication that only reset or a new start clears. No code path renders negative time.
- **Identifier generation.** `crypto.randomUUID()` is unavailable in some `file://` contexts; the id generator falls back to a monotonic counter plus timestamp, and collection append asserts uniqueness defensively.
- **Untrusted data containment.** Task and link text are never interpolated into HTML strings; rendering uses `textContent` and property assignment (`href`, `value`). URLs are accepted only with an `http(s)://` prefix and anchors carry `rel="noopener noreferrer"`, preventing `javascript:` schemes and reverse-tabnabbing.
- **Clock/timer robustness.** Greeting and timer read the clock fresh on every tick, so system sleep/wake or timer throttling self-corrects on the next tick rather than accumulating drift.

## Testing Strategy

The app itself ships with no test setup (Requirement 1 allows exactly three source files, and running the dashboard requires none). Verification happens in two complementary layers.

**Unit and property tests (development-only harness).** `js/app.js` guards its DOM wiring with `if (typeof document !== 'undefined')` and exposes `DashboardCore` plus `module.exports` when loaded under Node, so a harness can `require('js/app.js')` directly against the shipped file — no duplicated logic. Harness files live under `.kiro/specs/todo-list-dashboard/tests/` as spec-workflow artifacts: they are never referenced by `index.html`, are not part of the dashboard's source set, and do not affect the three-file or zero-network constraints of the running app. The harness uses [fast-check](https://github.com/dubzzz/fast-check) (installed development-time only via npm in the harness directory; the dashboard itself still performs zero network requests at load and runtime).

- **Property tests**, one per design property, minimum 100 iterations each, each tagged with a comment in the form **Feature: todo-list-dashboard, Property {number}: {property text}**, referencing the design property it implements. Generators cover: arbitrary unicode strings, whitespace-only strings, boundary lengths (1, 50, 255, 256, 2048, 2049), `http://`/`https://`/`ftp://`/scheme-less URLs, random task/link collections (including empty and single-element), arbitrary start/stop/reset control sequences with arbitrary elapsed durations, and full-coverage hour/minute/second sampling for the salutation partition including all six boundary instants. Storage interaction uses an injectable facade (in-memory map, throwing variant, corrupt-payload variant), so property runs make no real `localStorage` or network calls.
- **Unit (example) tests** for fixed scenarios: initial load renders 25:00 paused timer and locale time/date; edit mode opens pre-filled with confirm/cancel; cancel restores original text; over-long edit retains the field content; salutation boundary crossing updates within one tick under fake timers; done/undone class swap after toggle; link button renders `href` equal to stored url with `target="_blank"`; empty storage renders empty sections; corrupt storage renders static content with restore-error message; load-and-render of 100 tasks and 50 links completes within 1 second; each listed mutation reflects in the DOM within 100 milliseconds on that boundary-size dataset.

**Manual and browser integration checks (not PBT).**

- Cross-browser pass in latest stable Chrome, Firefox, Edge, and Safari: open the page via the file-open mechanism (`file://`), confirm all four sections render, the console is clean, and each core action produces the same visible result across browsers.
- Zero-network check: browser dev-tools network panel shows no requests during load and interaction; static grep of the three source files confirms no external script, stylesheet, font, or CDN references.
- File-layout smoke check: the deliverable contains exactly `index.html`, `css/styles.css`, and `js/app.js` with no additional HTML, CSS, or JavaScript source files.
- Static design checks: body base font size at or above 16px and computed contrast ratios of the chosen token pairs at or above 4.5:1; section snapshot showing four separated sections with headings and non-overlapping layout.
