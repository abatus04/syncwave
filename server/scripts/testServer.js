const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

// Each run gets an OS-assigned loopback port. Readiness is announced only
// after Redis recovery and listen() have both completed.
async function startServer(env) {
  const child = spawn(process.execPath, ['index.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, REDIS_URL: '', ...env, PORT: '0', SYNCWAVE_HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  };
  try {
    const base = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Server start timed out')), 15000);
      child.once('error', reject);
      child.once('exit', () => {
        clearTimeout(timeout);
        reject(new Error('Server stopped during startup'));
      });
      let output = '';
      function onData(bytes) {
        output += bytes;
        const match = output.match(/listening on port (\d+)\s/);
        if (!match) return;
        clearTimeout(timeout);
        child.stdout.off('data', onData);
        child.stdout.resume();
        resolve('http://127.0.0.1:' + match[1]);
      }
      child.stdout.on('data', onData);
    });
    return { base, stop };
  } catch (err) {
    await stop();
    throw err;
  }
}

module.exports = { startServer };
