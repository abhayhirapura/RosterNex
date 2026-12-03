import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { MongoMemoryServer } from 'mongodb-memory-server';

const apiPort = Number(process.env.ROSTERNEX_AUDIT_API_PORT || 4410);
const webPort = Number(process.env.ROSTERNEX_AUDIT_WEB_PORT || 5410);
const baseURL = `http://127.0.0.1:${webPort}`;
const database = await MongoMemoryServer.create({ instance: { dbName: 'rosternex-audit' } });
const env = {
  ...process.env,
  NODE_ENV: 'development',
  MONGODB_URI: database.getUri('rosternex-audit'),
  JWT_SECRET: randomBytes(32).toString('hex'),
  PORT: String(apiPort),
  RATE_LIMIT_MAX: '3000',
  AUTH_RATE_LIMIT_MAX: '60',
  CORS_ORIGINS: baseURL,
  VITE_API_PROXY: `http://127.0.0.1:${apiPort}`,
  VITE_API_URL: '/api',
  E2E_BASE_URL: baseURL,
  E2E_EXTERNAL_SERVERS: '1',
};

const servers = [];
const start = (command, args) => spawn(command, args, { env, stdio: 'inherit', detached: true });
const stop = (child) => {
  if (child.exitCode === null && child.pid) {
    try { process.kill(-child.pid, 'SIGTERM'); } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
};

async function ready(url) {
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const interrupt = new AbortController();
process.on('SIGINT', () => interrupt.abort());
process.on('SIGTERM', () => interrupt.abort());

try {
  const [seedExit] = await once(start('npm', ['run', 'seed']), 'exit');
  if (seedExit !== 0) throw new Error('Could not seed disposable MongoDB');
  servers.push(start('npm', ['run', 'dev', '-w', 'server']));
  servers.push(start('npm', ['run', 'dev', '-w', 'client', '--', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort']));
  await Promise.all([ready(`${baseURL}/api/health`), ready(baseURL)]);
  console.log(`Disposable RosterNex workspace: ${baseURL}`);
  if (process.argv.includes('--serve')) {
    if (!interrupt.signal.aborted) await once(interrupt.signal, 'abort');
  } else {
    const tests = start('npm', ['run', 'test:e2e', '--', ...process.argv.slice(2)]);
    servers.push(tests);
    const [code] = await once(tests, 'exit', { signal: interrupt.signal });
    process.exitCode = code ?? 1;
  }
} finally {
  for (const child of servers.reverse()) stop(child);
  await database.stop();
}
