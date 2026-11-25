import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/downloads/');
const { NotificationScheduler, MAX_TIMER_MS, GRACE_MS } = require('/downloads/electron-notifications.js');

let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : (fail++, console.log('FAIL: ' + name)); };
let seq = 0;

function makeHarness({ nowStart = 1_000_000, supported = true, storageFile } = {}) {
  let now = nowStart;
  seq++;
  const file = storageFile || '/tmp/tn2-' + process.pid + '-' + seq + '.json';
  const fired = []; const opens = []; const armed = []; const handlers = {};
  let currentTimerCb = null;
  class FakeNotification {
    constructor(opts) { this.opts = opts; fired.push(opts); }
    on(ev, cb) { if (ev === 'click') this._click = cb; }
    show() {}
  }
  const sched = new NotificationScheduler({
    NotificationImpl: FakeNotification,
    isSupported: () => supported,
    powerMonitor: { on: (ev, cb) => { handlers[ev] = cb; } },
    onOpen: (p) => opens.push(p),
    focusWindow: () => {},
    storageFile: file,
    now: () => now,
    setTimeoutFn: (cb, ms) => { armed.push(ms); currentTimerCb = cb; return { unref() {} }; },
    clearTimeoutFn: () => {},
  });
  return { sched, fired, opens, armed, handlers, file, advance: (ms) => { now += ms; if (currentTimerCb) { const cb = currentTimerCb; currentTimerCb = null; cb(); } }, setNow: (t) => { now = t; } };
}
const item = (over = {}) => ({ id: 'a', type: 'daily_word', fireAt: 2_000_000, title: 't', body: 'b', ...over });

// A. showOnce: first shows, same id never again — including after full restart
{
  const h = makeHarness();
  const r1 = h.sched.showOnce({ id: 'msg_1', title: 'Admin', body: 'hello' });
  const r2 = h.sched.showOnce({ id: 'msg_1', title: 'Admin', body: 'hello' });
  check('showOnce: first shown', r1.shown === true && h.fired.length === 1);
  check('showOnce: duplicate suppressed', r2.shown === false && h.fired.length === 1);
  const h2 = makeHarness({ storageFile: h.file }); // restart, same persisted file
  const r3 = h2.sched.showOnce({ id: 'msg_1', title: 'Admin', body: 'hello' });
  check('showOnce: dedupe survives restart', r3.shown === false && h2.fired.length === 0);
  const r4 = h2.sched.showOnce({ id: 'msg_2', title: 'Admin', body: 'next' });
  check('showOnce: new id still shows after restart', r4.shown === true);
  h.sched.dispose(); h2.sched.dispose();
}

// B. unsupported OS notifications: no crash, no fake delivery, schedule still tracked
{
  const h = makeHarness({ supported: false });
  h.sched.syncSchedule([item({ id: 'dw' })]);
  h.advance(1_000_000);
  check('unsupported: no notification constructed', h.fired.length === 0);
  check('unsupported: item consumed without error', h.sched.items.length === 0);
}

// C. fired scheduled item does NOT refire after reload (restart dedupe)
{
  const h = makeHarness();
  h.sched.syncSchedule([item({ id: 'once' })]);
  h.advance(1_000_000); // fires
  check('restart-dedupe: fired once', h.fired.length === 1);
  const h2 = makeHarness({ storageFile: h.file });
  h2.advance(1_000_000);
  check('restart-dedupe: not refired after reload', h2.fired.length === 0);
  h.sched.dispose(); h2.sched.dispose();
}

// D. timezone/DST: schedule items fire at absolute epochs; a rebuilt schedule
//    after a zone change replaces the old one cleanly (no double fire)
{
  const h = makeHarness();
  // Pre-"DST" schedule: daily word at absolute T
  h.sched.syncSchedule([item({ id: 'pre-dst', fireAt: 5_000_000 })]);
  // Zone change: renderer rebuilds schedule with corrected absolute time T+1h
  h.sched.syncSchedule([item({ id: 'post-dst', fireAt: 5_000_000 + 3_600_000 })]);
  check('dst: rebuilt schedule replaced old', h.sched.items.length === 1 && h.sched.items[0].id === 'post-dst');
  h.advance(4_000_000); // now = 5,000,000: old time passes, nothing fires
  check('dst: nothing fires at stale time', h.fired.length === 0);
  h.advance(3_600_000); // now = 8,600,000: corrected time
  check('dst: fires at corrected absolute time', h.fired.length === 1);
}

// E. showOnce validation
{
  const h = makeHarness();
  check('showOnce: invalid rejected', h.sched.showOnce({ id: '', title: 'a', body: 'b' }).shown === false);
  check('showOnce: oversized body rejected', h.sched.showOnce({ id: 'x', title: 'a', body: 'b'.repeat(4001) }).shown === false);
  check('showOnce: no notification on invalid', h.fired.length === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
