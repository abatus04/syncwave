# SyncWave

**Play the same track across browsers, even when devices join at different times.**

Start a room on a laptop, share a five-character code and press play. Each browser downloads the track and schedules playback against a shared clock. A listener who joins halfway through a track hears the current position.

**React · Web Audio API · Node.js · Express · Socket.IO · Redis**

[Quick start](#quick-start) · [Playback protocol](#playback-protocol) · [Benchmarks](#benchmarks) · [Run the tests](#run-the-tests) · [CI results](https://github.com/abatus04/syncwave/actions/workflows/test.yml)

<p align="center">
  <img src="docs/room.png" width="71%" alt="Host controls showing a playing track, queue, two connected devices and sync diagnostics">
  <img src="docs/listener.png" width="27%" alt="Listener view of the same room at a phone-sized viewport">
</p>

*Two local browser sessions in the same room. The host controls playback and the listener sees the queue and device status.*

## Quick start

Use Node.js 24 and npm. From the repository root, install both sets of dependencies and start the server.

```sh
npm ci --prefix server
npm ci --prefix client
npm start --prefix server
```

In a second terminal, run `npm run dev --prefix client` and open [localhost:5173](http://localhost:5173).

1. Select **Create Room**. Open the invite link in another tab and select **Join Room**.
2. Select **Enable Audio** in both tabs so the browser can start its audio context.
3. Upload the included [test tone](server/public/audio/test-tone.wav) from the host. When both devices show **READY**, press **Play**.
4. Upload a second track to queue it. Try seeking, refreshing a tab or leaving as host to see how the room recovers.

For a phone on the same trusted Wi-Fi network, run `npm run dev --prefix client -- --host` and open the network URL Vite prints. An invite containing `localhost` points back to the device that opens it. Use the network address and enter the room code instead.

<details>
<summary>See the invitation screen and room controls</summary>

<p align="center"><img src="docs/join.png" width="270" alt="An invite link fills in the five-character room code on the join screen"></p>

| Role | Available controls |
| --- | --- |
| Host | Upload, play, pause, seek, manage the queue, appoint co-hosts and transfer control |
| Co-host | Upload, control playback and manage the queue |
| Listener | Join, enable audio, adjust local volume and calibrate the device offset |

The server checks permissions for each command. If the host disconnects, the longest-connected co-host takes over. If there are no co-hosts, the longest-connected listener takes over.

</details>

## Architecture

Audio files travel over HTTP. Socket.IO carries playback commands, clock samples and room state. Each browser decodes the current track locally and preloads the next one.

```mermaid
flowchart TD
    B["React and Web Audio in each browser"]
    B <-->|Socket.IO events| S[Room manager]
    B <-->|HTTP audio transfers| API[Express]
    API <-->|Read and write| F[(Audio files)]
    S <-->|Save and restore| R[(Optional Redis)]
    S -->|Reports| D[100 ms diagnostic window]
    D -->|Batched update| S
```

The host or a co-host requests a single-use upload token over Socket.IO. The [upload route](server/uploadRoute.js) checks the role again when the token arrives. Tokens expire after 30 seconds. Uploads accept MP3 and WAV files up to 25 MB by default.

## Playback protocol

Two devices can receive the same message at different times. To start together, the host and listeners need to agree on **when** to play as well as **where** to start in the track.

```mermaid
sequenceDiagram
    participant H as Host
    participant S as Server
    participant L as Listener
    L->>S: Join with room code
    S-->>L: Current track, queue and playback version
    loop Up to nine clock samples
        L->>S: Send timestamp
        S-->>L: Return server time
    end
    L->>S: Track decoded and ready
    H->>S: Play
    S->>S: Set start time about one second ahead
    S-->>H: Start time, position and new version
    S-->>L: Same start time, position and version
    H->>H: Schedule on local audio clock
    L->>L: Schedule on local audio clock
```

- **Clock estimation.** The [clock sampler](client/src/clockSync.js) estimates the offset as `server time + round-trip time / 2 − receive time`. With nine successful probes it takes the median offset of the five fastest replies.
- **Scheduling.** The [room manager](server/roomManager.js) assigns a future timestamp and increments the playback version. Each browser converts the timestamp to local Web Audio time. Older commands and superseded end-of-track timers cannot overwrite a newer command.
- **Late joins.** A browser waits for room membership, current state, decoded audio and a synced clock. The [recovery logic](client/src/recoveryState.js) adds elapsed time to the starting position and clamps it to the track duration. If a device misses a transition, other listeners keep playing.

### Correcting drift without restarting the track

Every two seconds the browser compares its audio position with the shared timeline, allowing for the device's calibration offset. Two consecutive readings at least 80 ms off trigger a correction. A five-second cooldown prevents repeated adjustments.

| Measured drift | Action | Reason |
| --- | --- | --- |
| 40 ms ahead | Continue at 1.00× | Within the tolerance |
| 100 ms ahead | Play at 0.98× for 5 seconds | Play 4.9 seconds of audio in 5 seconds |
| 100 ms behind | Play at 1.02× for 5 seconds | Play 5.1 seconds of audio in 5 seconds |
| More than 200 ms in either direction | Schedule a seek | Correct the gap without a larger pitch change |

The [playback engine](client/src/playbackEngine.js) schedules the return to normal speed on the audio clock. If there is too little track time left to complete the adjustment, it uses a seek. The [timing tests](client/test/rateCorrection.test.mjs) check both drift directions and the return to normal speed.

### Recovering after a restart

With Redis enabled, the server [checkpoints](server/checkpoints.js) room codes, track metadata, queues and playback anchors once per second. It restores the rooms and rebuilds timers before accepting connections. A returning browser confirms its decoded tracks again. The first returning socket becomes host.

<details>
<summary>Enable Redis and reproduce a restart</summary>

Start a local Redis instance. For example, with Docker installed, run the following in a separate terminal.

```sh
docker run --rm -p 127.0.0.1:6379:6379 redis:7-alpine
```

Set `REDIS_URL` to `redis://127.0.0.1:6379` in the server environment before starting Node. In PowerShell, use `$env:REDIS_URL='redis://127.0.0.1:6379'`.

1. Upload two tracks, start playback and wait for at least one checkpoint.
2. Restart only Node with the same Redis key and uploads directory.
3. Keep the tabs open to reconnect or rejoin with the same code within 30 seconds of restoration.

Without Redis, rooms live in memory. With Redis, each key needs one writer. A snapshot expires after five minutes without a refresh, and a crash can lose updates since the last successful write. Audio stays on disk. Rooms with missing files are skipped during recovery.

</details>

## Benchmarks

**100 simultaneous drift reports produced 100 delivered room updates, down from 10,000.** This 99% reduction applies to one local burst across 100 Socket.IO clients.

| Local run | Reports | Broadcasts | Updates delivered | Stress checks |
| --- | ---: | ---: | ---: | ---: |
| [Per-report broadcasts](docs/evidence/before.txt) | 100 | 100 | 10,000 | 48/48 |
| [Batched broadcasts](docs/evidence/after.txt) | 100 | 1 | 100 | 49/49 |

The [batcher](server/diagnosticsBatch.js) opens a 100 ms window on the first report in each room. It stores subsequent readings immediately and sends the latest state when the window closes. Playback and role changes go out immediately. The extra stress check confirms that every client received every device's latest reading.

Reports spread across several windows produce more broadcasts. Each update still contains the roster. The benchmark counts delivered events and excludes audio downloads, acknowledgements and transport overhead.

<details>
<summary>See a browser session report and measurement limits</summary>

<p align="center"><img src="docs/session.png" width="406" alt="Session benchmark with five browser drift samples, correction count and join recovery time"></p>

Open **Session benchmark** in the room to copy a JSON report. This example comes from a local Chrome session with muted output. Its five samples illustrate the report format. Web Audio timing cannot establish when sound leaves a physical speaker. Use the [physical-device procedure](docs/benchmarks.md) for that experiment.

</details>

## Run the tests

```sh
npm run verify --prefix server
npm run build --prefix client
npm run stress --prefix server -- 100 10
```

The [verification runner](server/scripts/verify.js) starts a loopback server with temporary uploads. The [recorded suite](docs/evidence/tests.txt) includes 113 server tests and 82 client tests. The stress run covers 100 initial clients, 10 late joiners, 40 simultaneous disconnects, 20 rapid seeks and two host changes.

For the separate [forced restart test](server/scripts/restart.test.js), set `TEST_REDIS_URL` to a test Redis instance and run `npm run test:restart --prefix server`. The test uses a unique key, terminates Node and verifies that a new process can restore the room and serve its audio. [Restart log](docs/evidence/restart.txt) · [Full results](docs/results.md) · [CI workflow](.github/workflows/test.yml)

<details>
<summary>Project structure and configuration</summary>

| Path | Responsibility |
| --- | --- |
| [client/src/components](client/src/components) | React screens, playback controls, queue and diagnostics |
| [client/src/driftMonitor.js](client/src/driftMonitor.js) | Drift thresholds, consecutive samples and cooldown |
| [client/src/playbackEngine.js](client/src/playbackEngine.js) | Web Audio scheduling and rate changes |
| [server/index.js](server/index.js) | HTTP server, Socket.IO handlers and startup recovery |
| [server/roomManager.js](server/roomManager.js) | Rooms, roles, playback state, queue and timers |
| [server/scripts](server/scripts) | Stress, integration and restart test runners |

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Backend port |
| `VITE_SERVER_URL` | `http://localhost:3001` | Vite proxy target |
| `UPLOAD_MAX_FILE_SIZE_MB` | `25` | Per-file limit |
| `SYNCWAVE_UPLOAD_DIR` | `server/uploads` | Local audio storage |
| `REDIS_URL` | Unset | Enable room recovery |
| `SYNCWAVE_REDIS_KEY` | `syncwave:v1:rooms` | Snapshot key for one server |
| `TEST_REDIS_URL` | Unset | Redis instance for the restart test |

</details>

## Deployment limits

Use a trusted network. Anyone with the invite code can join. Redis supports restart recovery for a single Node process. Running several writers against the same snapshot requires additional coordination. Mobile browsers may suspend background audio, and temporary rate changes can affect pitch.

## Project history

This repository extends the [original SyncWave project](https://github.com/Pranav13072005/syncwave/tree/2a061dbc1dc0daefeeec58aebfc68d1f937d3e6b), which introduced the room protocol, clock synchronization, Web Audio scheduler, queue and stress harness. [The extensions](https://github.com/abatus04/syncwave/compare/2a061dbc1dc0daefeeec58aebfc68d1f937d3e6b...ae512b50e9422dd999daca1c6b3087200a255080) cover Redis recovery, adaptive playback rates, batched diagnostics, the responsive interface and additional tests.
