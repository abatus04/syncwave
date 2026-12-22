const { createClient } = require('redis');
const rooms = require('./roomManager');

const KEY = 'syncwave:v1:rooms';
const TTL_SECONDS = 300;
const INTERVAL_MS = 1000;

// One atomic value per single-writer server. Read before accepting sockets.
// A failed initial read must never overwrite recoverable rooms with an empty set.
async function startCheckpoints(url, fileExists, key = KEY) {
  if (!url) return;
  const redis = createClient({ url, disableOfflineQueue: true,
    socket: { connectTimeout: 3000, reconnectStrategy: retries => Math.min(3000, 250 * (retries + 1)) } });
  redis.on('error', err => console.warn('Redis unavailable:', err.code ?? err.name));
  await redis.connect();
  const raw = await redis.get(key);
  if (raw !== null) {
    const snapshots = JSON.parse(raw);
    if (!Array.isArray(snapshots)) throw new Error('Invalid SyncWave checkpoint');
    const restored = snapshots.filter(data => rooms.restoreRoom(data, fileExists)).length;
    console.log('Recovered %d of %d rooms', restored, snapshots.length);
  }

  let busy = false;
  setInterval(async () => {
    if (busy || !redis.isReady) return;
    busy = true;
    try {
      await redis.set(key, JSON.stringify(rooms.snapshotRooms()), { EX: TTL_SECONDS });
    } catch (err) {
      console.warn('Room checkpoint failed:', err.code ?? err.name);
    } finally {
      busy = false;
    }
  }, INTERVAL_MS).unref();
}

module.exports = { startCheckpoints, KEY, TTL_SECONDS };
