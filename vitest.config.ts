import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const specs = (libs: string) => `libs/${libs}/src/**/*.{test,spec}.{ts,tsx}`;

/* Libraries whose tests need no DOM */
const nodeSpecs = [
  specs('data-access/{admin-api-spec,query}'),
  specs('features/service-protocol'),
  specs(
    'util/{binary,errors,humantime,invocation-links,openapi,playwright,styles}',
  ),
];

/* All libraries share two projects, so Vitest starts once and CI can split the
 * run with --shard. The time zone keeps dates the same on every machine. */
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
          include: [specs('*/*')],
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
