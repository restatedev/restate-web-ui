import react from '@vitejs/plugin-react';
import { globSync } from 'node:fs';
import { dirname } from 'node:path';
import { defineConfig } from 'vitest/config';

const specs = (lib: string) =>
  `${lib}/{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}`;

const nodeSpecs = globSync('libs/*/*/vitest.config.mts', {
  cwd: import.meta.dirname,
}).map((config) => specs(dirname(config)));

export default defineConfig({
  test: {
    watch: false,
    projects: [
      {
        plugins: [react()],
        test: {
          name: 'dom',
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
