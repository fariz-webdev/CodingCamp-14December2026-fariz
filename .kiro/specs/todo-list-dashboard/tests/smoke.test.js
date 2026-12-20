/* Smoke test proving the harness loader requires the shipped js/app.js.
 *
 * Feature: todo-list-dashboard, Task 2.1 harness scaffolding.
 * Validates: Requirements 1.1, 1.3
 *
 * Loads the workspace's single shipped JavaScript file under Node (where its
 * DOM wiring stays dormant) and asserts the exported surface exists. Later
 * tasks assert on the individual DashboardCore functions.
 */
'use strict';

var assert = require('assert');
var loader = require('./loader');

var core = loader.loadDashboardCore();

assert.ok(core, 'loader must hand back the exported DashboardCore surface');
assert.strictEqual(typeof core, 'object', 'exported surface must be an object');

console.log(
  'Smoke: loaded ' + loader.APP_JS_PATH + ' under Node; exported keys: ' +
  Object.keys(core).sort().join(', ')
);
