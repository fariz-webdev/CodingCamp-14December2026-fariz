/* Unit and property tests for the Focus Timer domain the DOM timer
 * controller (task 6.3) delegates to.
 *
 * Feature: todo-list-dashboard, Task 6.3 (timer controller seam).
 * **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9**
 *
 * js/app.js keeps all DOM wiring behind `typeof document !== 'undefined'`,
 * so under Node the controller is exercised at its only decision seams:
 * state.timer transitions via timerControl/timerRemainingMs and display
 * formatting via formatTimer — exactly the calls the browser-side
 * controller makes on start/stop/reset activations and on its 250 ms
 * tick loop. Browser rendering of the completion indication is covered
 * by the DOM integration tests of task 6.7.
 */
'use strict';

var assert = require('assert');
var fc = require('fast-check');
var loader = require('./loader');

var core = loader.loadDashboardCore();

var DURATION = core.TIMER_DURATION_MS; // 1500000 ms = 25:00

function remainingAt(state, nowMs) {
  return core.timerRemainingMs(state, nowMs);
}

// ---------------------------------------------------------------------
// Unit scenarios (fixed examples, Requirements 5.1-5.9)
// ---------------------------------------------------------------------

// Requirement 5.1: the timer initializes paused at exactly 25:00.
(function () {
  var initial = core.initialTimerState();
  assert.strictEqual(initial.status, 'paused');
  assert.strictEqual(initial.remainingMs, DURATION);
  assert.strictEqual(core.formatTimer(remainingAt(initial, 12345)), '25:00');
  // Paused accounting is frozen regardless of the wall clock.
  assert.strictEqual(
    remainingAt(initial, Date.now() + 600000),
    DURATION,
    'paused remaining does not elapse'
  );
})();

// Requirements 5.2, 5.9: while running, remaining equals 25 minutes
// minus the accumulated running time, clamped at zero (never negative).
(function () {
  var running = core.timerControl(core.initialTimerState(), 'start', 1000);
  assert.strictEqual(running.status, 'running');
  assert.strictEqual(remainingAt(running, 1000), DURATION);
  assert.strictEqual(remainingAt(running, 1000 + 40000), DURATION - 40000);
  var pastEnd = remainingAt(running, 1000 + DURATION + 999999);
  assert.strictEqual(pastEnd, 0, 'running remaining clamps at zero');
  assert.strictEqual(core.formatTimer(pastEnd), '00:00');
})();

// Requirements 5.3, 5.7: stop freezes the exact clamped remaining time
// at the stop instant; repeated stops and later wall-clock reads change
// nothing, and the paused display keeps showing the stopped second.
(function () {
  var running = core.timerControl(core.initialTimerState(), 'start', 0);
  var stopped = core.timerControl(running, 'stop', 73000);
  assert.strictEqual(stopped.status, 'paused');
  assert.strictEqual(stopped.remainingMs, DURATION - 73000);
  assert.strictEqual(core.formatTimer(stopped.remainingMs), '23:47');
  var stoppedAgain = core.timerControl(stopped, 'stop', 999999);
  assert.strictEqual(
    stoppedAgain.remainingMs,
    stopped.remainingMs,
    'stop is idempotent on a paused timer'
  );
  assert.strictEqual(
    remainingAt(stopped, Date.now() + 600000),
    stopped.remainingMs,
    'paused remaining is frozen'
  );
})();

// Requirement 5.4: start after a stop resumes from the preserved
// remaining time and continues the per-second countdown from it.
(function () {
  var running = core.timerControl(core.initialTimerState(), 'start', 0);
  var stopped = core.timerControl(running, 'stop', 300000);
  var resumed = core.timerControl(stopped, 'start', 5000);
  assert.strictEqual(resumed.status, 'running');
  assert.strictEqual(resumed.remainingMs, DURATION - 300000);
  assert.strictEqual(remainingAt(resumed, 5000 + 250), DURATION - 300250);
})();

// Requirements 5.5: reset returns to paused 25:00 from every status.
(function () {
  [core.initialTimerState(),
    core.timerControl(core.initialTimerState(), 'start', 0),
    core.timerControl(
      core.timerControl(core.initialTimerState(), 'start', 0),
      'stop',
      DURATION + 5
    )
  ].forEach(function (from) {
    var reset = core.timerControl(from, 'reset', 4242);
    assert.strictEqual(reset.status, 'paused');
    assert.strictEqual(reset.remainingMs, DURATION);
    assert.strictEqual(reset.lastTickAt, 0);
    assert.strictEqual(core.formatTimer(reset.remainingMs), '25:00');
  });
})();

// Requirements 5.6, 5.8: a running countdown that reached zero stops via
// the stop control into the finished status (00:00, frozen), and a start
// from finished begins a fresh 25-minute countdown.
(function () {
  var running = core.timerControl(core.initialTimerState(), 'start', 0);
  assert.strictEqual(remainingAt(running, DURATION + 100), 0);
  var finished = core.timerControl(running, 'stop', DURATION + 100);
  assert.strictEqual(finished.status, 'finished');
  assert.strictEqual(finished.remainingMs, 0);
  assert.strictEqual(
    remainingAt(finished, DURATION + 100 + 987654),
    0,
    'finished remaining stays at zero'
  );
  assert.strictEqual(core.formatTimer(finished.remainingMs), '00:00');
  var restarted = core.timerControl(finished, 'start', 7000);
  assert.strictEqual(restarted.status, 'running');
  assert.strictEqual(restarted.remainingMs, DURATION);
  assert.strictEqual(remainingAt(restarted, 7000 + 1000), DURATION - 1000);
})();

// Requirement 5.6 (display side): formatTimer never renders negative or
// oversized values and zero-pads both fields.
(function () {
  assert.strictEqual(core.formatTimer(-5000), '00:00');
  assert.strictEqual(core.formatTimer(0), '00:00');
  assert.strictEqual(core.formatTimer(59000), '00:59');
  assert.strictEqual(core.formatTimer(60000), '01:00');
  assert.strictEqual(core.formatTimer(DURATION + 40000), '25:00');
})();

// ---------------------------------------------------------------------
// Property 12: Timer state-machine integrity
// **Validates: Requirements 5.2, 5.3, 5.4, 5.6, 5.7, 5.8, 5.9**
//
// Arbitrary start/stop/reset control sequences interleaved with
// arbitrary elapsed wall-clock durations drive the machine. At every
// step: the recomputed remaining time stays within [0, 25 minutes];
// paused/finished states freeze their remaining time against later
// clocks; an extra stop at the same instant is idempotent. After the
// sequence: reset from the reached state yields paused 25:00, and a
// start from a finished state yields a running 25-minute countdown.
// ---------------------------------------------------------------------
var commandArb = fc.record({
  action: fc.constantFrom('start', 'stop', 'reset'),
  elapsed: fc.integer({ min: 0, max: 2 * DURATION })
});

fc.assert(
  fc.property(fc.array(commandArb, { maxLength: 40 }), function (commands) {
    var timer = core.initialTimerState();
    var clock = 0;
    for (var i = 0; i < commands.length; i += 1) {
      clock += commands[i].elapsed;
      timer = core.timerControl(timer, commands[i].action, clock);

      var remaining = remainingAt(timer, clock);
      assert.ok(
        remaining >= 0 && remaining <= DURATION,
        'remaining stays clamped to [0, 25 min]'
      );

      if (timer.status !== 'running') {
        assert.strictEqual(
          remainingAt(timer, clock + DURATION),
          remaining,
          'paused/finished remaining is frozen'
        );
      } else {
        assert.strictEqual(
          remainingAt(timer, clock + 1500),
          Math.max(0, remaining - 1500),
          'running remaining decreases by elapsed running time'
        );
      }

      if (commands[i].action === 'stop') {
        var stoppedTwice = core.timerControl(timer, 'stop', clock);
        assert.strictEqual(
          remainingAt(stoppedTwice, clock + DURATION),
          remaining,
          'repeated stop keeps the displayed remaining time'
        );
      }
    }

    var reset = core.timerControl(timer, 'reset', clock + 1);
    assert.strictEqual(reset.status, 'paused');
    assert.strictEqual(reset.remainingMs, DURATION);

    if (timer.status === 'finished' || remainingAt(timer, clock) === 0) {
      var restarted = core.timerControl(timer, 'start', clock + 2);
      assert.strictEqual(restarted.status, 'running');
      assert.strictEqual(
        remainingAt(restarted, clock + 2),
        DURATION,
        'start after finishing begins a fresh 25-minute countdown'
      );
    }
  })
);

console.log('Timer: controller seam transitions, clamping, freezing, finished-restart, and reset verified.');

