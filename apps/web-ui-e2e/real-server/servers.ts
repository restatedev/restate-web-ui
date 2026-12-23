import setups from './servers.json' with { type: 'json' };

type Setup = { name: string; version: string; env: Record<string, string> };

const firstPort = Number(process.env['E2E_FIRST_PORT'] ?? 4800);

export const services = {
  port: firstPort,
  latest: `http://127.0.0.1:${firstPort}/`,
  busy: `http://127.0.0.1:${firstPort + 1}/`,
  drained: `http://127.0.0.1:${firstPort + 2}/`,
};

const onlyServer = process.env['E2E_SERVER'];

export const servers = (setups as Setup[])
  .map((server, index) => {
    const port = firstPort + 10 * (index + 1);
    return {
      ...server,
      uiPort: port,
      ui: `http://localhost:${port}`,
      admin: `http://127.0.0.1:${port + 1}`,
      ingress: `http://127.0.0.1:${port + 2}`,
      node: `http://127.0.0.1:${port + 3}`,
    };
  })
  .filter(({ name }) => !onlyServer || name === onlyServer);

if (servers.length === 0) {
  throw new Error(`servers.json has no server named ${onlyServer}`);
}

export type Server = (typeof servers)[number];
