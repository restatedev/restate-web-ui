import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const [, type, name] =
  process.argv[2]?.match(
    /^(ui|features|data-access|util)\/([a-z][a-z0-9-]*)$/,
  ) ?? [];
if (!name) {
  console.error('Usage: pnpm new-lib <ui|features|data-access|util>/<name>');
  process.exit(1);
}

const dir = `libs/${type}/${name}`;
if (existsSync(dir)) {
  console.error(`${dir} already exists`);
  process.exit(1);
}

mkdirSync(`${dir}/src/lib`, { recursive: true });
const entry = './src/index.ts';
writeFileSync(
  `${dir}/package.json`,
  `${JSON.stringify(
    {
      name: `@restate/${type}-${name}`,
      version: '0.0.1',
      main: entry,
      types: entry,
      exports: {
        '.': { types: entry, import: entry, default: entry },
        './package.json': './package.json',
      },
    },
    null,
    2,
  )}\n`,
);
writeFileSync(`${dir}/src/index.ts`, 'export {};\n');
execSync('pnpm install', { stdio: 'inherit' });
