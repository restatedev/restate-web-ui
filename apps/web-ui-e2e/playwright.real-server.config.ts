import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { servers, services } from './real-server/servers';

const root = path.join(import.meta.dirname, '../..');
const output = path.join(import.meta.dirname, 'test-output/real-server');
const bin = path.join(root, 'node_modules/.bin');

export default defineConfig<object, { server: string }>({
  testDir: './real-server',
  globalSetup: './real-server/seed.ts',
  outputDir: path.join(output, 'results'),
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join(output, 'report'), open: 'never' }],
  ],
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  workers: 4,
  use: { screenshot: 'only-on-failure', actionTimeout: 20_000 },
  timeout: 60_000,
  expect: { timeout: 20_000 },
  webServer: [
    {
      name: 'services',
      command: `exec node '${path.join(import.meta.dirname, 'real-server/services.ts')}'`,
      env: {
        SERVICES_PORT: String(services.port),
        RESTATE_LOGGING: 'ERROR',
      },
      port: services.port,
    },
    ...servers.map(({ name, version, env, admin, ingress, node }) => {
      const dataDir = path.join(output, 'data', name);
      return {
        name,
        command: `rm -rf '${dataDir}' && exec pnpm dlx @restatedev/restate-server@${version} --no-logo`,
        env: {
          RESTATE_BASE_DIR: dataDir,
          RESTATE_LISTEN_MODE: 'tcp',
          RESTATE_BIND_ADDRESS: new URL(node).host,
          RESTATE_ADVERTISED_ADDRESS: node,
          RESTATE_ADMIN__BIND_ADDRESS: new URL(admin).host,
          RESTATE_INGRESS__BIND_ADDRESS: new URL(ingress).host,
          RESTATE_DEFAULT_NUM_PARTITIONS: '4',
          RESTATE_DISABLE_TELEMETRY: 'true',
          RESTATE_LOG_FILTER: 'error',
          ...env,
        },
        cwd: root,
        url: `${admin}/health`,
      };
    }),
    ...servers.map(({ name, uiPort, ui, admin }, index) => ({
      name: `ui ${name}`,
      command: `${index === 0 ? `'${bin}/react-router' build && ` : ''}exec '${bin}/vite' preview --port=${uiPort} --strictPort`,
      env: { NODE_ENV: 'production', ADMIN_PROXY_TARGET: admin },
      cwd: path.join(root, 'apps/web-ui'),
      url: `${ui}/ui/`,
      timeout: 120_000,
    })),
  ],
  projects: servers.map(({ name, ui }) => ({
    name,
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1440, height: 1400 },
      baseURL: ui,
      server: name,
    },
  })),
});
