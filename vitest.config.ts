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
  'libs/util/styles',
].map(specs);

export default defineConfig({
  test: {
    watch: false,
    // VM workers keep memory from every file they ran. The default limit
    // depends on total memory and never triggers on Linux.
    vmMemoryLimit: '512MB',
    projects: [
      {
        plugins: [react()],
        test: {
          name: 'dom',
          pool: 'vmForks',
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
        },
      },
      'apps/web-ui/vite.config.ts',
      'apps/storybook/vitest.config.ts',
    ],
  },
});
