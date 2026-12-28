import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { seed } from './seed.ts';
import { serverOn, servicesOn, setups } from './servers.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function readArgs() {
  const usage = `Usage: pnpm dev:server [${setups.map(({ name }) => name).join(' | ')}] [--port 9070]`;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { port: { type: 'string', default: '9070' } },
    });
    const name =
      positionals[0] ??
      setups.findLast(({ features }) => features.length === 0)?.name;
    const setup = setups.find((candidate) => candidate.name === name);
    const port = Number(values.port);
    return setup && port ? { setup, port } : fail(usage);
  } catch {
    return fail(usage);
  }
}

async function isTaken(port: number) {
  const socket = connect(port, '127.0.0.1');
  try {
    await once(socket, 'connect');
    return true;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}

const { setup, port } = readArgs();
const server = serverOn(port, setup);
const services = servicesOn(port + 3);

for (let used = port; used < port + 6; used++) {
  if (await isTaken(used)) {
    fail(
      `Port ${used} is taken, and this command needs ${port} to ${port + 5}. Choose others with --port <number>.`,
    );
  }
}

const dataDir = mkdtempSync(path.join(tmpdir(), 'restate-dev-'));

const start = (command: string, args: string[], env: NodeJS.ProcessEnv) =>
  spawn(command, args, {
    detached: true,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
const children = [
  start(process.execPath, [path.join(import.meta.dirname, 'services.ts')], {
    SERVICES_PORT: String(services.port),
    RESTATE_LOGGING: 'ERROR',
  }),
  start(
    'pnpm',
    ['dlx', `@restatedev/restate-server@${server.version}`, '--no-logo'],
    { RESTATE_BASE_DIR: dataDir, ...server.env },
  ),
];

function signalGroups(signal: NodeJS.Signals | 0) {
  return children.filter(({ pid }) => {
    try {
      return pid !== undefined && process.kill(-pid, signal);
    } catch {
      return false;
    }
  });
}

let isStopping = false;

async function stop(exitCode: number) {
  if (isStopping) return;
  isStopping = true;
  signalGroups('SIGTERM');
  const deadline = Date.now() + 5_000;
  while (signalGroups(0).length > 0 && Date.now() < deadline) await sleep(50);
  signalGroups('SIGKILL');
  rmSync(dataDir, { recursive: true, force: true });
  process.exit(exitCode);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => void stop(0));
}
for (const child of children) {
  child.on('exit', () => void stop(1));
}

async function isHealthy() {
  try {
    return (await fetch(`${server.admin}/health`)).ok;
  } catch {
    return false;
  }
}

try {
  while (!(await isHealthy())) await sleep(100);
  await seed(server, services);
  console.log(`
Restate ${server.name} runs with calls in every state.

  Admin API  ${server.admin}
  Ingress    ${server.ingress}
  Web UI     ${port === 9070 ? '' : `ADMIN_PROXY_TARGET=${server.admin}/ `}pnpm dev

Ctrl+C stops it and deletes its data.`);
} catch (error) {
  if (!isStopping) console.error(error);
  await stop(1);
}
