const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { startServer } = require('./testServer');

async function verify() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncwave-suite-'));
  const env = { ...process.env, SYNCWAVE_UPLOAD_DIR: dir };
  let server;
  try {
    server = await startServer({ SYNCWAVE_UPLOAD_DIR: dir });
    env.SYNCWAVE_SERVER_URL = server.base;
    for (const part of ['server', 'client']) {
      const cwd = path.resolve(__dirname, '../..', part);
      const tests = fs.readdirSync(path.join(cwd, 'test'))
        .filter(f => /\.test\.m?js$/.test(f)).map(f => path.join('test', f));
      if (!tests.length) throw new Error('No tests for ' + part);
      const child = spawn(process.execPath, ['--test', ...tests], { cwd, env, stdio: 'inherit' });
      const [code] = await once(child, 'exit');
      if (code !== 0) throw new Error(part + ' tests failed');
    }
  } finally {
    await server?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

verify().catch(err => { console.error(err); process.exitCode = 1; });
