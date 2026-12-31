/* Todo List Dashboard application script.
 *
 * Structure:
 *  - One IIFE for the whole file.
 *  - Pure logic exposed as `DashboardCore` (on `window` in browsers, via
 *    `module.exports` under Node so the development-only test harness can
 *    require this exact shipped file).
 *  - All DOM wiring lives behind a `typeof document !== 'undefined'`
 *    guard, so loading the file under Node never touches the DOM.
 *
 * The shipped page performs zero network requests: everything referenced
 * here is local to this workspace.
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------
  // Storage keys (versioned so a future format migration can swap cleanly)
  // ---------------------------------------------------------------------
  var STORAGE_KEYS = Object.freeze({
    tasks: 'tld.tasks.v1',
    links: 'tld.links.v1',
    theme: 'tld.theme.v1'
  });

  // ---------------------------------------------------------------------
  // Shared id generator: crypto.randomUUID() when available (it is not in
  // some file:// contexts), otherwise a monotonic counter fallback that
  // combines a timestamp and a process-lifetime counter to stay unique.
  // ---------------------------------------------------------------------
  var idCounter = 0;

  function makeId() {
    idCounter += 1;
    var cryptoRef = typeof crypto !== 'undefined' ? crypto : null;
    if (cryptoRef && typeof cryptoRef.randomUUID === 'function') {
      try {
        return cryptoRef.randomUUID();
      } catch (err) {
        /* fall through to counter fallback */
      }
    }
    return 'id-' + Date.now().toString(36) + '-' + idCounter.toString(36);
  }

  // ---------------------------------------------------------------------
  // Task text validation (Requirements 6.1, 6.2, 6.4, 7.5).
  // A submission is valid iff it contains at least one non-whitespace
  // character and is at most TASK_TEXT_MAX_LENGTH characters long. The
  // error classifier reports 'required' for empty/whitespace-only input
  // (taking precedence over the length rule) and 'too-long' past the cap.
  // ---------------------------------------------------------------------
  var TASK_TEXT_MAX_LENGTH = 255;

  function isTaskTextValid(text) {
    return /\S/.test(text) && text.length <= TASK_TEXT_MAX_LENGTH;
  }

  function taskTextError(text) {
    if (!/\S/.test(text)) {
      return 'required';
    }
    if (text.length > TASK_TEXT_MAX_LENGTH) {
      return 'too-long';
    }
    return null;
  }

  // ---------------------------------------------------------------------
  // Quick link validation (Requirements 10.1, 10.4).
  // A name is valid iff its trimmed form is non-empty and at most
  // LINK_NAME_MAX_LENGTH characters long. A URL is valid iff it is a
  // string of 1 to LINK_URL_MAX_LENGTH characters beginning with
  // the http or https scheme. linkError() reports each field's validity
  // separately, with a flag set to true exactly when that field is
  // invalid, so callers can name the offending field in the error
  // message (Requirement 10.4).
  // ---------------------------------------------------------------------
  var LINK_NAME_MAX_LENGTH = 50;
  var LINK_URL_MAX_LENGTH = 2048;

  function isLinkNameValid(name) {
    if (typeof name !== 'string') {
      return false;
    }
    var trimmed = name.trim();
    return trimmed.length >= 1 && trimmed.length <= LINK_NAME_MAX_LENGTH;
  }

  function isLinkUrlValid(url) {
    if (typeof url !== 'string') {
      return false;
    }
    return url.length >= 1 && url.length <= LINK_URL_MAX_LENGTH &&
      /^https?:\/\//.test(url);
  }

  function linkError(name, url) {
    return {
      name: !isLinkNameValid(name),
      url: !isLinkUrlValid(url)
    };
  }

  // ---------------------------------------------------------------------
  // Task collection operations (Requirements 6.1, 7.2, 7.3, 7.4, 8.1,
  // 8.2, 9.1). Every function here is pure: it never mutates the input
  // collection or its entries, and always returns a new collection (or
  // the original reference unchanged when a submission is rejected or
  // nothing needed to change).
  // ---------------------------------------------------------------------

  function makeTask(text) {
    return {
      id: makeId(),
      text: text,
      done: false,
      createdAt: Date.now()
    };
  }

  // Requirement 6.1: a valid submission appends a Task with the
  // submitted text (stored untrimmed on creation, per the data model)
  // and done === false at the end of a new collection; invalid
  // submissions return the original collection reference together with
  // the classified error.
  function addTask(tasks, text) {
    var error = taskTextError(text);
    if (error !== null) {
      return { ok: false, tasks: tasks, error: error };
    }
    var task = makeTask(text);
    return { ok: true, tasks: tasks.concat([task]), task: task };
  }

  // Requirements 7.2, 7.3, 7.4. The entered text is trimmed first, then
  // validated:
  //  - whitespace-only/empty trim -> 'required': an exit-edit no-op
  //    returning {ok: true} with a new collection equal in content, so
  //    the caller can exit edit mode and restore the original display
  //    while the serialized payload stays byte-identical.
  //  - trimmed length over the cap -> 'too-long': rejected with the
  //    original reference so the edit field stays open with the entered
  //    text retained (Requirement 7.5).
  //  - valid -> exactly the matched task's text becomes the trimmed
  //    value; every other task keeps its fields and position.
  // An unknown id is reported as 'not-found' with the input untouched.
  function confirmEdit(tasks, id, text) {
    var index = -1;
    for (var i = 0; i < tasks.length; i += 1) {
      if (tasks[i].id === id) {
        index = i;
        break;
      }
    }
    if (index === -1) {
      return { ok: false, tasks: tasks, error: 'not-found' };
    }
    var trimmed = typeof text === 'string' ? text.trim() : '';
    var error = taskTextError(trimmed);
    if (error === 'required') {
      return { ok: true, tasks: tasks.slice() };
    }
    if (error === 'too-long') {
      return { ok: false, tasks: tasks, error: 'too-long' };
    }
    var next = tasks.slice();
    var updated = {};
    for (var key in tasks[index]) {
      if (Object.prototype.hasOwnProperty.call(tasks[index], key)) {
        updated[key] = tasks[index][key];
      }
    }
    updated.text = trimmed;
    next[index] = updated;
    return { ok: true, tasks: next };
  }

  // Requirements 8.1, 8.2: flip exactly the matched task's done value in
  // a new collection; untouched entries keep their original object
  // references and are never mutated. An unknown id yields a new
  // collection equal to the input.
  function toggleTaskDone(tasks, id) {
    return tasks.map(function (task) {
      if (task.id === id) {
        var toggled = {};
        for (var key in task) {
          if (Object.prototype.hasOwnProperty.call(task, key)) {
            toggled[key] = task[key];
          }
        }
        toggled.done = !task.done;
        return toggled;
      }
      return task;
    });
  }

  // Requirement 9.1: exclude exactly the matched entry; every remaining
  // entry keeps its fields and relative order. Deleting the only entry
  // yields an empty array; an unknown id yields an equal new collection.
  function deleteTask(tasks, id) {
    return tasks.filter(function (task) {
      return task.id !== id;
    });
  }

  // ---------------------------------------------------------------------
  // Quick link collection operations (Requirements 10.1, 10.3). Same
  // purity contract as the task operations above: inputs are never
  // mutated, valid submissions return a new collection, and rejected
  // submissions hand back the original collection reference untouched.
  // ---------------------------------------------------------------------

  function makeLink(name, url) {
    return {
      id: makeId(),
      name: name,
      url: url,
      createdAt: Date.now()
    };
  }

  // Requirement 10.1: a submission is valid iff both fields pass their
  // predicates (task 2.4). On success a new QuickLink is appended at the
  // end of a new collection with the trimmed name, the submitted url,
  // and a fresh unique id from the shared generator. On rejection the
  // error flags identify exactly the invalid field(s) via linkError's
  // {name, url} booleans (true = invalid), satisfying Requirement
  // 10.4's "name or url" error attribution without mutating anything.
  function addLink(links, name, url) {
    var flags = linkError(name, url);
    if (flags.name || flags.url) {
      return { ok: false, links: links, error: flags };
    }
    var link = makeLink(name.trim(), url);
    return { ok: true, links: links.concat([link]), link: link };
  }

  // Requirement 10.3: exclude exactly the matched entry; every
  // remaining entry keeps its fields (name, url, createdAt) and its
  // relative order. Deleting the only entry yields an empty array;
  // deleting an unknown id yields an equal new collection.
  function deleteLink(links, id) {
    return links.filter(function (link) {
      return link.id !== id;
    });
  }

  // ---------------------------------------------------------------------
  // Salutation selection and clock formatting (Requirements 4.1, 4.3,
  // 4.4, 4.5, 4.7). salutationFor() classifies a Date by its local
  // clock hour:
  //  - hours 5 through 11 (05:00:00-11:59:59) -> 'morning'
  //  - hours 12 through 17 (12:00:00-17:59:59) -> 'afternoon'
  //  - hours 18 through 23 and 0 through 4 (18:00:00-04:59:59 on the
  //    local 24-hour cycle) -> 'evening'
  // The ranges partition the whole day, so exactly one salutation is
  // selected for any valid instant. SALUTATIONS maps each range key to
  // its distinct display text (Requirement 4.7). formatClock() derives
  // the locale time (hours, minutes, and seconds, Requirement 4.1) and
  // the locale date string from the passed Date alone; both functions
  // are pure with respect to the DOM.
  // ---------------------------------------------------------------------
  var SALUTATIONS = Object.freeze({
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening'
  });

  function isUsableDate(date) {
    return date instanceof Date && !isNaN(date.getTime());
  }

  function salutationFor(date) {
    if (!isUsableDate(date)) {
      return null;
    }
    var hour = date.getHours();
    if (hour >= 5 && hour <= 11) {
      return 'morning';
    }
    if (hour >= 12 && hour <= 17) {
      return 'afternoon';
    }
    return 'evening';
  }

  function formatClock(date) {
    if (!isUsableDate(date)) {
      return { time: '', date: '' };
    }
    return {
      time: date.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit'
      }),
      date: date.toLocaleDateString()
    };
  }

  // ---------------------------------------------------------------------
  // Focus Timer domain (Requirements 5.1-5.9).
  //
  // Timer state shape (documented contract for the timer controller in
  // task 6.3):
  //   {
  //     status:     'paused' | 'running' | 'finished',
  //     remainingMs: number,  // ms left to count down from, in [0, 1500000]
  //     lastTickAt:  number    // wall-clock ms stamp of the most recent
  //                             // start; 0 whenever the timer is not running
  //   }
  //
  // Accounting is timestamp-based, never per-interval counting: while
  // running, the remaining time is recomputed from the wall-clock delta
  // `remainingMs - (nowMs - lastTickAt)` on every read (Requirement 5.9's
  // one-second drift tolerance), so throttled or coalesced browser timers
  // cannot accumulate error. 'finished' is the status value representing a
  // countdown that reached 00:00 (Requirement 5.6); it is reachable purely
  // as `timerRemainingMs(state, nowMs) === 0` while running, and the DOM
  // completion indication for it arrives with the controller task.
  //
  // All functions here are pure: input states are never mutated and every
  // transition returns a fresh state object.
  // ---------------------------------------------------------------------
  var TIMER_DURATION_MS = 1500000; // 25 minutes (Requirement 5.1)

  // Requirement 5.1: the timer initializes paused at exactly 25:00 with no
  // running tick reference.
  function initialTimerState() {
    return {
      status: 'paused',
      remainingMs: TIMER_DURATION_MS,
      lastTickAt: 0
    };
  }

  // Defensive normalization: accepts malformed/partial states (undefined,
  // missing fields, non-numeric values) and yields a deterministic,
  // well-shaped state without touching the input object.
  function normalizeTimerState(state) {
    var base = initialTimerState();
    if (!state || typeof state !== 'object') {
      return base;
    }
    var remaining = state.remainingMs;
    var tick = state.lastTickAt;
    return {
      status: state.status === 'running' || state.status === 'finished' ?
        state.status : 'paused',
      remainingMs: (typeof remaining === 'number' && isFinite(remaining)) ?
        remaining : base.remainingMs,
      lastTickAt: (typeof tick === 'number' && isFinite(tick)) ? tick : 0
    };
  }

  function clampTimerMs(ms) {
    if (typeof ms !== 'number' || !isFinite(ms) || ms < 0) {
      return 0;
    }
    if (ms > TIMER_DURATION_MS) {
      return TIMER_DURATION_MS;
    }
    return ms;
  }

  // Requirements 5.2, 5.6, 5.9: remaining-time accounting.
  //  - Running: subtract the wall-clock delta since lastTickAt, clamped to
  //    [0, 1500000] so the value is never negative and never grows past the
  //    session length even for malformed stamps.
  //  - Paused/finished: frozen accounting — the stored remainingMs is
  //    returned unchanged (clamped), independent of nowMs (Requirements
  //    5.3, 5.7 preserve the exact stopped second; Requirement 5.6 keeps a
  //    finished timer at 00:00).
  function timerRemainingMs(state, nowMs) {
    var normalized = normalizeTimerState(state);
    if (normalized.status !== 'running') {
      return clampTimerMs(normalized.remainingMs);
    }
    var elapsed = (typeof nowMs === 'number' && isFinite(nowMs)) ?
      nowMs - normalized.lastTickAt : 0;
    if (!isFinite(elapsed) || elapsed < 0) {
      elapsed = 0;
    }
    return clampTimerMs(normalized.remainingMs - elapsed);
  }

  // Requirements 5.2-5.8: the control transition table for
  // start/stop/reset. Returns the next state; the input state is never
  // mutated.
  //  - 'start': from 'finished' (or any state whose current remaining is
  //    0, i.e. the countdown reached 00:00), begin a brand-new countdown
  //    initialized at 25:00 (Requirement 5.8); otherwise resume from the
  //    preserved remaining time (Requirement 5.4). Both paths produce a
  //    running state whose remainingMs is the exact value to count down
  //    from and whose lastTickAt anchors the wall-clock accounting at
  //    nowMs (Requirement 5.9).
  //  - 'stop': freeze at the remaining time computed from the stop
  //    moment (Requirement 5.3) as 'paused' with lastTickAt cleared;
  //    stopping an already-paused state changes nothing about the
  //    remaining time (Requirement 5.7 idempotence). Stopping a running
  //    countdown that has reached exactly 0 marks the session 'finished'
  //    (Requirement 5.6) so the completion semantics survive purely.
  //  - 'reset': from any state (running, paused, or finished) return to
  //    paused at exactly 25:00 with lastTickAt cleared (Requirement 5.5).
  // An unrecognized action leaves the (normalized) state unchanged.
  function timerControl(state, action, nowMs) {
    var normalized = normalizeTimerState(state);
    var remaining = timerRemainingMs(normalized, nowMs);
    if (action === 'start') {
      var startFrom = remaining > 0 ? remaining : TIMER_DURATION_MS;
      return {
        status: 'running',
        remainingMs: startFrom,
        lastTickAt: (typeof nowMs === 'number' && isFinite(nowMs)) ?
          nowMs : 0
      };
    }
    if (action === 'stop') {
      if (normalized.status === 'running' && remaining === 0) {
        return { status: 'finished', remainingMs: 0, lastTickAt: 0 };
      }
      return {
        status: 'paused',
        remainingMs: remaining,
        lastTickAt: 0
      };
    }
    if (action === 'reset') {
      return {
        status: 'paused',
        remainingMs: TIMER_DURATION_MS,
        lastTickAt: 0
      };
    }
    return normalized;
  }

  // Requirements 5.1, 5.2, 5.6: 'MM:SS' rendering, zero-padded on both
  // sides. Negative or non-finite input renders '00:00'; values above the
  // session length render '25:00'.
  function formatTimer(ms) {
    var clamped = clampTimerMs(ms);
    var totalSeconds = Math.floor(clamped / 1000);
    var minutes = Math.floor(totalSeconds / 60);
    var seconds = totalSeconds % 60;
    var mm = minutes < 10 ? '0' + minutes : String(minutes);
    var ss = seconds < 10 ? '0' + seconds : String(seconds);
    return mm + ':' + ss;
  }

  // ---------------------------------------------------------------------
  // Storage mapping (Requirements 3.1, 3.3, 3.5, 3.6).
  //
  // Serialization is canonical: each entry is rebuilt with exactly the
  // model's fields in a fixed key order, so two collections that are
  // deep-equal always serialize to byte-identical payloads (which the
  // validation and edit properties rely on when comparing serialized
  // state before and after a rejected submission).
  //
  // Parsing is total and never throws: any malformed payload — a missing
  // key, an empty or whitespace-only string, non-JSON text, a JSON value
  // that is not an array, or an array containing any entry that does not
  // conform to the Task/QuickLink shape — yields the empty collection for
  // the whole collection (Requirements 3.3, 3.5, 3.6). A non-empty raw
  // payload that fails parsing or shape validation is additionally
  // reported as corrupted so the boot path can surface a restore-error
  // indication (Requirement 11.5); a missing/empty key is an expected
  // first-run state, not corruption.
  // ---------------------------------------------------------------------

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' &&
      !Array.isArray(value);
  }

  function canonicalTask(task) {
    return {
      id: task.id,
      text: task.text,
      done: task.done,
      createdAt: task.createdAt
    };
  }

  function canonicalLink(link) {
    return {
      id: link.id,
      name: link.name,
      url: link.url,
      createdAt: link.createdAt
    };
  }

  // Requirement 3.1: the stored payload for each collection is the JSON
  // text of the canonical entry array. Non-array inputs serialize as '[]'
  // defensively; the controllers only ever pass real arrays.
  function serializeTasks(tasks) {
    if (!Array.isArray(tasks)) {
      return '[]';
    }
    return JSON.stringify(tasks.map(canonicalTask));
  }

  function serializeLinks(links) {
    if (!Array.isArray(links)) {
      return '[]';
    }
    return JSON.stringify(links.map(canonicalLink));
  }

  // Entry shape contracts (design "Data Models"):
  //  - Task:     id string, text string, done boolean, createdAt number
  //  - QuickLink: id string, name string, url string, createdAt number
  // Shape checks are combined with the content predicates the append paths
  // already enforce (task text validity, link name/url validity): every
  // entry a real save writes satisfies both, so round-trip equality holds,
  // while a corrupt payload smuggling, say, a non-http URL or a blank task
  // text is rejected wholesale (Requirement 3.6) and never reaches the
  // render layer's href/text assignments.
  function isValidTaskEntry(entry) {
    if (!isPlainObject(entry)) {
      return false;
    }
    return typeof entry.id === 'string' &&
      typeof entry.text === 'string' &&
      typeof entry.done === 'boolean' &&
      typeof entry.createdAt === 'number' && isFinite(entry.createdAt) &&
      taskTextError(entry.text) === null;
  }

  function isValidLinkEntry(entry) {
    if (!isPlainObject(entry)) {
      return false;
    }
    return typeof entry.id === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.url === 'string' &&
      typeof entry.createdAt === 'number' && isFinite(entry.createdAt) &&
      isLinkNameValid(entry.name) &&
      isLinkUrlValid(entry.url);
  }

  // Shared parse pipeline. Returns { collection, corrupted }:
  //  - collection: [] on every malformed path, otherwise a new array of
  //    canonical entries (so parsed entries never carry stray fields).
  //  - corrupted: true only when a non-empty raw payload existed but JSON
  //    parsing, array typing, or entry-shape validation failed.
  function parseCollection(raw, isValidEntry, canonicalize) {
    if (typeof raw !== 'string' || raw.trim() === '') {
      return { collection: [], corrupted: false };
    }
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      return { collection: [], corrupted: true };
    }
    if (!Array.isArray(parsed)) {
      return { collection: [], corrupted: true };
    }
    for (var i = 0; i < parsed.length; i += 1) {
      if (!isValidEntry(parsed[i])) {
        return { collection: [], corrupted: true };
      }
    }
    return { collection: parsed.map(canonicalize), corrupted: false };
  }

  function parseTasks(raw) {
    return parseCollection(raw, isValidTaskEntry, canonicalTask).collection;
  }

  function parseLinks(raw) {
    return parseCollection(raw, isValidLinkEntry, canonicalLink).collection;
  }

  // ---------------------------------------------------------------------
  // Session state and guarded persistence boundary (Requirements 3.1-3.6,
  // 8.4, 11.5). Controllers are the only writers of `state`; the functions
  // below are the only readers/writers of Local Storage. The storage facade
  // is injectable so the development-only harness can pass in-memory,
  // corrupt-payload, or write-throwing facades without touching the real
  // browser API.
  // ---------------------------------------------------------------------

  var MESSAGES = Object.freeze({
    saveFailed: 'Your change was not saved. Storage may be full or disabled.',
    restoreFailed: 'Saved data could not be restored and was cleared.'
  });

  // The single app state object (task 6.1 owns the boot usage; the shape
  // is established here so persistence has one place to read from).
  var state = {
    tasks: [],
    links: [],
    editingTaskId: null,
    timer: initialTimerState(),
    lastTickAt: 0,
    loadError: false
  };

  // Notification hook (Requirements 3.4, 3.5, 11.5). Records the latest
  // message (null = no active message) on a plain object the harness can
  // inspect under Node, and — when a DOM exists — mirrors it into the
  // shared message region as plain text via textContent. Task 6.6 owns the
  // full notify() engine (per-section targeting, sticky save-failure
  // semantics); this minimal path is enough for the boot restore-error
  // indication. It never throws and never builds HTML from user data.
  var notifications = { last: null };

  function notify(message) {
    notifications.last = message == null ? null : String(message);
    if (typeof document !== 'undefined') {
      var region = document.getElementById('message-region');
      if (region) {
        region.textContent =
          notifications.last == null ? '' : notifications.last;
      }
    }
  }

  // Storage facade resolution. The facade parameter always wins; without
  // one, window.localStorage is resolved lazily at call time (accessing
  // it can itself throw in locked-down contexts, hence the guard). When
  // neither exists — e.g. the Node harness — an inert facade whose
  // operations throw is returned; every caller wraps those calls in
  // try/catch, so reads degrade to "missing key" and writes to a caught
  // save failure.
  var inertStorage = Object.freeze({
    getItem: function () { throw new Error('storage unavailable'); },
    setItem: function () { throw new Error('storage unavailable'); },
    removeItem: function () { throw new Error('storage unavailable'); }
  });

  function resolveStorage(storage) {
    if (storage) {
      return storage;
    }
    if (typeof window !== 'undefined') {
      try {
        if (window.localStorage) {
          return window.localStorage;
        }
      } catch (err) {
        /* fall through to the inert facade */
      }
    }
    return inertStorage;
  }

  function readRaw(storage, key) {
    try {
      return storage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  // Requirements 3.2, 3.3, 3.5, 3.6, 11.5: guarded load of both
  // collections. Each collection is read and parsed independently so one
  // failing payload never takes down the other. Every failure path yields
  // [] for that collection; `loadError` is true exactly when a non-empty
  // payload was detected as corrupt, giving the boot sequence a signal
  // to show the restore-error indication while static content still
  // renders. The restored collections are mirrored into `state` so the
  // controllers pick them up without a second read.
  function loadCollections(storage) {
    var facade = resolveStorage(storage);
    var tasksResult = parseCollection(
      readRaw(facade, STORAGE_KEYS.tasks),
      isValidTaskEntry,
      canonicalTask
    );
    var linksResult = parseCollection(
      readRaw(facade, STORAGE_KEYS.links),
      isValidLinkEntry,
      canonicalLink
    );
    state.tasks = tasksResult.collection;
    state.links = linksResult.collection;
    state.loadError = tasksResult.corrupted || linksResult.corrupted;
    if (state.loadError) {
      notify(MESSAGES.restoreFailed);
    }
    return {
      tasks: state.tasks,
      links: state.links,
      loadError: state.loadError
    };
  }

  // Requirements 3.1, 3.4, 8.4: guarded write of one section's
  // collection. Serializes state[section] canonically and performs a
  // single setItem inside try/catch. On failure the in-memory state is
  // left untouched, a sticky save-failure message is surfaced through the
  // notify hook, and false is returned so callers know storage and memory
  // have diverged. On success the sticky failure message is cleared and
  // true is returned. Unknown sections are rejected without writing.
  var SECTION_SERIALIZERS = Object.freeze({
    tasks: serializeTasks,
    links: serializeLinks
  });

  function persist(section, storage) {
    if (!Object.prototype.hasOwnProperty.call(SECTION_SERIALIZERS, section)) {
      return false;
    }
    var facade = resolveStorage(storage);
    var payload = SECTION_SERIALIZERS[section](state[section]);
    try {
      facade.setItem(STORAGE_KEYS[section], payload);
    } catch (err) {
      notify(MESSAGES.saveFailed);
      return false;
    }
    notify(null);
    return true;
  }

  // ---------------------------------------------------------------------
  // ThemeController pure functions (Requirements 1.2, 3.1, 3.2, 3.3,
  // 4.1, 4.2, 4.3).
  //
  // toggleTheme: an involution on the two-element set {"light","dark"}.
  //   toggleTheme("light") → "dark"
  //   toggleTheme("dark")  → "light"
  //
  // resolveInitialTheme: reads the saved preference from `storage` under
  //   STORAGE_KEYS.theme inside a try/catch (Requirement 3.3); if the
  //   stored value is "light" or "dark" it is returned immediately
  //   (Requirement 4.3 — saved preference wins). Otherwise, calls
  //   matchMediaFn("(prefers-color-scheme: dark)") — guarded with a
  //   typeof check (Requirement 4.2) — and returns "dark" if .matches is
  //   true (Requirement 4.1). Defaults to "light" when neither source is
  //   available (Requirement 4.2).
  //
  // persistTheme: writes `theme` to `storage` under STORAGE_KEYS.theme
  //   inside a try/catch that silently swallows exceptions, consistent
  //   with the existing persist() pattern (Requirement 3.3).
  // ---------------------------------------------------------------------

  // Requirement 1.2: pure two-value flip.
  function toggleTheme(currentTheme) {
    return currentTheme === 'light' ? 'dark' : 'light';
  }

  // Requirements 3.2, 3.3, 4.1, 4.2, 4.3.
  function resolveInitialTheme(storage, matchMediaFn) {
    // Priority 1: saved preference (Requirements 3.2, 4.3).
    try {
      var saved = storage.getItem(STORAGE_KEYS.theme);
      if (saved === 'light' || saved === 'dark') {
        return saved;
      }
    } catch (err) {
      /* fall through — storage unavailable (Requirement 3.3) */
    }
    // Priority 2: OS preference (Requirement 4.1).
    if (typeof matchMediaFn === 'function') {
      try {
        var mq = matchMediaFn('(prefers-color-scheme: dark)');
        if (mq && mq.matches) {
          return 'dark';
        }
      } catch (err) {
        /* fall through to default */
      }
    }
    // Priority 3: default to light (Requirement 4.2).
    return 'light';
  }

  // Requirements 3.1, 3.3: guarded write, silent on failure.
  function persistTheme(theme, storage) {
    try {
      storage.setItem(STORAGE_KEYS.theme, theme);
    } catch (err) {
      /* silently swallow — storage unavailable */
    }
  }

  // ---------------------------------------------------------------------
  // Requirements 1.2, 1.3, 1.4, 2.1, 2.2, 5.2, 5.3: apply the given
  // theme to the document element and update the toggle button's ARIA
  // attributes. Sets docElement.dataset.theme to drive the entire CSS
  // cascade through the [data-theme="dark"] selector. Updates aria-pressed
  // (true when Dark_Mode is active) and aria-label (names the mode that
  // will be applied on the NEXT activation, not the current one).
  // Defined at the IIFE top level so it is reachable both from the DOM
  // wiring block and from the DashboardCore export (test harness).
  // ---------------------------------------------------------------------
  function applyTheme(theme, docElement, btn) {
    docElement.dataset.theme = theme;
    btn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    btn.setAttribute(
      'aria-label',
      theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
    );
  }

  // ---------------------------------------------------------------------
  // Pure core namespace: validation predicates, collection operations,
  // salutation selection, timer transitions, storage mapping, and the
  // guarded persistence boundary (state, notify hook, load/persist).
  // ---------------------------------------------------------------------
  var DashboardCore = {
    STORAGE_KEYS: STORAGE_KEYS,
    makeId: makeId,
    TASK_TEXT_MAX_LENGTH: TASK_TEXT_MAX_LENGTH,
    isTaskTextValid: isTaskTextValid,
    taskTextError: taskTextError,
    LINK_NAME_MAX_LENGTH: LINK_NAME_MAX_LENGTH,
    LINK_URL_MAX_LENGTH: LINK_URL_MAX_LENGTH,
    isLinkNameValid: isLinkNameValid,
    isLinkUrlValid: isLinkUrlValid,
    linkError: linkError,
    addTask: addTask,
    confirmEdit: confirmEdit,
    toggleTaskDone: toggleTaskDone,
    deleteTask: deleteTask,
    addLink: addLink,
    deleteLink: deleteLink,
    SALUTATIONS: SALUTATIONS,
    salutationFor: salutationFor,
    formatClock: formatClock,
    TIMER_DURATION_MS: TIMER_DURATION_MS,
    initialTimerState: initialTimerState,
    timerControl: timerControl,
    timerRemainingMs: timerRemainingMs,
    formatTimer: formatTimer,
    serializeTasks: serializeTasks,
    serializeLinks: serializeLinks,
    parseTasks: parseTasks,
    parseLinks: parseLinks,
    MESSAGES: MESSAGES,
    state: state,
    notifications: notifications,
    notify: notify,
    resolveStorage: resolveStorage,
    loadCollections: loadCollections,
    persist: persist,
    toggleTheme: toggleTheme,
    resolveInitialTheme: resolveInitialTheme,
    persistTheme: persistTheme,
    applyTheme: applyTheme
  };

  // Expose the pure logic namespace for the browser and for tests.
  global.DashboardCore = DashboardCore;
  if (typeof window !== 'undefined') {
    window.DashboardCore = DashboardCore;
  }

  // Node branch: the development-only harness requires this shipped file
  // directly, so hand back the pure core without executing DOM wiring.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DashboardCore;
  }

  // ---------------------------------------------------------------------
  // DOM wiring (browser only; task 6.1: state boot + restore rendering).
  //
  // The script tag is the last element of <body>, so every element below
  // already exists when this code runs; the readyState branch covers being
  // loaded through alternative injection paths. Rendering rebuilds each
  // list from `state` only, inserts user data exclusively through
  // textContent and property/attribute assignment (never HTML string
  // interpolation), and follows the row markup contract documented in
  // css/styles.css (`li.task-row[.done][data-done]` with
  // `button.task-toggle` + `span.task-title` + edit/delete controls, and
  // `li.link-list-item` wrapping an `a.link-button`).
  //
  // Render engine + delegated event wiring (task 6.6 consolidation).
  // renderTasks/renderLinks/renderTimer/renderGreeting are the single
  // coherent render paths: the list renders fully rebuild their <ul>
  // contents from `state` on every mutation, and the greeting/timer
  // renders update only their text nodes. Event handling uses exactly one
  // delegated click listener per interactive section container
  // (#section-timer, #section-todo, #section-links), each dispatching on
  // the acted control's data-action/data-id pair; the Greeting section
  // needs no listener beyond its clock loop. Add paths arrive through
  // their forms' submit listeners, so the delegated handlers ignore the
  // submit buttons' data-action values ('task-add'/'link-add') and the
  // anchors' 'link-open' native navigation — no action is handled twice.
  // Because listeners live on the section containers and rows are
  // recreated on each render, no per-item listener churn survives a
  // re-render. All functions are defined inside this browser-only block,
  // so nothing here executes under Node.
  // ---------------------------------------------------------------------
  if (typeof document !== 'undefined') {
    function byId(id) {
      return document.getElementById(id);
    }

    // Requirements 3.2, 3.3, 6.3, 8.5, 9.2: rebuild the Todo List rows
    // from state. One <li> per task, in collection order; the done state
    // is expressed both as the `done` class and the `data-done` attribute
    // so the stylesheet's checked-indicator and distinct-title rules apply
    // exactly when the saved done state is true, and removed within the
    // same re-render when the state flips back (Requirement 8.5). Empty
    // collections render zero rows, so deleting the last task leaves an
    // empty list without error (Requirement 9.4). While
    // state.editingTaskId matches a task, that row's read-only title is
    // replaced in place by a prefilled edit input plus confirm and cancel
    // controls (Requirement 7.1); boot never enters edit mode.
    function renderTasks() {
      var list = byId('task-list');
      if (!list) {
        return;
      }
      while (list.firstChild) {
        list.removeChild(list.firstChild);
      }
      state.tasks.forEach(function (task) {
        var row = document.createElement('li');
        row.className = task.done ? 'task-row done' : 'task-row';
        row.setAttribute('data-id', task.id);
        row.setAttribute('data-done', task.done ? 'true' : 'false');

        var toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'task-toggle';
        toggle.setAttribute('data-action', 'task-toggle');
        toggle.setAttribute('data-id', task.id);
        toggle.setAttribute('aria-pressed', task.done ? 'true' : 'false');
        toggle.setAttribute('aria-label', 'Toggle done state of task');
        row.appendChild(toggle);

        if (state.editingTaskId === task.id) {
          // Requirement 7.1: edit-in-place markup. The input is prefilled
          // with the task's current text via property assignment only, and
          // the confirm/cancel controls sit exactly where the read-only
          // title and edit control were, so the row keeps its position.
          var editInput = document.createElement('input');
          editInput.type = 'text';
          editInput.className = 'task-edit-input';
          editInput.setAttribute('data-task-edit-input', 'true');
          editInput.setAttribute('aria-label', 'Edit task text');
          editInput.value = task.text;
          row.appendChild(editInput);

          var confirmBtn = document.createElement('button');
          confirmBtn.type = 'button';
          confirmBtn.className = 'task-edit-confirm';
          confirmBtn.setAttribute('data-action', 'task-edit-confirm');
          confirmBtn.setAttribute('data-id', task.id);
          confirmBtn.textContent = 'Save';
          row.appendChild(confirmBtn);

          var cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'task-edit-cancel';
          cancelBtn.setAttribute('data-action', 'task-edit-cancel');
          cancelBtn.setAttribute('data-id', task.id);
          cancelBtn.textContent = 'Cancel';
          row.appendChild(cancelBtn);
        } else {
          var title = document.createElement('span');
          title.className = 'task-title';
          title.textContent = task.text;
          row.appendChild(title);

          var edit = document.createElement('button');
          edit.type = 'button';
          edit.className = 'task-edit';
          edit.setAttribute('data-action', 'task-edit');
          edit.setAttribute('data-id', task.id);
          edit.textContent = 'Edit';
          row.appendChild(edit);
        }

        var remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'task-delete';
        remove.setAttribute('data-action', 'task-delete');
        remove.setAttribute('data-id', task.id);
        remove.textContent = 'Delete';
        row.appendChild(remove);

        list.appendChild(row);
      });
    }

    // Requirements 3.2, 3.3, 10.5: rebuild the Quick Links rows from
    // state. Exactly one Link Button per saved Quick Link, labeled with
    // its saved name and targeting its stored URL. The anchor's href is
    // assigned as a property (never string interpolation) and carries
    // target="_blank" plus rel="noopener noreferrer"; URLs only ever reach
    // here after parse-time validation of the http(s):// prefix. Empty
    // collections render zero buttons. The delete control dispatches
    // through the section-level delegated data-action handler wired by
    // the Quick Links controller; anchors open their stored URL natively.
    function renderLinks() {
      var list = byId('link-list');
      if (!list) {
        return;
      }
      while (list.firstChild) {
        list.removeChild(list.firstChild);
      }
      state.links.forEach(function (link) {
        var row = document.createElement('li');
        row.className = 'link-list-item';
        row.setAttribute('data-id', link.id);

        var anchor = document.createElement('a');
        anchor.className = 'link-button';
        anchor.setAttribute('data-action', 'link-open');
        anchor.setAttribute('data-id', link.id);
        anchor.href = link.url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = link.name;
        row.appendChild(anchor);

        var remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'link-delete';
        remove.setAttribute('data-action', 'link-delete');
        remove.setAttribute('data-id', link.id);
        remove.textContent = 'Delete';
        row.appendChild(remove);

        list.appendChild(row);
      });
    }

    // Requirements 5.1, 5.2, 5.6, 5.9: render the countdown display and
    // the finished-session completion indication from state.timer alone.
    // The displayed remaining time is recomputed through the core's
    // timestamp accounting (timerRemainingMs against the current wall
    // clock), so a running countdown tracks 25 minutes minus the
    // accumulated running time, and its clamping guarantees negative
    // time is never rendered. The displayed MM:SS value is derived by
    // flooring that recomputed remaining time on every refresh, so the
    // displayed seconds decrement exactly once per wall-clock second
    // while running and never move while paused or finished. The
    // completion indication (#timer-completion revealed plus the
    // timer-finished class hooks documented in css/styles.css) is shown
    // exactly while the timer's status is 'finished' — the state reached
    // only when the countdown hit 00:00 — and disappears on reset or a
    // new start, the only transitions that leave that status. All writes
    // are textContent, attribute, and classList mutations; no HTML is
    // built here.
    function renderTimer() {
      var remainingMs = timerRemainingMs(state.timer, Date.now());
      var finished = state.timer.status === 'finished';
      var display = byId('timer-display');
      if (display) {
        display.textContent = formatTimer(remainingMs);
        if (finished) {
          display.classList.add('timer-finished');
        } else {
          display.classList.remove('timer-finished');
        }
      }
      var completion = byId('timer-completion');
      if (completion) {
        if (finished) {
          completion.removeAttribute('hidden');
        } else {
          completion.setAttribute('hidden', 'hidden');
        }
      }
      var section = byId('section-timer');
      if (section) {
        if (finished) {
          section.classList.add('timer-finished');
        } else {
          section.classList.remove('timer-finished');
        }
      }
    }

    // renderGreeting() paints the locale time (hours, minutes, and
    // seconds), the locale date, and the salutation derived from the same
    // instant (Requirement 4.1). It is render-only: it accepts the Date to
    // display and falls back to `new Date()` when called without one (the
    // boot path), so the tick loop below stays the single owner of
    // interval state while every render reads one freshly sampled instant.
    // All writes go through textContent; no HTML is built here.
    function renderGreeting(now) {
      var date = now instanceof Date ? now : new Date();
      var clock = formatClock(date);
      var salutation = salutationFor(date);
      var salutationNode = byId('greeting-salutation');
      var timeNode = byId('greeting-time');
      var dateNode = byId('greeting-date');
      if (salutationNode) {
        salutationNode.textContent = salutation === null ?
          '' : SALUTATIONS[salutation];
      }
      if (timeNode) {
        timeNode.textContent = clock.time;
      }
      if (dateNode) {
        dateNode.textContent = clock.date;
      }
    }

    // Greeting controller (Requirements 4.2, 4.6). A 250 ms tick loop —
    // twice per second, comfortably inside the one-second freshness and
    // boundary-crossing budgets — samples `new Date()` fresh on every
    // tick and re-renders the greeting from that sample alone. Dates are
    // never cached across ticks: each tick reclassifies the salutation
    // through DashboardCore.salutationFor, so a range boundary crossing
    // (05:00:00, 12:00:00, 18:00:00) is reflected in the displayed
    // salutation within one tick (≤ 250 ms ≪ 1 s) without any reload,
    // and the displayed clock tracks the local wall clock to within one
    // tick while the page remains open. salutationFor/formatClock are the
    // already-verified core functions; no greeting logic is duplicated
    // here.
    var greetingIntervalId = null;

    function tickGreeting() {
      renderGreeting(new Date());
    }

    function startGreeting() {
      if (greetingIntervalId !== null) {
        return;
      }
      tickGreeting();
      greetingIntervalId = setInterval(tickGreeting, 250);
    }

    // ------------------------------------------------------------------
    // Timer controller (Requirements 5.1-5.9). This block owns
    // state.timer: every mutation goes through the already-verified core
    // transition function timerControl(state, action, nowMs), and every
    // display refresh goes through renderTimer()/formatTimer — no timer
    // logic is duplicated here.
    //
    // Accounting is timestamp-based, never per-interval counting: a start
    // stamps lastTickAt at the activation instant, and each 250 ms tick
    // recomputes the remaining time from the wall-clock delta through
    // timerRemainingMs (clamped to [0, 25 min], so throttled or coalesced
    // browser timers cannot accumulate drift and negative time cannot
    // exist), which is what keeps the display within the one-second
    // tolerance of Requirement 5.9 and lets the displayed second
    // decrement exactly once per second while running.
    // ------------------------------------------------------------------
    var timerIntervalId = null;

    // Apply one control and repaint. 'start' resumes from the preserved
    // remaining time after a stop (Requirement 5.4) or begins a fresh
    // 25:00 countdown after the session finished (Requirement 5.8),
    // because timerControl chooses that fresh duration exactly when the
    // current remaining time is 0; either way the running repaint hides
    // the completion indication. 'stop' freezes remainingMs at the exact
    // clamped value computed at the stop instant (Requirement 5.3) and
    // is idempotent on an already-paused timer (Requirement 5.7). 'reset'
    // returns to paused 25:00 and clears the completion indication from
    // any state (Requirement 5.5). The controls stay operable in every
    // state — they are never disabled — satisfying Requirement 5.1.
    function controlTimer(action) {
      state.timer = timerControl(state.timer, action, Date.now());
      renderTimer();
    }

    function onStartTimer() {
      controlTimer('start');
    }

    function onStopTimer() {
      controlTimer('stop');
    }

    function onResetTimer() {
      controlTimer('reset');
    }

    // Requirement 5.6: while running, recompute the remaining time from
    // the wall clock every 250 ms; when that recomputation reaches 0,
    // transition through the core 'stop' control — which timerControl
    // maps to the 'finished' status exactly for a running countdown at
    // zero — and repaint. That single transition stops the countdown at
    // 00:00, renders 00:00 (never negative), and reveals the completion
    // indication until reset or a new start. Paused and finished states
    // return early: their displays are frozen and never re-derived.
    function tickTimer() {
      if (state.timer.status !== 'running') {
        return;
      }
      if (timerRemainingMs(state.timer, Date.now()) === 0) {
        state.timer = timerControl(state.timer, 'stop', Date.now());
      }
      renderTimer();
    }

    function startTimerLoop() {
      if (timerIntervalId !== null) {
        return;
      }
      timerIntervalId = setInterval(tickTimer, 250);
    }

    // Requirement 5.1 + task 6.6 delegation: exactly one delegated click
    // listener on the timer section container routes the start/stop/
    // reset controls (all enabled at load, from the static markup) to
    // their core transitions by data-action. The container-level listener
    // outlives every repaint, so no control ever carries its own
    // listener and no action can be handled twice.
    function onTimerSectionClick(event) {
      var target = event.target;
      if (!target || typeof target.closest !== 'function') {
        return;
      }
      var control = target.closest('[data-action]');
      if (!control) {
        return;
      }
      var section = byId('section-timer');
      if (!section || !section.contains(control)) {
        return;
      }
      var action = control.getAttribute('data-action');
      if (action === 'timer-start') {
        onStartTimer();
      } else if (action === 'timer-stop') {
        onStopTimer();
      } else if (action === 'timer-reset') {
        onResetTimer();
      }
    }

    function startTimerController() {
      var section = byId('section-timer');
      if (section) {
        section.addEventListener('click', onTimerSectionClick);
      }
      startTimerLoop();
    }

    // ------------------------------------------------------------------
    // Todo controller (Requirements 6.1-6.4, 7.1-7.5, 8.1-8.5, 9.1-9.4).
    // This block owns state.tasks and state.editingTaskId: every mutation
    // goes through the already-verified core collection functions
    // (addTask, confirmEdit, toggleTaskDone, deleteTask), every save goes
    // through the guarded persist('tasks') boundary, and every display
    // refresh rebuilds the list from state within the same interaction.
    // No task logic is duplicated here. All message output is plain text
    // via textContent; user data never touches HTML strings.
    // ------------------------------------------------------------------
    var TASK_MESSAGES = Object.freeze({
      required: 'Task text is required.',
      tooLong: 'Task text exceeds the maximum length of 255 characters.'
    });

    // Requirements 6.2, 6.4, 7.5: render the classified validation error
    // as an on-page plain-text message near the task field, or clear the
    // region after a successful interaction.
    function showTaskError(error) {
      var region = byId('task-error');
      if (!region) {
        return;
      }
      if (error === 'required') {
        region.textContent = TASK_MESSAGES.required;
      } else if (error === 'too-long') {
        region.textContent = TASK_MESSAGES.tooLong;
      } else {
        region.textContent = '';
      }
    }

    function clearTaskError() {
      showTaskError(null);
    }

    // Persist the task collection after a mutation, then refresh the
    // display from the (already applied) in-memory state. Requirements
    // 3.1, 6.3, 7.2, 8.1, 8.2, 8.5, 9.2, 9.3: the render happens in the
    // same synchronous interaction regardless of the save outcome, and
    // persist()'s internal guard keeps the in-memory state applied and
    // surfaces the save-failure message through notify() on a failed write
    // (Requirements 3.4, 8.4), leaving the session and display usable.
    function saveTasksAndRender() {
      persist('tasks');
      renderTasks();
    }

    // Requirements 6.1-6.4: submit path for adding a task. The core
    // classifier decides acceptance: a rejected submission ('required'
    // or 'too-long') leaves state.tasks, its serialized payload, and the
    // input field untouched while the error message is rendered; an
    // accepted submission mirrors the new collection into state, saves
    // it within the same interaction, re-renders, and clears the field
    // and the error message.
    function onAddTask(event) {
      event.preventDefault();
      var input = byId('task-text-input');
      var text = input && typeof input.value === 'string' ? input.value : '';
      var result = addTask(state.tasks, text);
      if (!result.ok) {
        showTaskError(result.error);
        return;
      }
      state.tasks = result.tasks;
      saveTasksAndRender();
      if (input) {
        input.value = '';
      }
      clearTaskError();
    }

    // Requirement 7.1: enter edit mode for one task. The tracked
    // editingTaskId drives the row re-render that swaps the read-only
    // title for the prefilled input plus confirm/cancel controls, and the
    // fresh input receives focus so the field is immediately operable.
    function enterEditTask(id) {
      if (state.editingTaskId === id) {
        return;
      }
      state.editingTaskId = id;
      renderTasks();
      clearTaskError();
      var field = document.querySelector('#task-list .task-edit-input');
      if (field) {
        field.focus();
      }
    }

    function exitEditTask() {
      state.editingTaskId = null;
    }

    // Requirements 7.2-7.5: confirm path. The core confirmEdit trims then
    // validates the entered text:
    //  - valid -> the updated collection is applied to state, saved
    //    within the same interaction, and re-rendered, so the updated
    //    text appears in the read-only display in this rendering cycle
    //    (7.2) and survives reload via the persisted payload (7.6).
    //  - whitespace-only -> an exit-edit no-op: the collection content is
    //    unchanged, edit mode exits, and the original text is restored
    //    by the re-render without any storage write (7.3).
    //  - over-long -> rejected: the error message is rendered and NOTHING
    //    is re-rendered, so the still-open edit input keeps the entered
    //    text exactly as typed (7.5).
    // The serialized-payload comparison keeps a whitespace-only confirm
    // from rewriting storage: an unchanged payload is never persisted.
    function onConfirmEditTask(id) {
      var row = document.querySelector(
        '#task-list .task-row[data-id="' + cssEscape(id) + '"]'
      );
      var field = row ? row.querySelector('.task-edit-input') : null;
      var text = field && typeof field.value === 'string' ? field.value : '';
      var before = serializeTasks(state.tasks);
      var result = confirmEdit(state.tasks, id, text);
      if (!result.ok) {
        showTaskError(result.error);
        return;
      }
      state.tasks = result.tasks;
      exitEditTask();
      if (serializeTasks(state.tasks) === before) {
        renderTasks();
      } else {
        saveTasksAndRender();
      }
      clearTaskError();
    }

    // Requirement 7.4: cancel path. Edit mode exits and the re-render
    // restores the read-only display of the original text; state.tasks
    // was never modified, so no storage write happens.
    function onCancelEditTask() {
      exitEditTask();
      renderTasks();
      clearTaskError();
    }

    // Requirements 8.1, 8.2, 8.5: toggle path. The core flip produces the
    // next collection, which is applied, saved, and re-rendered so the
    // done styling (class and data-done attribute) is applied or removed
    // for exactly that row within the same interaction.
    function onToggleTask(id) {
      state.tasks = toggleTaskDone(state.tasks, id);
      saveTasksAndRender();
    }

    // Requirements 9.1-9.4: delete path. The core filter removes exactly
    // the matched task; remaining tasks keep text, done state, and
    // position in the rebuilt list, and deleting the last task re-renders
    // an empty list without error. Storage is saved in the same
    // interaction, so a reload restores the collection without the task.
    function onDeleteTask(id) {
      state.tasks = deleteTask(state.tasks, id);
      if (state.editingTaskId === id) {
        exitEditTask();
      }
      saveTasksAndRender();
    }

    // Delegated click dispatch for the whole Todo List section (task 6.6
    // consolidation). Exactly one listener on the section container routes
    // every row control by its data-action/data-id pair; because it sits
    // on the container (not on rows that are recreated by every render),
    // no listener churn survives a re-render and no action is handled
    // twice. The add path is owned by the form's submit listener, so the
    // submit button's 'task-add' data-action is deliberately ignored here.
    function onTodoSectionClick(event) {
      var target = event.target;
      if (!target || typeof target.closest !== 'function') {
        return;
      }
      var control = target.closest('[data-action]');
      if (!control) {
        return;
      }
      var section = byId('section-todo');
      if (!section || !section.contains(control)) {
        return;
      }
      var action = control.getAttribute('data-action');
      var id = control.getAttribute('data-id');
      if (action === 'task-toggle' && id !== null) {
        onToggleTask(id);
      } else if (action === 'task-edit' && id !== null) {
        enterEditTask(id);
      } else if (action === 'task-edit-confirm' && id !== null) {
        onConfirmEditTask(id);
      } else if (action === 'task-edit-cancel') {
        onCancelEditTask();
      } else if (action === 'task-delete' && id !== null) {
        onDeleteTask(id);
      }
      /* 'task-add' falls through untouched: the form submit listener is
         the single add path. */
    }

    // Requirement 6.1 wiring: the add form's submit path plus the Todo
    // section container's single delegated click path.
    function startTodoController() {
      var form = byId('task-add-form');
      if (form) {
        form.addEventListener('submit', onAddTask);
      }
      var section = byId('section-todo');
      if (section) {
        section.addEventListener('click', onTodoSectionClick);
      }
    }

    // ------------------------------------------------------------------
    // Quick Links controller (Requirements 10.1, 10.2, 10.3, 10.4, 10.6).
    // This block owns state.links: every mutation goes through the
    // already-verified core functions (addLink, deleteLink, linkError),
    // every save goes through the guarded persist('links') boundary, and
    // every display refresh rebuilds the Link Buttons from state within
    // the same interaction. No link logic is duplicated here. All message
    // output is plain text via textContent; user data never touches HTML
    // strings.
    // ------------------------------------------------------------------
    var LINK_MESSAGES = Object.freeze({
      name: 'The link name is invalid: use 1 to 50 characters with at ' +
        'least one non-whitespace character.',
      url: 'The link URL is invalid: use 1 to 2048 characters starting ' +
        'with http:// or https://.'
    });

    // Requirement 10.4: render the validation error as an on-page
    // plain-text message that names exactly the offending field(s). The
    // core classifier linkError(name, url) reports each field's validity
    // separately ({name, url} with true = invalid), so the message is
    // composed from those flags alone: an invalid name alone names the
    // name, an invalid URL alone names the URL, and a doubly invalid
    // submission names both fields in one message. A null/flag-free
    // argument clears the region after a successful interaction.
    function showLinkError(flags) {
      var region = byId('link-error');
      if (!region) {
        return;
      }
      if (!flags || (!flags.name && !flags.url)) {
        region.textContent = '';
        return;
      }
      var parts = [];
      if (flags.name) {
        parts.push(LINK_MESSAGES.name);
      }
      if (flags.url) {
        parts.push(LINK_MESSAGES.url);
      }
      region.textContent = parts.join(' ');
    }

    function clearLinkError() {
      showLinkError(null);
    }

    // Persist the link collection after a mutation, then refresh the
    // Link Buttons from the (already applied) in-memory state.
    // Requirements 3.1, 10.1, 10.3, 10.6: the re-render happens in the
    // same synchronous interaction regardless of the save outcome, and
    // persist()'s internal guard keeps the in-memory state applied while
    // surfacing the save-failure message through notify() on a failed
    // write (Requirement 10.6's session stays usable with the display
    // reflecting the last collection).
    function saveLinksAndRender() {
      persist('links');
      renderLinks();
    }

    // Requirements 10.1, 10.4: submit path for adding a Quick Link. The
    // core classifier decides acceptance by validating the name and the
    // URL separately:
    //  - a rejected submission leaves state.links, its serialized
    //    payload, the input fields, and every displayed Link Button
    //    unchanged (no state write, no persist, no re-render), while the
    //    classified flags drive the error message that names the invalid
    //    field(s);
    //  - an accepted submission mirrors the new collection (trimmed name,
    //    submitted URL, fresh unique id, appended at the end) into
    //    state, saves it within the same interaction, re-renders so the
    //    new Link Button appears labeled with its name, and clears the
    //    input fields and the error message.
    function onAddLink(event) {
      event.preventDefault();
      var nameInput = byId('link-name-input');
      var urlInput = byId('link-url-input');
      var name = nameInput && typeof nameInput.value === 'string' ?
        nameInput.value : '';
      var url = urlInput && typeof urlInput.value === 'string' ?
        urlInput.value : '';
      var result = addLink(state.links, name, url);
      if (!result.ok) {
        showLinkError(result.error);
        return;
      }
      state.links = result.links;
      saveLinksAndRender();
      if (nameInput) {
        nameInput.value = '';
      }
      if (urlInput) {
        urlInput.value = '';
      }
      clearLinkError();
    }

    // Requirements 10.3, 10.6: delete path. The core filter removes
    // exactly the matched Quick Link; remaining links keep their name,
    // URL, and position in the rebuilt list, and deleting the last link
    // re-renders an empty section without error. Storage is saved in the
    // same interaction, so a reload restores the collection without the
    // deleted link.
    function onDeleteLink(id) {
      state.links = deleteLink(state.links, id);
      saveLinksAndRender();
    }

    // Delegated click dispatch for the Quick Links section (task 6.6
    // consolidation: exactly one listener on the section container). It
    // routes the delete control by its data-action/data-id pair. The
    // 'link-open' action needs no interception: opening is performed by
    // the rendered anchor itself, whose href was assigned from the stored
    // URL with target="_blank" and rel="noopener noreferrer" (Requirement
    // 10.2), so the browser follows the link natively and the displayed
    // Link Buttons are never altered by an open. 'link-add' likewise
    // falls through untouched: the form's submit listener is the single
    // add path, so no action is handled twice.
    function onLinksSectionClick(event) {
      var target = event.target;
      if (!target || typeof target.closest !== 'function') {
        return;
      }
      var control = target.closest('[data-action]');
      if (!control) {
        return;
      }
      var section = byId('section-links');
      if (!section || !section.contains(control)) {
        return;
      }
      var action = control.getAttribute('data-action');
      var id = control.getAttribute('data-id');
      if (action === 'link-delete' && id !== null) {
        onDeleteLink(id);
      }
      /* 'link-open' and every other action fall through untouched so the
         anchor's native navigation behavior decides what happens. */
    }

    // Task 6.5 wiring: the add form's submit path plus the Quick Links
    // section container's single delegated click path.
    function startLinksController() {
      var form = byId('link-add-form');
      if (form) {
        form.addEventListener('submit', onAddLink);
      }
      var section = byId('section-links');
      if (section) {
        section.addEventListener('click', onLinksSectionClick);
      }
    }

    // cssEscape(): attribute-selector-safe quoting of a task id. Task ids
    // come from the id generator or validated storage, but the selector
    // is still built defensively — escaping keeps the lookup total.
    function cssEscape(value) {
      var raw = String(value);
      if (typeof window !== 'undefined' &&
        typeof window.CSS !== 'undefined' &&
        typeof window.CSS.escape === 'function') {
        return window.CSS.escape(raw);
      }
      return raw.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
    }

    // Controller attachment: the greeting/timer tick loops and the one
    // delegated listener per interactive section container attach here.
    // Boot itself stays render-only.
    function startControllers() {
      startGreeting();
      startTimerController();
      startTodoController();
      startLinksController();
    }

    // Boot sequence (Requirements 3.2, 3.3, 3.5, 3.6, 11.5):
    //  1. Guarded restore of both collections from Local Storage. Every
    //     failure path (unreadable storage, malformed JSON, shape-invalid
    //     entries) yields [] and a loadError flag, and a corrupt non-empty
    //     payload additionally surfaces the restore-error message through
    //     notify() into the shared message region while all static
    //     sections still render.
    //  2. Render the static Greeting and Focus Timer values.
    //  3. Render the Todo List and Quick Links sections from the restored
    //     state — saved task text and done styling, one Link Button per
    //     saved link, and empty sections when storage was empty/invalid.
    //  4. Hand off to the controller attachment seam.
    function boot() {
      loadCollections();
      renderGreeting();
      renderTimer();
      renderTasks();
      renderLinks();
      startControllers();

      // Requirements 1.2, 1.3, 1.4, 2.1, 2.2, 3.1, 3.2, 5.2, 5.3:
      // Theme boot + click wiring. resolveInitialTheme picks the saved
      // preference, falls back to the OS media query, then to "light".
      // The click handler toggles, persists, and re-applies the theme
      // within the same synchronous interaction so the cascade updates
      // instantly and the new preference is durable across reloads.
      var themeBtn = byId('theme-toggle');
      if (themeBtn) {
        var initialTheme = resolveInitialTheme(
          resolveStorage(undefined),
          typeof window !== 'undefined' ? window.matchMedia : null
        );
        applyTheme(initialTheme, document.documentElement, themeBtn);

        themeBtn.addEventListener('click', function () {
          var current = document.documentElement.dataset.theme || 'light';
          var next = toggleTheme(current);
          persistTheme(next, resolveStorage(undefined));
          applyTheme(next, document.documentElement, themeBtn);
        });
      }
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }
})(typeof window !== 'undefined' ? window : this);
