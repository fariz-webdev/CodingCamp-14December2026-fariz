/* Unit tests for the boot-time restore path exercised by js/app.js.
 *
 * Feature: todo-list-dashboard, Task 6.1 (state, boot sequence, restore).
 * Validates: Requirements 3.2, 3.3, 3.5, 3.6
 *
 * js/app.js keeps all DOM wiring behind `typeof document !== 'undefined'`,
 * so under Node the boot sequence is exercised at its core seam:
 * loadCollections() against injectable storage facades. The browser-side
 * restore rendering (rows rebuilt from state, restore-error message region)
 * is covered by the DOM integration tests of task 6.7.
 */
'use strict';

var assert = require('assert');
var loader = require('./loader');

var core = loader.loadDashboardCore();

function storageWith(map) {
  return {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
    },
    setItem: function (key, value) {
      map[key] = String(value);
    },
    removeItem: function (key) {
      delete map[key];
    }
  };
}

function validTask(id, text, done) {
  return { id: id, text: text, done: !!done, createdAt: 1234567890 };
}

function validLink(id, name, url) {
  return { id: id, name: name, url: url, createdAt: 1234567890 };
}

// Requirement 3.2: saved tasks and links are restored from storage into
// the boot state with their saved fields intact.
(function () {
  var storage = storageWith({
    'tld.tasks.v1': JSON.stringify([
      validTask('t1', 'Ship the dashboard', false),
      validTask('t2', 'Review the spec', true)
    ]),
    'tld.links.v1': JSON.stringify([
      validLink('l1', 'Search', 'https://example.com/search')
    ])
  });
  var restored = core.loadCollections(storage);
  assert.strictEqual(restored.tasks.length, 2, 'both saved tasks restore');
  assert.strictEqual(restored.tasks[0].text, 'Ship the dashboard');
  assert.strictEqual(restored.tasks[1].done, true, 'saved done state restores');
  assert.strictEqual(restored.links.length, 1, 'saved links restore');
  assert.strictEqual(restored.links[0].name, 'Search');
  assert.strictEqual(restored.links[0].url, 'https://example.com/search');
  assert.strictEqual(core.state.tasks.length, 2, 'state mirrors restored tasks');
  assert.strictEqual(core.state.links.length, 1, 'state mirrors restored links');
  assert.strictEqual(restored.loadError, false, 'valid payload is not an error');
  assert.strictEqual(core.notifications.last, null, 'no restore message');
})();

// Requirement 3.3: no saved data renders the empty collections.
(function () {
  var restored = core.loadCollections(storageWith({}));
  assert.deepStrictEqual(restored.tasks, [], 'missing keys restore empty tasks');
  assert.deepStrictEqual(restored.links, [], 'missing keys restore empty links');
  assert.strictEqual(restored.loadError, false, 'first-run is not an error');
  assert.strictEqual(core.notifications.last, null);
})();

// Requirements 3.5, 3.6, 11.5: malformed stored data degrades to empty
// collections without throwing, flags the restore failure, and a later
// valid save replaces the invalid payload.
(function () {
  var storage = storageWith({
    'tld.tasks.v1': '{"corrupted": true',
    'tld.links.v1': JSON.stringify([
      validLink('l1', 'Bad URL', 'ftp://example.com')
    ])
  });
  var restored = core.loadCollections(storage);
  assert.deepStrictEqual(restored.tasks, [], 'corrupt JSON yields empty tasks');
  assert.deepStrictEqual(restored.links, [], 'shape-invalid link yields empty links');
  assert.strictEqual(restored.loadError, true, 'corruption is flagged for the restore-error indication');
  assert.strictEqual(
    core.notifications.last,
    core.MESSAGES.restoreFailed,
    'restore failure surfaces its message'
  );

  core.state.links = [validLink('l9', 'Docs', 'https://example.com/docs')];
  assert.strictEqual(core.persist('links', storage), true, 'valid save succeeds');
  assert.strictEqual(
    storage.getItem('tld.links.v1'),
    core.serializeLinks(core.state.links),
    'valid save replaces the invalid payload (Requirement 3.6)'
  );
  core.state.links = [];
  core.persist('links', storage);
  core.notify(null);
})();

// Requirement 3.5: an unreadable storage facade still yields empty
// collections without an unhandled error, keeping the boot usable.
(function () {
  var throwing = {
    getItem: function () { throw new Error('unavailable'); },
    setItem: function () { throw new Error('unavailable'); },
    removeItem: function () { throw new Error('unavailable'); }
  };
  var restored = core.loadCollections(throwing);
  assert.deepStrictEqual(restored.tasks, [], 'unreadable storage yields empty tasks');
  assert.deepStrictEqual(restored.links, [], 'unreadable storage yields empty links');
  assert.strictEqual(restored.loadError, false, 'unreadable storage is not detected corruption');
  core.notify(null);
})();

console.log('Restore: loadCollections mirrored restored collections, empty and corrupt fallbacks, and restore-error flagging.');
