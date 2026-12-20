/* One-shot test runner for the development-only property-test harness.
 *
 * Feature: todo-list-dashboard, Task 2.1 harness scaffolding.
 * Validates: Requirements 1.1, 1.3
 *
 * Discovers every `*.test.js` file in this tests directory (excluding
 * node_modules), requires each once under Node, and exits non-zero if any
 * test file throws or reports a failure. No watch mode: `npm test` executes
 * all test files once and terminates. Later tasks (2.3, 2.5, 2.7, 2.9,
 * 2.11, 2.13, 2.15, 2.16, 6.7) drop new `*.test.js` files into this
 * directory and they are picked up automatically.
 */
'use strict';

var fs = require('fs');
var path = require('path');

var TEST_DIR = __dirname;

function discoverTestFiles() {
  return fs
    .readdirSync(TEST_DIR)
    .filter(function (name) {
      if (!name.endsWith('.test.js')) {
        return false;
      }
      var fullPath = path.join(TEST_DIR, name);
      return fs.statSync(fullPath).isFile();
    })
    .sort();
}

function run() {
  var testFiles = discoverTestFiles();

  if (testFiles.length === 0) {
    console.log('No *.test.js files found in ' + TEST_DIR);
    console.log('Harness smoke check: loader requires the shipped js/app.js.');
    require('./loader').loadDashboardCore();
    console.log('PASS: loader loaded js/app.js under Node.');
    return 0;
  }

  var failures = [];

  testFiles.forEach(function (name) {
    var fullPath = path.join(TEST_DIR, name);
    console.log('Running ' + name);
    try {
      // Clear the require cache so repeated runs of the runner and the
      // shipped app file stay isolated from previously loaded test modules.
      delete require.cache[require.resolve(fullPath)];
      require(fullPath);
      console.log('PASS ' + name);
    } catch (err) {
      failures.push({ file: name, error: err });
      console.log('FAIL ' + name);
      console.log('  ' + (err && err.stack ? err.stack : err));
    }
  });

  console.log(
    'Ran ' + testFiles.length + ' test file(s), ' +
    (testFiles.length - failures.length) + ' passed, ' +
    failures.length + ' failed.'
  );

  return failures.length === 0 ? 0 : 1;
}

process.exit(run());
