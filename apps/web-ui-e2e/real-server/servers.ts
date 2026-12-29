import setups from './servers.json' with { type: 'json' };

export { setups };

const local = (port: number) => `http://127.0.0.1:${port}`;

export function servicesOn(port: number) {
  return {
    port,
    latest: `${local(port)}/`,
    busy: `${local(port + 1)}/`,
    drained: `${local(port + 2)}/`,
  };
}

export function serverOn(port: number, setup: (typeof setups)[number]) {
  const admin = local(port);
  const ingress = local(port + 1);
  const node = local(port + 2);
  return {
    ...setup,
    admin,
    ingress,
    env: {
      RESTATE_LISTEN_MODE: 'tcp',
      RESTATE_BIND_ADDRESS: new URL(node).host,
      RESTATE_ADVERTISED_ADDRESS: node,
      RESTATE_ADMIN__BIND_ADDRESS: new URL(admin).host,
      RESTATE_INGRESS__BIND_ADDRESS: new URL(ingress).host,
      RESTATE_DEFAULT_NUM_PARTITIONS: '4',
      RESTATE_DISABLE_TELEMETRY: 'true',
      RESTATE_LOG_FILTER: 'error',
      ...Object.fromEntries(
        setup.features.map((feature: string) => [
          `RESTATE_EXPERIMENTAL_ENABLE_${feature.toUpperCase()}`,
          'true',
        ]),
      ),
    },
  };
}

export type Services = ReturnType<typeof servicesOn>;
export type Server = ReturnType<typeof serverOn>;

const firstPort = Number(process.env['E2E_FIRST_PORT'] ?? 4800);
const onlyServer = process.env['E2E_SERVER'];

export const services = servicesOn(firstPort);

export const servers = setups
  .map((setup, index) => {
    const uiPort = firstPort + 10 * (index + 1);
    return {
      ...serverOn(uiPort + 1, setup),
      uiPort,
      ui: `http://localhost:${uiPort}`,
    };
  })
  .filter(({ name }) => !onlyServer || name === onlyServer);

if (servers.length === 0) {
  throw new Error(`servers.json has no server named ${onlyServer}`);
}
