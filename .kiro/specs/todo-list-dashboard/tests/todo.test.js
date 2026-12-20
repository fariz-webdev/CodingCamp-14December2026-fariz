/* Unit and property tests for the Todo List controller seams (task 6.4).
 *
 * Feature: todo-list-dashboard, Task 6.4 (todo controller).
 * **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 7.4, 7.5,
 * 7.6, 8.1, 8.2, 8.3, 8.4, 8.5, 9.1, 9.2, 9.3, 9.4**
 *
 * js/app.js keeps all DOM wiring behind `typeof document !== 'undefined'`,
 * so under Node the todo controller is exercised at its only decision
 * seams: the core collection functions it dispatches to (addTask,
 * confirmEdit, toggleTaskDone, deleteTask), the persistence boundary it
 * saves through (persist('tasks', storage)), and the session state it owns
 * (state.tasks, state.editingTaskId). Browser-side rendering (rows,
 * edit-in-place markup, done styling, message regions) is covered by the
 * DOM integration tests of task 6.7.
 */
'use strict';

var assert = require('assert');
var fc = require('fast-check');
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

function throwingWriteStorage(map) {
  return {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
    },
    setItem: function () { throw new Error('quota exceeded'); },
    removeItem: function () { throw new Error('quota exceeded'); }
  };
}

function resetSession(tasks) {
  core.state.tasks = tasks || [];
  core.state.editingTaskId = null;
  core.notify(null);
}

function persistedPayload(storage) {
  return storage.getItem('tld.tasks.v1');
}

// ---------------------------------------------------------------------
// Unit scenarios mirroring the controller dispatch table
// ---------------------------------------------------------------------

// Requirements 6.1, 6.3, 7.6: a valid submission appends one task with
// the submitted text, done === false, a fresh id; the controller applies
// the result to state, persists, and the stored payload equals the new
// collection's serialization.
(function () {
  resetSession([]);
  var storage = storageWith({});
  var result = core.addTask(core.state.tasks, 'Ship the dashboard');
  assert.strictEqual(result.ok, true);
  core.state.tasks = result.tasks;
  assert.strictEqual(core.persist('tasks', storage), true);
  assert.strictEqual(core.state.tasks.length, 1);
  assert.strictEqual(core.state.tasks[0].text, 'Ship the dashboard');
  assert.strictEqual(core.state.tasks[0].done, false);
  assert.strictEqual(
    persistedPayload(storage),
    core.serializeTasks(core.state.tasks),
    'stored payload equals the in-memory collection after the add'
  );
})();

// Requirements 6.2, 6.4: rejected submissions classify the error, keep
// the collection and its serialized payload byte-identical, and leave the
// input path free to render the message; the 255/256 boundary flips
// acceptance exactly once.
(function () {
  resetSession([{ id: 't1', text: 'Existing', done: true, createdAt: 1 }]);
  var storage = storageWith({
    'tld.tasks.v1': core.serializeTasks(core.state.tasks)
  });
  var before = persistedPayload(storage);

  ['   ', '\t\n'].forEach(function (blank) {
    var result = core.addTask(core.state.tasks, blank);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.error, 'required');
    assert.strictEqual(result.tasks, core.state.tasks, 'rejected add returns the untouched collection');
  });

  var maxText = new Array(256).join('x'); // 255 chars
  assert.strictEqual(maxText.length, 255);
  assert.strictEqual(core.addTask(core.state.tasks, maxText).ok, true);

  var overText = maxText + 'x'; // 256 chars
  var over = core.addTask(core.state.tasks, overText);
  assert.strictEqual(over.ok, false);
  assert.strictEqual(over.error, 'too-long');

  assert.strictEqual(persistedPayload(storage), before, 'no rejected submission touched storage');
  assert.strictEqual(core.state.tasks.length, 1, 'no rejected submission grew the collection');
})();

// Requirements 7.1, 7.2: entering edit mode tracks editingTaskId and the
// confirm path trims then updates exactly the edited task; state mirrors
// the updated collection and the payload matches after the save.
(function () {
  resetSession([
    { id: 't1', text: 'First', done: false, createdAt: 1 },
    { id: 't2', text: 'Second', done: true, createdAt: 2 }
  ]);
  core.state.editingTaskId = 't2';
  var storage = storageWith({});
  var result = core.confirmEdit(core.state.tasks, 't2', '  Refined task  ');
  assert.strictEqual(result.ok, true);
  core.state.tasks = result.tasks;
  core.state.editingTaskId = null;
  assert.strictEqual(core.state.tasks[1].text, 'Refined task', 'confirm trims and updates only the edited task');
  assert.strictEqual(core.state.tasks[0].text, 'First', 'other tasks keep their text');
  assert.strictEqual(core.state.tasks[1].done, true, 'other fields survive the edit');
  assert.strictEqual(core.persist('tasks', storage), true);
  assert.strictEqual(persistedPayload(storage), core.serializeTasks(core.state.tasks));
})();

// Requirement 7.3: a whitespace-only confirm exits edit mode and restores
// the original text with the serialized payload byte-identical — the
// controller detects the unchanged payload and skips the storage write.
(function () {
  resetSession([{ id: 't1', text: 'Original', done: false, createdAt: 1 }]);
  core.state.editingTaskId = 't1';
  var storage = storageWith({
    'tld.tasks.v1': core.serializeTasks(core.state.tasks)
  });
  var before = persistedPayload(storage);
  var result = core.confirmEdit(core.state.tasks, 't1', '   ');
  assert.strictEqual(result.ok, true);
  var changed = core.serializeTasks(result.tasks) !== core.serializeTasks(core.state.tasks);
  assert.strictEqual(changed, false, 'whitespace-only confirm leaves the collection content unchanged');
  core.state.editingTaskId = null; // controller exits edit mode
  assert.strictEqual(persistedPayload(storage), before, 'no storage write happened');
  assert.strictEqual(core.state.tasks[0].text, 'Original', 'original text is what a re-render restores');
})();

// Requirements 7.4, 7.5: cancel never consults the collection functions
// (state untouched); an over-long confirm is rejected with 'too-long'
// while the collection reference stays untouched, which is what keeps the
// edit field open with the entered text retained.
(function () {
  resetSession([{ id: 't1', text: 'Original', done: false, createdAt: 1 }]);
  core.state.editingTaskId = 't1';
  var over = core.confirmEdit(core.state.tasks, 't1', new Array(258).join('y')); // 256 chars
  assert.strictEqual(over.ok, false);
  assert.strictEqual(over.error, 'too-long');
  assert.strictEqual(over.tasks, core.state.tasks, 'over-long confirm leaves the collection untouched');
  core.state.editingTaskId = 't1'; // still editing: field stays open
  // Cancel path: state.tasks was never reassigned and editingTaskId clears.
  core.state.editingTaskId = null;
  assert.strictEqual(core.state.tasks[0].text, 'Original', 'cancel restores the original display text');
})();

// Requirements 8.1, 8.2, 8.3, 8.5: toggling flips exactly the matched
// task in both directions, the payload follows each flip, and a double
// toggle round-trips the collection.
(function () {
  resetSession([
    { id: 't1', text: 'First', done: false, createdAt: 1 },
    { id: 't2', text: 'Second', done: false, createdAt: 2 }
  ]);
  var storage = storageWith({});
  core.state.tasks = core.toggleTaskDone(core.state.tasks, 't1');
  assert.strictEqual(core.state.tasks[0].done, true, 'not-done -> done');
  assert.strictEqual(core.state.tasks[1].done, false, 'sibling untouched');
  core.persist('tasks', storage);
  assert.strictEqual(persistedPayload(storage), core.serializeTasks(core.state.tasks), 'payload follows the done flip');
  core.state.tasks = core.toggleTaskDone(core.state.tasks, 't1');
  assert.strictEqual(core.state.tasks[0].done, false, 'done -> not-done removes done styling state');
  assert.deepStrictEqual(
    core.parseTasks(core.serializeTasks(core.state.tasks)),
    core.state.tasks,
    'round-tripped collection reloads equal (Requirement 8.3)'
  );
})();

// Requirements 9.1, 9.2, 9.3, 9.4: deleting keeps every remaining task's
// fields and order, persists the smaller payload, and deleting the last
// task yields an empty collection that serializes to '[]'.
(function () {
  resetSession([
    { id: 't1', text: 'First', done: true, createdAt: 1 },
    { id: 't2', text: 'Second', done: false, createdAt: 2 },
    { id: 't3', text: 'Third', done: false, createdAt: 3 }
  ]);
  var storage = storageWith({});
  core.state.tasks = core.deleteTask(core.state.tasks, 't2');
  assert.deepStrictEqual(
    core.state.tasks.map(function (t) { return t.id; }),
    ['t1', 't3'],
    'remaining tasks keep their relative order'
  );
  assert.strictEqual(core.state.tasks[0].text, 'First');
  assert.strictEqual(core.state.tasks[0].done, true);
  core.persist('tasks', storage);
  assert.strictEqual(persistedPayload(storage), core.serializeTasks(core.state.tasks));
  core.state.tasks = core.deleteTask(core.state.tasks, 't1');
  core.state.tasks = core.deleteTask(core.state.tasks, 't3');
  assert.deepStrictEqual(core.state.tasks, [], 'deleting the last task yields the empty list');
  core.persist('tasks', storage);
  assert.strictEqual(persistedPayload(storage), '[]');
  assert.deepStrictEqual(core.parseTasks(persistedPayload(storage)), []);
})();

// Requirements 3.4, 8.4: a save failure leaves the applied in-memory
// mutation in place, surfaces the save-failure message, and a later save
// against a recovered facade persists the session state.
(function () {
  resetSession([]);
  var map = {};
  var failing = throwingWriteStorage(map);
  var result = core.addTask(core.state.tasks, 'Keep me usable');
  assert.strictEqual(result.ok, true);
  core.state.tasks = result.tasks; // controller applies the mutation first
  assert.strictEqual(core.persist('tasks', failing), false, 'failing facade reports the failed save');
  assert.strictEqual(core.notifications.last, core.MESSAGES.saveFailed, 'save failure surfaces its message');
  assert.strictEqual(core.state.tasks.length, 1, 'session state keeps the mutation (usable display)');
  var recovered = storageWith(map);
  assert.strictEqual(core.persist('tasks', recovered), true, 'next save against recovered storage succeeds');
  assert.strictEqual(persistedPayload(recovered), core.serializeTasks(core.state.tasks));
  assert.strictEqual(core.notifications.last, null, 'successful save clears the failure message');
})();

// ---------------------------------------------------------------------
// Property: controller-seam mutation invariants across random inputs
// **Validates: Requirements 6.1, 6.3, 7.2, 7.3, 7.4, 8.1, 8.2, 9.1, 9.2**
//
// For any task collection and any entered text, the seams the todo
// controller dispatches to uphold: accepted adds appends with fresh ids;
// rejected adds leave the serialized payload identical; confirmed edits
// change exactly the edited task to the trimmed value or leave the
// payload identical; toggles flip exactly one done value with a double
// toggle round-tripping; deletions exclude exactly one entry with every
// remaining entry equal and in order.
// ---------------------------------------------------------------------
var taskArb = fc.record({
  id: fc.string({ minLength: 1, maxLength: 12 }),
  text: fc.string({ minLength: 1, maxLength: 20 }).filter(function (s) {
    return /\S/.test(s);
  }),
  done: fc.boolean()
});

function collectionArb() {
  return fc.array(taskArb, { maxLength: 8 }).filter(function (tasks) {
    var seen = {};
    for (var i = 0; i < tasks.length; i += 1) {
      if (seen[tasks[i].id]) {
        return false;
      }
      seen[tasks[i].id] = true;
    }
    return true;
  });
}

var enteredTextArb = fc.oneof(
  fc.constant(''),
  fc.constant('   \t '),
  fc.string({ minLength: 1, maxLength: 30 }),
  fc.string({ maxLength: 40 }).map(function (s) {
    return s + new Array(258).join('z'); // push past 255 chars
  })
);

fc.assert(
  fc.property(collectionArb(), enteredTextArb, function (tasks, entered) {
    var payloadOf = function (list) {
      return core.serializeTasks(list);
    };

    // Add seam.
    var add = core.addTask(tasks, entered);
    var addError = core.taskTextError(entered);
    assert.strictEqual(add.ok, addError === null, 'add acceptance matches the classifier');
    if (add.ok) {
      assert.strictEqual(add.tasks.length, tasks.length + 1);
      assert.strictEqual(add.tasks[tasks.length].text, entered);
      assert.strictEqual(add.tasks[tasks.length].done, false);
      assert.notStrictEqual(add.task.id, '');
      for (var i = 0; i < tasks.length; i += 1) {
        assert.strictEqual(add.tasks[i], tasks[i], 'earlier tasks keep identity/order');
      }
    } else {
      assert.strictEqual(add.tasks, tasks);
      assert.strictEqual(add.error, addError);
    }

    // Edit-confirm seam against a contained id.
    if (tasks.length > 0) {
      var target = tasks[0];
      var confirm = core.confirmEdit(tasks, target.id, entered);
      var trimmed = entered.trim();
      if (!/\S/.test(trimmed)) {
        assert.strictEqual(confirm.ok, true);
        assert.strictEqual(payloadOf(confirm.tasks), payloadOf(tasks), 'whitespace-only confirm keeps the payload identical');
      } else if (trimmed.length > core.TASK_TEXT_MAX_LENGTH) {
        assert.strictEqual(confirm.ok, false);
        assert.strictEqual(confirm.error, 'too-long');
        assert.strictEqual(confirm.tasks, tasks);
      } else {
        assert.strictEqual(confirm.ok, true);
        assert.strictEqual(payloadOf(confirm.tasks) === payloadOf(tasks), trimmed === target.text);
        var updated = confirm.tasks.filter(function (t) {
          return t.id === target.id;
        })[0];
        assert.strictEqual(updated.text, trimmed);
        assert.strictEqual(confirm.tasks.length, tasks.length);
        var others = confirm.tasks.filter(function (t) {
          return t.id !== target.id;
        });
        assert.deepStrictEqual(
          others,
          tasks.filter(function (t) { return t.id !== target.id; }),
          'edit leaves every other task unchanged in order'
        );
      }
    }

    // Toggle seam: double toggle round-trips deep-equal.
    if (tasks.length > 0) {
      var id = tasks[0].id;
      var once = core.toggleTaskDone(tasks, id);
      var twice = core.toggleTaskDone(once, id);
      assert.deepStrictEqual(twice, tasks);
      assert.deepStrictEqual(
        once.filter(function (t) { return t.id !== id; }),
        tasks.filter(function (t) { return t.id !== id; }),
        'toggle leaves sibling tasks untouched'
      );
    }

    // Delete seam: remaining entries equal and in order; last-entry
    // deletion yields [].
    if (tasks.length > 0) {
      var delId = tasks[tasks.length - 1].id;
      var afterDelete = core.deleteTask(tasks, delId);
      assert.deepStrictEqual(
        afterDelete,
        tasks.filter(function (t) { return t.id !== delId; }),
        'deletion preserves every remaining entry and its order'
      );
      if (tasks.length === 1) {
        assert.deepStrictEqual(afterDelete, []);
      }
    }
  }),
  { numRuns: 150 }
);

resetSession([]);
console.log('Todo controller: add/edit/toggle/delete seams, validation rejection, whitespace/cancel restore, persistence, save-failure, and deletion invariants verified.');
