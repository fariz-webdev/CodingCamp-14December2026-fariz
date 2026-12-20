/* Loader for the development-only property-test harness.
 *
 * Feature: todo-list-dashboard, Task 2.1 harness scaffolding.
 * Validates: Requirements 1.1, 1.3
 *
 * Requires the workspace's single shipped JavaScript file (`js/app.js`)
 * directly under Node. `js/app.js` guards its DOM wiring behind
 * `typeof document !== 'undefined'` and exposes `module.exports` when loaded
 * under Node, so this loader exercises the exact shipped file — no duplicated
 * logic and no network dependency for the app.
 *
 * The loader tolerates a missing or partial `DashboardCore` surface: it must
 * load the shipped file without throwing and hand back whatever the file
 * exports. Later tasks (2.2+) assert on the individual core functions.
 */
'use strict';

var path = require('path');

// tests/ -> todo-list-dashboard -> specs -> .kiro -> workspace root
var WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
var APP_JS_PATH = path.join(WORKSPACE_ROOT, 'js', 'app.js');

function loadDashboardCore() {
  var exported = require(APP_JS_PATH);
  if (!exported || typeof exported !== 'object') {
    throw new Error('js/app.js did not export a DashboardCore object under Node');
  }
  return exported;
}

module.exports = {
  WORKSPACE_ROOT: WORKSPACE_ROOT,
  APP_JS_PATH: APP_JS_PATH,
  loadDashboardCore: loadDashboardCore
};
