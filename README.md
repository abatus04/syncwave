# SyncWave

Play a shared queue across browsers. Each device decodes a local copy of the audio and schedules it against the same server clock. A room code connects listeners without an account.

SyncWave builds on [Pranav13072005/syncwave](https://github.com/Pranav13072005/syncwave/tree/2a061dbc1dc0daefeeec58aebfc68d1f937d3e6b). The original project provides the room protocol, clock estimation, Web Audio scheduler, host controls, queue and stress harness. This project adds restart recovery, adaptive drift correction, batched diagnostics and a responsive room view.

![Two local Chrome sessions playing a shared track with live timing diagnostics](docs/room.png)

## What changed

| Problem | Implementation | Evidence |
| --- | --- | --- |
| Every drift report triggered a full broadcast | [Coalesce clock and drift reports](server/diagnosticsBatch.js) in fixed 100 ms windows per room. Play, seek, pause and role changes still go out immediately. | [100-client comparison](docs/results.md) recorded 10,000 → 100 delivered updates for one burst. |
| A server restart discarded the queue | [Checkpoint room metadata](server/checkpoints.js) to Redis every second. Restore the timeline and rebuild timers before listening. | [Forced restart test](server/scripts/restart.test.js) restores playback, queued audio and control. |
| Moderate drift restarted the source | [Temporarily adjust playback rate](client/src/playbackEngine.js) for five seconds, then return to normal on the audio clock. | [Timing and automation tests](client/test/rateCorrection.test.mjs) cover both drift directions, stale tracks and fallback. |

## Run locally

Use Node.js 24 and npm. Run the following from the repository root.

```sh
npm ci --prefix server
npm ci --prefix client
npm start --prefix server
```

In a second terminal, run `npm run dev --prefix client` and open [localhost:5173](http://localhost:5173). Create a room, open its invite link in another tab and join. Select **Enable Audio** in each tab. Upload `server/public/audio/test-tone.wav` from the host, wait for both devices to show **READY** and press **Play**. Upload a second file to queue it.

For a trusted LAN, run `npm run dev --prefix client -- --host` and use the network URL printed by Vite. Phones may suspend audio when backgrounded. Each device has its own volume and latency offset. The host and co-hosts can control playback. Only the primary host can delegate control.

### Optional Redis recovery

Use a local Redis instance, for example `docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine`. Set `REDIS_URL=redis://127.0.0.1:6379` in the server environment before starting Node. In PowerShell use `$env:REDIS_URL='redis://127.0.0.1:6379'`. Without this variable, rooms stay in memory.

1. Create a room, upload two tracks, play and wait for at least one checkpoint.
2. Restart only the Node server with the same Redis key and uploads directory.
3. Leave the tabs open to reconnect, or join with the same code within 30 seconds of restoration. The first returning socket becomes host.

Each server needs a unique `SYNCWAVE_REDIS_KEY` (default `syncwave:v1:rooms`). The snapshot expires after five minutes without refresh. A crash can lose changes since the last successful checkpoint. A Redis outage can extend this interval. When configured, the server waits for Redis at startup. An outage during playback leaves the live rooms in memory while the Redis client reconnects.

## How playback works

```mermaid
flowchart LR
  A[Host] -->|Upload with one-use token| E[Express]
  E --> F[(Local audio files)]
  F -->|HTTP download| B[Browser audio buffers]
  A <-->|Socket.IO commands| S[Room manager]
  S -->|Timeline and queue| B
  B -->|Clock and drift reports| D[100 ms batch per room]
  D -->|Latest room state| B
  S <-->|Optional checkpoints| R[(Redis)]
```

Clients sample nine round trips, keep the faster half and use the median clock offset. The server schedules commands about one second ahead. While playing, each client derives the expected position from the anchor and elapsed time. Playback versions reject stale commands. A returning client reuses decoded audio when possible, re-confirms readiness and schedules from the latest timeline once its clock is synced.

Every two seconds the client compares the expected position with its Web Audio position, allowing for the configured speaker offset. Two consecutive samples at least 80 ms off trigger correction. For a 100 ms lead the source runs at 0.98× for five seconds. For a 100 ms lag it runs at 1.02×. Errors above 200 ms or tracks too close to completion use a scheduled seek. Changing rate can shift pitch. The five-second cooldown limits repeated interventions.

## Verify

Run after installing both dependency sets. The test runner starts a separate loopback server with temporary uploads.

```sh
npm run verify --prefix server
npm run build --prefix client
npm run stress --prefix server -- 100 10
```

For the forced restart test, set `TEST_REDIS_URL` to a test Redis instance and run `npm run test:restart --prefix server`. It uses an isolated random key. [GitHub Actions](.github/workflows/test.yml) defines the same checks.

See [local results and raw logs](docs/results.md) and the [physical-device measurement procedure](docs/benchmarks.md).

## Limits

- Single Node writer per snapshot key. Restart recovery does not coordinate concurrent servers.
- Audio files stay on disk under `server/uploads` or `SYNCWAVE_UPLOAD_DIR`. A room with missing media is skipped. Old files may need cleanup after a prolonged outage.
- Socket IDs, readiness, roles and upload tokens are transient. Anyone with the room code can join. Use this demo on trusted networks.
- Diagnostics send the full state once per active window. Large rooms still have large payloads. The benchmark counts messages, and timing estimates describe the browser audio clock. Physical speaker alignment requires a separate measurement.
- Defaults are port 3001, a 25 MB upload limit and MP3/WAV files. Override with `PORT`, `UPLOAD_MAX_FILE_SIZE_MB` and the client proxy's `VITE_SERVER_URL` as needed.
