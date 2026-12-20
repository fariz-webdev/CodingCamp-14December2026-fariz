/* Unit and property tests for the Quick Links controller seams (task 6.5).
 *
 * Feature: todo-list-dashboard, Task 6.5 (quick links controller).
 * **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.6**
 *
 * js/app.js keeps all DOM wiring behind `typeof document !== 'undefined'`,
 * so under Node the Quick Links controller is exercised at its only
 * decision seams: the core functions it dispatches to (addLink,
 * deleteLink, linkError/isLinkNameValid/isLinkUrlValid), the persistence
 * boundary it saves through (persist('links', storage)), and the session
 * state it owns (state.links). Opening a Link Button (Requirement 10.2)
 * is satisfied purely by the rendered anchors — href assigned from the
 * stored URL with target="_blank" and rel="noopener noreferrer", with no
 * click interception — which the DOM integration tests of task 6.7 cover;
 * here the stored-URL availability for that assignment is asserted via
 * the round-trip serialization.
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

function resetSession(links) {
  core.state.links = links || [];
  core.notify(null);
}

function persistedPayload(storage) {
  return storage.getItem('tld.links.v1');
}

// ---------------------------------------------------------------------
// Unit scenarios mirroring the controller dispatch table
// ---------------------------------------------------------------------

// Requirements 10.1, 10.2, 10.6: a valid submission appends one link
// with the trimmed name and the submitted URL under a fresh id; the
// controller applies the result to state, persists, and the stored
// payload round-trips to exactly that collection — the same collection
// whose entries feed the anchor href/text assignments after a reload.
(function () {
  resetSession([]);
  var storage = storageWith({});
  var result = core.addLink(core.state.links, '  Docs  ', 'https://example.com/docs');
  assert.strictEqual(result.ok, true);
  core.state.links = result.links;
  assert.strictEqual(core.persist('links', storage), true);
  assert.strictEqual(core.state.links.length, 1);
  assert.strictEqual(core.state.links[0].name, 'Docs', 'name is stored trimmed for the button label');
  assert.strictEqual(core.state.links[0].url, 'https://example.com/docs', 'url is stored verbatim for the href');
  assert.strictEqual(
    persistedPayload(storage),
    core.serializeLinks(core.state.links),
    'stored payload equals the in-memory collection after the add'
  );
  var reloaded = core.parseLinks(persistedPayload(storage));
  assert.strictEqual(reloaded.length, 1);
  assert.strictEqual(reloaded[0].name, 'Docs');
  assert.strictEqual(reloaded[0].url, 'https://example.com/docs', 'reload restores the stored URL that anchors open');
})();

// Requirements 10.4 (and 10.1's rejection half): a rejected submission
// classifies name and URL validity separately — invalid name only, invalid
// URL only, and both — while the collection, its serialized payload, and
// therefore every displayed Link Button stay unchanged; the boundary
// lengths (50/51 for the name, 2048/2049 and the http(s) prefix for the
// URL) flip acceptance exactly once.
(function () {
  resetSession([{ id: 'l1', name: 'Kept', url: 'https://keep.example', createdAt: 1 }]);
  var storage = storageWith({
    'tld.links.v1': core.serializeLinks(core.state.links)
  });
  var before = persistedPayload(storage);

  // Invalid name only: blank and over-long names flag exactly the name.
  ['   ', '\t\n', new Array(52).join('n') /* 51 chars */].forEach(function (badName) {
    var flags = core.linkError(badName, 'https://example.com');
    assert.strictEqual(flags.name, true, 'blank/over-long name is flagged');
    assert.strictEqual(flags.url, false, 'valid URL is not flagged');
    var result = core.addLink(core.state.links, badName, 'https://example.com');
    assert.strictEqual(result.ok, false);
    assert.deepStrictEqual(result.error, flags, 'addLink rejection carries the per-field flags');
    assert.strictEqual(result.links, core.state.links, 'rejected add returns the untouched collection');
  });

  // Boundary: 50-char name accepts, 51 rejects.
  var fifty = new Array(51).join('x'); // 50 chars
  assert.strictEqual(core.isLinkNameValid(fifty), true);
  assert.strictEqual(core.isLinkNameValid(fifty + 'x'), false);

  // Invalid URL only: empty, scheme-less, ftp://, and over-long flag
  // exactly the URL.
  ['', 'example.com/docs', 'ftp://example.com', new Array(2050).join('u') /* 2049 chars */]
    .forEach(function (badUrl) {
      var flags = core.linkError('Valid name', badUrl);
      assert.strictEqual(flags.name, false, 'valid name is not flagged');
      assert.strictEqual(flags.url, true, 'invalid URL is flagged');
      var result = core.addLink(core.state.links, 'Valid name', badUrl);
      assert.strictEqual(result.ok, false);
      assert.deepStrictEqual(result.error, flags);
      assert.strictEqual(result.links, core.state.links);
    });

  // Boundary: 2048-char http URL accepts, 2049 rejects.
  var longOk = 'https://' + new Array(2041).join('u'); // 8 + 2040 = 2048
  assert.strictEqual(longOk.length, 2048);
  assert.strictEqual(core.isLinkUrlValid(longOk), true);
  assert.strictEqual(core.isLinkUrlValid(longOk + 'u'), false);

  // Both invalid at once: both flags set, still no mutation.
  var both = core.linkError('   ', 'ftp://x');
  assert.strictEqual(both.name, true);
  assert.strictEqual(both.url, true);
  var bothResult = core.addLink(core.state.links, '   ', 'ftp://x');
  assert.strictEqual(bothResult.ok, false);
  assert.deepStrictEqual(bothResult.error, { name: true, url: true });

  assert.strictEqual(persistedPayload(storage), before, 'no rejected submission touched storage');
  assert.strictEqual(core.state.links.length, 1, 'no rejected submission grew the collection');
})();

// Requirements 10.3, 10.6: deleting keeps every remaining link's fields
// and order, persists the smaller payload, and deleting the last link
// yields an empty collection that serializes to '[]' — so a reload
// displays exactly the collection last saved, without the deleted link.
(function () {
  resetSession([
    { id: 'l1', name: 'First', url: 'https://one.example', createdAt: 1 },
    { id: 'l2', name: 'Second', url: 'http://two.example', createdAt: 2 },
    { id: 'l3', name: 'Third', url: 'https://three.example', createdAt: 3 }
  ]);
  var storage = storageWith({});
  core.state.links = core.deleteLink(core.state.links, 'l2');
  assert.deepStrictEqual(
    core.state.links.map(function (l) { return l.id; }),
    ['l1', 'l3'],
    'remaining links keep their relative order'
  );
  assert.strictEqual(core.state.links[0].name, 'First');
  assert.strictEqual(core.state.links[0].url, 'https://one.example');
  core.persist('links', storage);
  assert.strictEqual(persistedPayload(storage), core.serializeLinks(core.state.links));
  assert.deepStrictEqual(core.parseLinks(persistedPayload(storage)), core.state.links);
  core.state.links = core.deleteLink(core.state.links, 'l1');
  core.state.links = core.deleteLink(core.state.links, 'l3');
  assert.deepStrictEqual(core.state.links, [], 'deleting the last link yields the empty collection');
  core.persist('links', storage);
  assert.strictEqual(persistedPayload(storage), '[]');
  assert.deepStrictEqual(core.parseLinks(persistedPayload(storage)), []);
})();

// Requirements 10.6, 3.4: a save failure leaves the applied in-memory
// mutation in place, surfaces the save-failure message, and a later save
// against a recovered facade persists the session state — the display
// and the controller stay usable for further interactions.
(function () {
  resetSession([]);
  var map = {};
  var failing = throwingWriteStorage(map);
  var result = core.addLink(core.state.links, 'Unsaved link', 'https://unsaved.example');
  assert.strictEqual(result.ok, true);
  core.state.links = result.links; // controller applies the mutation first
  assert.strictEqual(core.persist('links', failing), false, 'failing facade reports the failed save');
  assert.strictEqual(core.notifications.last, core.MESSAGES.saveFailed, 'save failure surfaces its message');
  assert.strictEqual(core.state.links.length, 1, 'session state keeps the mutation (usable display)');
  var recovered = storageWith(map);
  assert.strictEqual(core.persist('links', recovered), true, 'next save against recovered storage succeeds');
  assert.strictEqual(persistedPayload(recovered), core.serializeLinks(core.state.links));
  assert.strictEqual(core.notifications.last, null, 'successful save clears the failure message');
})();

// ---------------------------------------------------------------------
// Property: quick-links controller-seam invariants across random inputs
// **Validates: Requirements 10.1, 10.3, 10.4**
//
// For any link collection and any entered name/URL pair, the seams the
// Quick Links controller dispatches to uphold: acceptance matches the
// per-field linkError classification exactly (so the error message can
// name the offending field(s)); accepted adds append a trimmed-name entry
// with the entered URL while earlier entries keep identity and order;
// rejected adds return the untouched collection; and deletions exclude
// exactly one entry with every remaining entry equal and in order, the
// last-entry deletion yielding [].
// ---------------------------------------------------------------------
var linkArb = fc.record({
  id: fc.string({ minLength: 1, maxLength: 12 }),
  name: fc.string({ minLength: 1, maxLength: 20 }).filter(function (s) {
    return s.trim().length >= 1 && s.trim().length <= core.LINK_NAME_MAX_LENGTH;
  }),
  url: fc.constantFrom('http://a.example', 'https://b.example/path', 'https://c.example')
});

function linkCollectionArb() {
  return fc.array(linkArb, { maxLength: 8 }).filter(function (links) {
    var seen = {};
    for (var i = 0; i < links.length; i += 1) {
      if (seen[links[i].id]) {
        return false;
      }
      seen[links[i].id] = true;
    }
    return true;
  });
}

var enteredNameArb = fc.oneof(
  fc.constant(''),
  fc.constant('   \t '),
  fc.string({ minLength: 1, maxLength: 12 }),
  fc.string({ maxLength: 8 }).map(function (s) {
    return s + new Array(52).join('n'); // push past 50 chars
  })
);

var enteredUrlArb = fc.oneof(
  fc.constant(''),
  fc.constant('ftp://scheme.example'),
  fc.constant('scheme-less.example'),
  fc.string({ minLength: 1, maxLength: 40 }),
  fc.constant('https://').map(function (p) {
    return p + new Array(2050).join('u'); // push past 2048 chars
  })
);

fc.assert(
  fc.property(
    linkCollectionArb(), enteredNameArb, enteredUrlArb,
    function (links, enteredName, enteredUrl) {
      var payloadOf = function (list) {
        return core.serializeLinks(list);
      };

      // Add seam: acceptance mirrors the per-field classifier exactly.
      var flags = core.linkError(enteredName, enteredUrl);
      var add = core.addLink(links, enteredName, enteredUrl);
      assert.strictEqual(add.ok, !(flags.name || flags.url), 'add acceptance matches linkError classification');
      if (add.ok) {
        assert.strictEqual(add.links.length, links.length + 1);
        assert.strictEqual(add.links[links.length].name, enteredName.trim(), 'appended entry stores the trimmed name');
        assert.strictEqual(add.links[links.length].url, enteredUrl, 'appended entry stores the entered URL');
        assert.notStrictEqual(add.link.id, '');
        for (var i = 0; i < links.length; i += 1) {
          assert.strictEqual(add.links[i], links[i], 'earlier links keep identity/order');
        }
        assert.strictEqual(
          core.isLinkUrlValid(add.links[links.length].url),
          true,
          'stored URL is openable through an anchor href'
        );
      } else {
        assert.deepStrictEqual(add.error, flags, 'rejection flags identify exactly the invalid field(s)');
        assert.strictEqual(add.links, links, 'rejected add leaves the collection untouched');
        assert.strictEqual(payloadOf(add.links), payloadOf(links), 'rejected add keeps the serialized payload identical');
      }

      // Delete seam: remaining entries equal and in order; last-entry
      // deletion yields [].
      if (links.length > 0) {
        var delId = links[links.length - 1].id;
        var afterDelete = core.deleteLink(links, delId);
        assert.deepStrictEqual(
          afterDelete,
          links.filter(function (l) { return l.id !== delId; }),
          'deletion preserves every remaining entry and its order'
        );
        if (links.length === 1) {
          assert.deepStrictEqual(afterDelete, []);
        }
      }
    }
  ),
  { numRuns: 150 }
);

resetSession([]);
console.log('Quick Links controller: add/delete seams, per-field validation naming, append/delete persistence, save-failure behavior, and reload round-trip verified.');
