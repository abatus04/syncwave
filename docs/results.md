# Local verification

Tested on Windows with Node.js 24.22.3. The optional restart check used Redis 7.0.15 running under Ubuntu 24.04 in WSL. These results describe local runs.

## Diagnostic burst

With 100 Socket.IO clients in one room, each client sent one drift report concurrently. The harness counted the number of `room:update` events received across all clients between the start of the burst and the room becoming quiet. Both versions ran on the same machine, using WebSocket transport and the same test tone.

| Revision | Reports | Delivered room updates | Stress checks |
| --- | ---: | ---: | ---: |
| [Upstream 2a061db](evidence/before.txt) | 100 | 10,000 | 48/48 |
| [Updated cec489c](evidence/after.txt) | 100 | 100 | 49/49 |

Reduction in delivered events = (10,000 − 100) / 10,000 = **99% for this burst**. The updated test adds one assertion that every client sees every reported drift value. The same test also covers 10 late joiners, 20 rapid seeks, reconnects, host failover and membership churn.

Each original report produced one broadcast to 100 sockets. All reports in the updated run fit within one 100 ms window. Reports spanning several windows produce more broadcasts. Each delivery still carries the entire roster. The count excludes acknowledgements, uploads and transport overhead. It does not establish a 99% bandwidth reduction or improved acoustic alignment.

### Reproduce

In separate checkouts of the [upstream revision](https://github.com/Pranav13072005/syncwave/commit/2a061dbc1dc0daefeeec58aebfc68d1f937d3e6b) and this repository, run the same commands from each root.

```sh
npm ci --prefix server
npm run stress --prefix server -- 100 10
```

Compare the line beginning with `100 reports` in section 4 of each log. Timing will vary. The additional check verifies delivery and does not change the workload.

## Functional checks

| Check | Result | Coverage |
| --- | --- | --- |
| [Server and client suite](evidence/tests.txt) | 113 + 82 passed | Includes the original 189 tests, two checkpoint tests, one batching test and three rate-correction tests |
| [Redis restart](evidence/restart.txt) | 1 passed | Upload two files, seek, play, wait for checkpoint, kill Node, start a new process, rejoin and pause |
| Production build | Passed | React and Vite on Node.js 24 |
| [Browser smoke test](room.png) | Passed | Two headless Chrome sessions at 1180 px and 390 px. Joined, enabled audio, uploaded two WAVs, confirmed readiness and drift reports, played, paused, transferred control on exit and left the room |

The restart test reports a synthetic duration to keep the track active. It verifies the control path and media availability. The browser test used a generated tone with muted output. The [drift tests](../client/test/rateCorrection.test.mjs) use a simulated clock and mocked AudioParam. A separate [physical-device protocol](benchmarks.md) is available to measure end-to-end speaker timing.
