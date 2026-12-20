/* Static verification of the dashboard's shipped file layout and the
 * zero-external-reference guarantee.
 *
 * Feature: todo-list-dashboard, Task 8.1 static verification.
 * Validates: Requirements 1.1, 1.3, 2.1, 2.3
 *
 * Two checks, both plain Node built-ins (fs/path) with no new runtime
 * dependencies:
 *
 * 1. Layout: the workspace's HTML/CSS/JavaScript source-file set is
 *    exactly { index.html, css/styles.css, js/app.js }. The recursive
 *    scan skips hidden directories (.git, .kiro where this harness
 *    lives), node_modules vendor trees, and lockfiles, so development
 *    artifacts never count as shipped sources; any extra .html/.css/.js
 *    source or any missing expected file fails the check.
 *
 * 2. Zero external references: each shipped file's text is scanned for
 *    static references to external resources — external <script src> /
 *    <link href> markup, @import/@font-face/url(...) asset loads in CSS,
 *    network APIs and CDN/font hosts in JavaScript. The checks target
 *    statically authored references only: the app deliberately stores
 *    user-submitted http(s):// URL strings at runtime (validated and
 *    assigned via property assignment), so bare scheme literals in code,
 *    regexes, and comments are not flagged. Success reports "none found".
 */
'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');

var loader = require('./loader');
var WORKSPACE_ROOT = loader.WORKSPACE_ROOT;

var EXPECTED_SOURCES = ['index.html', 'css/styles.css', 'js/app.js'];

// ------------------------------------------------------------------
// Check 1: shipped source-file set (Requirements 1.1, 2.1)
// ------------------------------------------------------------------

var SOURCE_EXTENSIONS = ['.html', '.css', '.js'];

function isHidden(name) {
  return name.charAt(0) === '.';
}

function collectSourceFiles(dir, found) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (entry) {
    var fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Hidden directories (.git, .kiro with this harness, editor dirs)
      // and node_modules vendor trees are development-time artifacts,
      // never shipped sources.
      if (!isHidden(entry.name) && entry.name !== 'node_modules') {
        collectSourceFiles(fullPath, found);
      }
      return;
    }
    if (!entry.isFile()) {
      return;
    }
    var ext = path.extname(entry.name).toLowerCase();
    if (SOURCE_EXTENSIONS.indexOf(ext) !== -1) {
      found.push(path.relative(WORKSPACE_ROOT, fullPath));
    }
  });
}

function verifyLayout() {
  var found = [];
  collectSourceFiles(WORKSPACE_ROOT, found);

  var expectedSorted = EXPECTED_SOURCES.slice().sort();
  var foundSorted = found.slice().sort();

  var missing = expectedSorted.filter(function (rel) {
    return foundSorted.indexOf(rel) === -1;
  });
  var extra = foundSorted.filter(function (rel) {
    return expectedSorted.indexOf(rel) === -1;
  });

  assert.strictEqual(
    foundSorted.join('|'),
    expectedSorted.join('|'),
    'workspace source-file set must be exactly [' + expectedSorted.join(', ') +
      ']; missing: [' + (missing.join(', ') || 'none') + '], unexpected: [' +
      (extra.join(', ') || 'none') + ']'
  );

  EXPECTED_SOURCES.forEach(function (rel) {
    assert.ok(
      fs.existsSync(path.join(WORKSPACE_ROOT, rel)),
      'expected shipped source file ' + rel + ' must exist'
    );
  });

  console.log(
    'Layout: source-file set is exactly [' + expectedSorted.join(', ') +
      '] — no additional HTML/CSS/JS source files found.'
  );
}

// ------------------------------------------------------------------
// Check 2: zero external references (Requirements 1.3, 2.3)
// ------------------------------------------------------------------

/* Patterns are matched per line and reported with file, line number,
 * and the matched snippet. Each pattern targets a static external
 * reference form; runtime handling of user-supplied URL strings
 * (validation predicates, property-assigned hrefs) is intentionally
 * out of scope so the check cannot false-positive on it. */

// Hostname fragments of well-known script/font/asset CDNs and hosted
// font services; a static reference to any of these is a violation.
var CDN_HOST_PATTERN =
  /(?:fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|cdn\.|cdnjs\.cloudflare\.com|unpkg\.com|jsdelivr\.net|rawgit\.com|ajax\.googleapis\.com)/i;

// Resource-loading markup attributes: src=/href= pointing at an
// absolute or protocol-relative external URL, or a <base href> alias.
var EXTERNAL_ATTR_PATTERN = /(?:src|href|action)\s*=\s*["']\s*(?:https?:\/\/|\/\/)/i;

// Network-facing APIs and resource-injection primitives in JavaScript.
var JS_NETWORK_PATTERN =
  /(?:\bfetch\s*\(|XMLHttpRequest|WebSocket|\bimportScripts\s*\(|createElement\(\s*['"]script['"]|\.appendChild\(\s*\w+\.createElement\(\s*['"]script['"])/;

// Dynamic module/resource loading in JavaScript.
var JS_DYNAMIC_IMPORT_PATTERN = /\bimport\s*\(/;

// CSS external asset references: import statements, font-face blocks,
// and url(...) loads that are not inline data: URIs.
var CSS_EXTERNAL_ASSET_PATTERN = /@import\b|@font-face\b|url\(\s*(?!['"]?data:)/i;

function scanFile(relPath, patterns) {
  var absPath = path.join(WORKSPACE_ROOT, relPath);
  var text = fs.readFileSync(absPath, 'utf8');
  var lines = text.split(/\r?\n/);
  var violations = [];

  patterns.forEach(function (rule) {
    lines.forEach(function (line, index) {
      if (rule.pattern.test(line)) {
        violations.push(
          relPath + ':' + (index + 1) + ' ' + rule.kind + ' — ' + line.trim()
        );
      }
    });
  });

  return violations;
}

function verifyZeroExternalReferences() {
  var violations = [];

  var htmlRules = [
    { kind: 'CDN/font host reference', pattern: CDN_HOST_PATTERN },
    { kind: 'external resource attribute', pattern: EXTERNAL_ATTR_PATTERN }
  ];
  var cssRules = [
    { kind: 'CDN/font host reference', pattern: CDN_HOST_PATTERN },
    { kind: 'external CSS asset load', pattern: CSS_EXTERNAL_ASSET_PATTERN }
  ];
  var jsRules = [
    { kind: 'CDN/font host reference', pattern: CDN_HOST_PATTERN },
    { kind: 'network API or script injection', pattern: JS_NETWORK_PATTERN },
    { kind: 'dynamic module load', pattern: JS_DYNAMIC_IMPORT_PATTERN }
  ];

  violations = violations.concat(
    scanFile('index.html', htmlRules),
    scanFile('css/styles.css', cssRules),
    scanFile('js/app.js', jsRules)
  );

  assert.strictEqual(
    violations.length,
    0,
    'external resource references found:\n  ' +
      (violations.join('\n  ') || 'none')
  );

  console.log(
    'Zero-network: scanned index.html, css/styles.css, js/app.js for ' +
      'external script, stylesheet, font, and CDN references — none found.'
  );
}

verifyLayout();
verifyZeroExternalReferences();
console.log('PASS static-verification.test.js (layout + zero-network)');
