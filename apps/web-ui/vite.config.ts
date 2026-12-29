import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vitest/config';
import { loadEnv, Plugin } from 'vite';
import license from 'rollup-plugin-license';
import path from 'path';
import { BASE_URL } from './constants.ts';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function worktreeBranch() {
  try {
    const [gitDir, commonDir, branch = ''] = execSync(
      'git rev-parse --path-format=absolute --git-dir --git-common-dir --abbrev-ref HEAD',
      {
        cwd: import.meta.dirname,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
      .trim()
      .split('\n');
    return gitDir === commonDir || branch === 'HEAD'
      ? ''
      : branch.replace(/.*\//, '');
  } catch {
    return '';
  }
}

function uiVersion(command: string, envVersion?: string) {
  if (envVersion) return envVersion;
  if (command !== 'build') return 'dev';
  const pkg = JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, '../../package.json'),
      'utf8',
    ),
  );
  return String(pkg.version);
}

const failOnIneffectiveLazyImport: Plugin = {
  name: 'fail-on-ineffective-lazy-import',
  onLog(_level, log) {
    if (log.code === 'INEFFECTIVE_DYNAMIC_IMPORT') this.error(log.message);
  },
};

const reactAriaInEnglish: Plugin = {
  name: 'react-aria-in-english',
  enforce: 'pre',
  resolveId(source, importer) {
    const locale = source.match(/\/([a-z]{2}-[A-Z]{2})\.m?js$/)?.[1];
    if (
      locale &&
      locale !== 'en-US' &&
      /react-(aria|stately)/.test(importer ?? '')
    ) {
      return '\0no-translation';
    }
  },
  load(id) {
    if (id === '\0no-translation') return 'export default undefined';
  },
};

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const ADMIN_BASE_URL = env['ADMIN_BASE_URL'] || '';
  const SERVER_HEADERS = {
    'Set-Cookie': `adminBaseUrl=${ADMIN_BASE_URL}; SameSite=Strict; Path=/`,
  };
  const ADMIN_PROXY = {
    '^(?!/ui)': {
      target: env['ADMIN_PROXY_TARGET'] || 'http://127.0.0.1:9070/',
      changeOrigin: true,
    },
  };

  return {
    base: BASE_URL,
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/apps/web-ui',
    plugins: [
      {
        ...license({
          cwd: path.join(import.meta.dirname, '../..'),
          thirdParty: {
            output: {
              file: path.join(
                import.meta.dirname,
                '../../dist/apps/web-ui',
                'vendor.LICENSE.txt',
              ),
              template: (dependencies) =>
                dependencies
                  .filter(({ name }) => !name?.startsWith('@restate/'))
                  .map((dependency) => dependency.text())
                  .join('\n\n---\n\n'),
            },
          },
        }),
        apply(config, env) {
          return !env.isSsrBuild;
        },
      },
      !process.env.VITEST && reactRouter(),
      tailwindcss(),
      failOnIneffectiveLazyImport,
      reactAriaInEnglish,
    ] as Plugin[],
    build: {
      outDir: './dist',
      emptyOutDir: true,
      reportCompressedSize: true,
    },
    server: {
      headers: SERVER_HEADERS,
      proxy: ADMIN_PROXY,
    },
    preview: {
      headers: SERVER_HEADERS,
      proxy: ADMIN_PROXY,
    },
    define: {
      'globalThis.env': {
        VERSION: uiVersion(command, env.VERSION),
        WORKTREE_BRANCH: command === 'serve' ? worktreeBranch() : '',
      },
    },

    test: {
      maxWorkers: 4,
      passWithNoTests: true,
      watch: false,
      setupFiles: ['test-setup.ts'],
      globals: true,
      environment: 'jsdom',
      include: ['./tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],

      reporters: ['default'],
      coverage: {
        reportsDirectory: '../../coverage/apps/web-ui',
        provider: 'v8',
      },
    },
  };
});
