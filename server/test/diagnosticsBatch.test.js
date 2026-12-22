const test = require('node:test');
const assert = require('node:assert/strict');
const rooms = require('../roomManager');
const { scheduleDiagnostics, WINDOW_MS } = require('../diagnosticsBatch');

test('fixed windows deliver the latest values independently for each room', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const updates = [];
  const io = { to: code => ({ emit: (event, data) => updates.push({ code, event, data }) }) };
  const a = rooms.createRoom('host-a', 'A');
  const b = rooms.createRoom('host-b', 'B');
  scheduleDiagnostics(io, a);
  scheduleDiagnostics(io, b);
  t.mock.timers.tick(WINDOW_MS - 1);
  rooms.updatePlaybackDiagnostics('host-a', { driftMs: 7, correctionCount: 2 });
  for (let i = 0; i < 100; i++) scheduleDiagnostics(io, a);
  assert.equal(updates.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(updates.map(u => u.code), [a.code, b.code]);
  assert.equal(updates[0].data.clients[0].driftMs, 7);
  scheduleDiagnostics(io, a);
  scheduleDiagnostics(io, b);
  rooms.leaveRoom('host-b');
  t.mock.timers.tick(WINDOW_MS);
  assert.deepEqual(updates.map(u => u.code), [a.code, b.code, a.code]);
});
