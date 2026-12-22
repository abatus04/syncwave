# Evidence guide

See [measured results](results.md) for the workload, raw outputs and reproduction steps.

- The original application and 189 baseline tests come from [Pranav13072005/syncwave](https://github.com/Pranav13072005/syncwave).
- This edition adds three engineering changes and seven automated tests, including one that runs separately against Redis.
- The 99% figure applies to delivered room updates during a concurrent 100-client diagnostics burst on loopback.
- Physical speaker skew, perceived audio smoothness and production capacity have not been measured.
