// Tests for the ORB bot wake-up timer (worker/src/wake.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { wakeJob, wakeBot } from '../worker/src/wake.js';

test('winter (EST): 13:05 UTC is the morning wake-up, 12:05 is ignored', () => {
  assert.equal(wakeJob(new Date('2026-11-30T13:05:00Z')), 'morning');
  assert.equal(wakeJob(new Date('2026-11-30T12:05:00Z')), null);
  assert.equal(wakeJob(new Date('2026-11-30T19:35:00Z')), 'close');
  assert.equal(wakeJob(new Date('2026-11-30T18:35:00Z')), null);
});

test('summer (EDT): 12:05 UTC is the morning wake-up, 13:05 is ignored', () => {
  assert.equal(wakeJob(new Date('2026-07-14T12:05:00Z')), 'morning');
  assert.equal(wakeJob(new Date('2026-07-14T13:05:00Z')), null);
  assert.equal(wakeJob(new Date('2026-07-14T18:35:00Z')), 'close');
});

test('weekends never wake the bot', () => {
  assert.equal(wakeJob(new Date('2026-11-28T13:05:00Z')), null); // Saturday
  assert.equal(wakeJob(new Date('2026-11-29T19:35:00Z')), null); // Sunday
});

test('sends job=auto to the orb-bot workflow', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return new Response(null, { status: 204 }); };
  const out = await wakeBot({ ORB_DISPATCH_TOKEN: 't', BOT_REPO: 'o/r' }, new Date('2026-11-30T13:05:00Z'));
  assert.deepEqual(out, { sent: 'morning' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/o/r/actions/workflows/orb.yml/dispatches');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main', inputs: { job: 'auto' } });
  assert.equal(calls[0].init.headers.Authorization, 'Bearer t');
});

test('no token: does nothing instead of crashing', async () => {
  globalThis.fetch = async () => { throw new Error('should not call GitHub'); };
  assert.deepEqual(await wakeBot({}, new Date('2026-11-30T13:05:00Z')), { skipped: 'no token' });
});

test('GitHub error is reported as a failure', async () => {
  globalThis.fetch = async () => new Response('Bad credentials', { status: 401 });
  await assert.rejects(wakeBot({ ORB_DISPATCH_TOKEN: 't' }, new Date('2026-11-30T13:05:00Z')), /401/);
});

test('the Worker exposes a scheduled() handler that runs the wake-up', async () => {
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); return new Response(null, { status: 204 }); };
  const pending = [];
  await worker.scheduled({ scheduledTime: Date.parse('2026-11-30T19:35:00Z') }, { ORB_DISPATCH_TOKEN: 't' }, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  assert.equal(calls.length, 1);
});
