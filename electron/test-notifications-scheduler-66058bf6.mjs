import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/downloads/');
const { NotificationScheduler, MAX_TIMER_MS, GRACE_MS } = require('/downloads/electron-notifications.js');

let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : (fail++, console.log('FAIL: ' + name)); };

function makeHarness({ nowStart = 1_000_000 } = {}) {
  let now = nowStart;
  makeHarness._n = (makeHarness._n || 0) + 1;
  const fired = []; const clicks = []; const opens = []; const armed = [];
  let currentTimerCb = null;
  class FakeNotification {
    constructor(opts) { this.opts = opts; fired.push(opts); }
    on(ev, cb) { if (ev === 'click') this._click = cb; }
    show() { this.shown = true; clicks.push(this); }
  }
  const fakeSetTimeout = (cb, ms) => { armed.push(ms); currentTimerCb = cb; return { unref() {} }; };
  const fakeClearTimeout = () => {};
  const handlers = {};
  const storageFile = '/tmp/test-notif-schedule-' + process.pid + '-' + makeHarness._n + '.json';
  try { fs.unlinkSync(storageFile); } catch {}
  const sched = new NotificationScheduler({
    NotificationImpl: FakeNotification,
    powerMonitor: { on: (ev, cb) => { handlers[ev] = cb; } },
    onOpen: (p) => opens.push(p),
    focusWindow: () => {},
    storageFile,
    now: () => now,
    setTimeoutFn: fakeSetTimeout,
    clearTimeoutFn: fakeClearTimeout,
  });
  return {
    sched, fired, clicks, opens, armed, handlers,
    advance: (ms) => { now += ms; if (currentTimerCb) { const cb = currentTimerCb; currentTimerCb = null; cb(); } },
    setNow: (t) => { now = t; },
    storageFile,
  };
}

const item = (over = {}) => ({ id: 'a', type: 'daily_word', fireAt: 2_000_000, title: 't', body: 'b', ...over });

// 1. validation: bad items rejected individually, unknown fields dropped
{
  const h = makeHarness();
  const res = h.sched.syncSchedule([
    item({ id: 'ok1' }),
    item({ id: 'bad-type', type: 'evil' }),
    item({ id: 'no-fire', fireAt: 'soon' }),
    item({ id: 'x'.repeat(200) }),
    item({ id: 'big-title', title: 'y'.repeat(500) }),
    item({ id: 'extra', evilField: 'rm -rf', entryId: 'w1' }),
  ]);
  check('validation: 2 accepted', res.accepted === 2);
  check('validation: 4 rejected', res.rejected === 4);
  const extra = h.sched.items.find(i => i.id === 'extra');
  check('validation: unknown fields dropped', extra && !('evilField' in extra));
}

// 2. future item fires at its time with title/body; click routes validated payload
{
  const h = makeHarness();
  h.sched.syncSchedule([item({ id: 'dw', entryId: 'w42' })]);
  check('arming: timer armed for delay to item', h.armed[h.armed.length - 1] === 1_000_000);
  h.advance(1_000_000);
  check('fire: notification shown', h.fired.length === 1 && h.fired[0].title === 't');
  h.clicks[0]._click();
  check('click: payload routed', h.opens.length === 1 && h.opens[0].id === 'dw' && h.opens[0].entryId === 'w42' && h.opens[0].type === 'daily_word');
  check('click: no extra keys', Object.keys(h.opens[0]).sort().join(',') === 'entryId,id,type');
}

// 3. overflow cap: 5-year item arms capped at MAX_TIMER_MS, never raw
{
  const h = makeHarness();
  const fiveYears = 1_000_000 + 5 * 365 * 24 * 3600 * 1000;
  h.sched.syncSchedule([item({ id: 'g2031', type: 'gregorian_new_year', fireAt: fiveYears })]);
  check('overflow: capped at MAX_TIMER_MS', h.armed[h.armed.length - 1] === MAX_TIMER_MS);
  h.advance(MAX_TIMER_MS); // capped wake: re-scan, still future -> re-arm capped
  check('overflow: item still pending after capped wake', h.sched.items.length === 1 && h.fired.length === 0);
  check('overflow: re-armed capped again', h.armed[h.armed.length - 1] === MAX_TIMER_MS);
}

// 4. missed items: within grace fires late; beyond grace skipped silently
{
  const h = makeHarness({ nowStart: 10_000_000 });
  h.sched.syncSchedule([
    item({ id: 'late-ok', fireAt: 10_000_000 - GRACE_MS + 1000 }),   // missed by <3h
    item({ id: 'stale', fireAt: 10_000_000 - GRACE_MS - 60_000 }),   // missed by >3h
  ]);
  // syncSchedule triggers scanAndArm immediately
  check('missed: within-grace fired', h.fired.length === 1);
  check('missed: stale skipped', h.sched.items.length === 0);
}

// 5. persistence: schedule survives reload; corrupt file recovers clean
{
  const h = makeHarness();
  h.sched.syncSchedule([item({ id: 'persist-me' })]);
  const h2 = makeHarness();
  fs.copyFileSync(h.storageFile, h2.storageFile);
  const h3 = new NotificationScheduler({
    NotificationImpl: h2.sched.constructor ? class { on() {} show() {} } : null,
    storageFile: h2.storageFile, now: () => 1_500_000,
    setTimeoutFn: () => ({}), clearTimeoutFn: () => {},
  });
  check('persistence: reload restores item', h3.items.length === 1 && h3.items[0].id === 'persist-me');
  fs.writeFileSync(h2.storageFile, '{corrupt!!');
  const h4 = new NotificationScheduler({
    NotificationImpl: class { on() {} show() {} },
    storageFile: h2.storageFile, now: () => 0,
    setTimeoutFn: () => ({}), clearTimeoutFn: () => {},
  });
  check('persistence: corrupt file -> empty, no crash', h4.items.length === 0);
  h.sched.dispose(); h3.dispose(); h4.dispose();
}

// 6. resume triggers re-scan and fires what was missed during sleep
{
  const h = makeHarness();
  h.sched.syncSchedule([item({ id: 'during-sleep', fireAt: 2_000_000 })]);
  h.setNow(2_000_000 + 1000); // machine slept past fireAt
  h.handlers.resume();
  check('resume: missed item fired on resume', h.fired.length === 1);
}

// 7. >MAX_ITEMS sync is bounded
{
  const h = makeHarness();
  const many = Array.from({ length: 600 }, (_, i) => item({ id: 'm' + i, fireAt: 2_000_000 + i }));
  const res = h.sched.syncSchedule(many);
  check('bounds: capped at 500', res.accepted === 500);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
