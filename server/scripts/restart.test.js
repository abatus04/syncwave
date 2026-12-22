const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { io } = require('socket.io-client');
const { createClient } = require('redis');
const { startServer } = require('./testServer');
const { waitConnected } = require('../testUtils');

test('recover an active room and its queue after a forced process restart', { timeout: 45000 }, async t => {
  const url = process.env.TEST_REDIS_URL;
  assert.ok(url, 'Set TEST_REDIS_URL to a test Redis instance');
  const redis = createClient({ url, socket: { reconnectStrategy: false } });
  await redis.connect();
  const key = 'syncwave:test:' + randomUUID();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncwave-test-'));
  const env = { REDIS_URL: url, SYNCWAVE_REDIS_KEY: key, SYNCWAVE_UPLOAD_DIR: dir };
  const clients = [];
  let server;
  t.after(async () => {
    clients.forEach(c => c.close());
    await server?.stop();
    await redis.del(key);
    redis.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  async function connect() {
    const s = io(server.base, { reconnection: false, transports: ['websocket'] });
    clients.push(s);
    await waitConnected(s);
    return (name, data = {}) => s.timeout(3000).emitWithAck(name, data);
  }
  server = await startServer(env);
  const host = await connect();
  const { state: { roomCode } } = await host('room:create', { name: 'Original' });
  for (const name of ['now.wav', 'next.wav']) {
    const { token } = await host('track:requestUploadToken');
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(path.join(__dirname, '../public/audio/test-tone.wav'))]), name);
    const response = await fetch(server.base + '/api/upload', {
      method: 'POST', headers: { 'x-upload-token': token }, body: form,
    });
    assert.equal(response.status, 200);
  }
  assert.ok((await host('track:ready', { version: 1, durationSec: 180 })).ok);
  assert.ok((await host('playback:seek', { positionSec: 12 })).ok);
  assert.ok((await host('playback:play')).ok);
  let saved;
  for (let i = 0; i < 60; i++) {
    [saved] = JSON.parse(await redis.get(key) || '[]');
    if (saved?.playback.status === 'playing') break;
    await sleep(100);
  }
  assert.equal(saved?.playback.status, 'playing');
  assert.ok(await redis.ttl(key) > 0);
  assert.ok(!JSON.stringify(saved).includes(clients[0].id));
  await server.stop();
  server = await startServer(env);
  const rejoin = await connect();
  const { state } = await rejoin('room:join', { roomCode, name: 'Returning' });
  assert.equal(state.clients.length, 1);
  assert.equal(state.hostId, clients[1].id);
  assert.equal(state.clients[0].isReady, false);
  assert.deepEqual(state.playback, saved.playback);
  assert.equal(state.playback.positionSec, 12);
  assert.equal(state.track.originalName, 'now.wav');
  assert.equal(state.queue[0].originalName, 'next.wav');
  assert.equal((await fetch(server.base + state.track.url)).status, 200);
  assert.ok((await rejoin('playback:pause')).ok);
});
