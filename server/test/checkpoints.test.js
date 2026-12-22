const test = require('node:test');
const assert = require('node:assert/strict');
const rooms = require('../roomManager');

const data = {
  code: 'ABCDE', trackIdCounter: 1, cleanupAt: null,
  track: { trackId: 1, version: 1, storedFilename: '123-abc.wav', url: '/uploads/123-abc.wav', durationSec: 30 },
  queue: [], playback: { status: 'playing', anchorServerTime: Date.now(), positionSec: 4, version: 3, trackVersion: 1 },
};

test('rejects expired, malformed and missing-file checkpoints before insertion', () => {
  for (const invalid of [null, {}, { ...data, queue: [null] }, { ...data, cleanupAt: Date.now() - 1 },
    { ...data, track: { ...data.track, storedFilename: '../server.js' } },
    { ...data, playback: { ...data.playback, trackVersion: 2 } }]) {
    assert.equal(rooms.restoreRoom(invalid, () => true), false);
  }
  assert.equal(rooms.restoreRoom(data, () => false), false);
  assert.equal(rooms.getRoom(data.code), null);
});

test('restore rebuilds the end timer and grants control to the first returning socket', () => {
  assert.equal(rooms.restoreRoom(data, () => true), true);
  const room = rooms.getRoom(data.code);
  assert.equal(rooms.hasActiveEndTimer(room), true);
  assert.equal(rooms.isPendingCleanup(room), true);
  assert.equal(rooms.restoreRoom(data, () => true), false);
  rooms.joinRoom(data.code, 'new-host', 'phone');
  assert.equal(room.hostId, 'new-host');
  assert.equal(rooms.isPendingCleanup(room), false);
  assert.deepEqual(rooms.snapshotRooms(), [data]);
  assert.equal(rooms.addToQueue(data.code, {}).queuedTrack.trackId, 2);
});
