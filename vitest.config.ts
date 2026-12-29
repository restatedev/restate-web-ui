import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const specs = (lib: string) =>
  `${lib}/{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}`;

const nodeSpecs = [
  'libs/data-access/admin-api-spec',
  'libs/data-access/query',
  'libs/features/service-protocol',
  'libs/util/binary',
  'libs/util/errors',
  'libs/util/humantime',
  'libs/util/invocation-links',
  'libs/util/openapi',
  'libs/util/playwright',
  'libs/util/scope',
  'libs/util/styles',
].map(specs);

const explainOnServer = process.env.EXPLAIN_ON
  ? {
      globalSetup: 'apps/web-ui-e2e/real-server/serverFeatures.ts',
      setupFiles: 'libs/data-access/query/src/lib/handlers/explain.setup.ts',
    }
  : {};

export default defineConfig({
  test: {
    watch: false,
    maxWorkers: 4,
    projects: [
      {
        plugins: [react()],
        test: {
          name: 'dom',
          pool: 'vmForks',
          execArgv: ['--max-old-space-size=384'],
          globals: true,
          environment: 'jsdom',
          env: { TZ: 'UTC' },
          include: [specs('libs/*/*')],
          exclude: nodeSpecs,
        },
      },
      {
        test: {
          name: 'node',
          globals: true,
          environment: 'node',
          env: { TZ: 'UTC' },
          include: nodeSpecs,
          ...explainOnServer,
        },
      },
      'apps/web-ui/vite.config.ts',
      'apps/storybook/vitest.config.ts',
    ],
  },
});
