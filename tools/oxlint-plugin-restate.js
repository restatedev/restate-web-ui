import { globSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const UTILITY =
  'bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|fill|stroke|outline|from|via|to|shadow|divide|placeholder|decoration|accent|caret|inset-shadow|inset-ring|drop-shadow';
const PALETTE_CLASS = new RegExp(
  `(?:^|[\\s"'\`:!{(])((?:${UTILITY})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?:\\/[\\w.[\\]]+)?)(?=$|[\\s"'\`!)},\\]])`,
);
const PALETTE_VAR = new RegExp(
  `((?:var\\(|--theme\\()--color-(?:${PALETTE})-\\d{2,3}|theme\\(colors\\.(?:${PALETTE})\\.\\d{2,3})`,
);

const LITERAL_COLOR =
  /(?:^|[\s"'`(,:=_[])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\))/;

function findPaletteColor(value) {
  return value.match(PALETTE_CLASS)?.[1] ?? value.match(PALETTE_VAR)?.[1];
}

const NAMED_COLOR =
  /(?:color-mix\(in [a-z]+,\s*|%,\s*|,\s*)((?:white|black)\b(?:\s+\d+%)?)/;

function findLiteralColor(value) {
  const unmasked = value.replace(/mask-\[[^\]]*\]/g, '');
  return (
    unmasked.match(LITERAL_COLOR)?.[1] ??
    (/(?:color-mix|gradient)\(|%,/.test(unmasked)
      ? unmasked.match(NAMED_COLOR)?.[1]
      : undefined)
  );
}

const SLOW_HAS_VARIANT =
  /((?:\b(?:group|peer)-(?:not-)?has-[\w-]*(?:\[\S*?\])?(?:\/[\w-]+)?)|\[&\S*?:has\(\S*?\)[_>+~]+\*\S*?\]):/;

const LAYERS = {
  util: ['util'],
  ui: ['ui', 'util'],
  'data-access': ['data-access', 'util'],
  features: ['features', 'data-access', 'ui', 'util'],
};
const IMPORTED_LIB =
  /(typeof\s+)?(?:from|import)\s*(\()?\s*['"]@restate\/((?:util|ui|data-access|features)-[^'"/]+)(?:['"]\)(\.[A-Z]))?/g;
const PROJECT = /^(.*?\/)((?:cloud-)?(?:libs|apps))\/([^/]+)(?:\/([^/]+))?/;

function projectOf(path) {
  const cwd = process.cwd().replaceAll('\\', '/');
  const below =
    path.startsWith(`${cwd}/`) && path.slice(cwd.length).match(PROJECT);
  const [, parent, folder, type, name] = below || path.match(PROJECT) || [];
  if (!parent) return;
  const root = below ? cwd + parent : parent;
  return folder.endsWith('apps')
    ? { dir: `${root}${folder}/${type}` }
    : {
        dir: `${root}${folder}/${type}/${name}`,
        libs: `${root}${folder}`,
        lib: `${type}-${name}`,
      };
}

const layerOf = (lib) =>
  Object.keys(LAYERS).find((layer) => lib.startsWith(`${layer}-`));

const graphs = new Map();

function graphOf(libs) {
  let graph = graphs.get(libs);
  if (!graph) {
    const imports = new Map();
    const lazy = new Set();
    for (const file of globSync('*/*/src/**/{*,.client/*,.server/*}.{ts,tsx}', {
      cwd: libs,
    })) {
      const { lib } = projectOf(`${libs}/${file}`);
      const targets = imports.get(lib) ?? new Set();
      imports.set(lib, targets);
      const code = readFileSync(`${libs}/${file}`, 'utf8');
      for (const [, type, call, target, member] of code.matchAll(
        IMPORTED_LIB,
      )) {
        targets.add(target);
        if (call && !type && !member) lazy.add(`${lib} ${target}`);
      }
    }
    graph = { imports, lazy, paths: new Map() };
    graphs.set(libs, graph);
  }
  return graph;
}

function pathsFrom(libs, start) {
  const { imports, paths } = graphOf(libs);
  let found = paths.get(start);
  if (!found) {
    found = new Map([[start, [start]]]);
    for (const [lib, path] of found) {
      for (const next of imports.get(lib) ?? []) {
        if (!found.has(next)) found.set(next, [...path, next]);
      }
    }
    paths.set(start, found);
  }
  return found;
}

function attributeOf(node, name) {
  return node.attributes.find(
    (attribute) =>
      attribute.type === 'JSXAttribute' && attribute.name?.name === name,
  );
}

const ICON_ELEMENTS = new Set(['Icon', 'Spinner', 'StatusDot', 'svg']);
const ICON_CONTROLS = new Set(['Button', 'Link']);
const NAMED_SLOTS = new Set([
  'chevron',
  'increment',
  'decrement',
  'remove',
  'previous',
  'next',
]);

function isIconOnly(children) {
  let icons = 0;
  for (const child of children) {
    if (child.type === 'JSXText') {
      if (child.value.trim() !== '') return false;
      continue;
    }
    if (child.type !== 'JSXElement') return false;
    const name = child.openingElement.name;
    if (name.type !== 'JSXIdentifier' || !ICON_ELEMENTS.has(name.name)) {
      return false;
    }
    icons++;
  }
  return icons > 0;
}

export default {
  meta: { name: 'restate' },
  rules: {
    'no-palette-colors': {
      meta: {
        type: 'problem',
        messages: {
          useToken:
            "'{{ color }}' uses the Tailwind palette directly. Use a theme token from @restate/util-styles/theme.css instead.",
          useTokenForLiteral:
            "'{{ color }}' is a hardcoded color. Use a theme token (var(--…)) from @restate/util-styles/theme.css; canvas code can read one with getComputedStyle(element).getPropertyValue('--…').",
        },
      },
      create(context) {
        const check = (node, value) => {
          const palette = findPaletteColor(value);
          if (palette) {
            context.report({
              node,
              messageId: 'useToken',
              data: { color: palette },
            });
            return;
          }
          const literal = findLiteralColor(value);
          if (literal) {
            context.report({
              node,
              messageId: 'useTokenForLiteral',
              data: { color: literal },
            });
          }
        };
        return {
          Literal(node) {
            if (typeof node.value === 'string') {
              check(node, node.value);
            }
          },
          TemplateElement(node) {
            check(node, node.value.raw);
          },
        };
      },
    },
    'no-slow-has-variants': {
      meta: {
        type: 'problem',
        messages: {
          slowHas:
            "'{{ variant }}' compiles to a :has() rule that ends in *, which makes Chrome restyle large parts of the page. Put the styled element on the right instead, like [.peer:has(…)~&]: or [[data-name]:has(…)_&]:, or pass the state from React.",
        },
      },
      create(context) {
        const check = (node, value) => {
          const variant = value.match(SLOW_HAS_VARIANT)?.[1];
          if (variant) {
            context.report({ node, messageId: 'slowHas', data: { variant } });
          }
        };
        return {
          Literal(node) {
            if (typeof node.value === 'string') {
              check(node, node.value);
            }
          },
          TemplateElement(node) {
            check(node, node.value.raw);
          },
        };
      },
    },
    'lib-boundaries': {
      meta: {
        type: 'problem',
        schema: [{ type: 'object' }],
        messages: {
          layer:
            '{{from}} cannot import {{to}}: {{layer}} libs import only {{allowed}} libs.',
          cycle: 'This import closes a cycle: {{path}}.',
          relative:
            '{{source}} is in another project. Import it by its package name.',
          self: 'Import files of the same lib by a relative path.',
          lazy: '{{from}} loads {{to}} lazily. A static import puts it back into the main bundle.',
        },
      },
      create(context) {
        const filename = (context.filename ?? context.getFilename()).replaceAll(
          '\\',
          '/',
        );
        const project = projectOf(filename);
        if (!project) return {};
        const { lib: from, libs, dir } = project;
        const exceptions = context.options?.[0]?.exceptions?.[from] ?? [];

        const check = ({ type, importKind, exportKind, source: node }) => {
          const source = node?.value;
          if (typeof source !== 'string') return;
          const report = (messageId, data) =>
            context.report({ node, messageId, data });

          if (source.startsWith('.')) {
            const target = projectOf(resolve(dirname(filename), source));
            if (target && target.dir !== dir) report('relative', { source });
            return;
          }
          const to = source.match(/^@restate\/([^/]+)/)?.[1];
          if (!from || !to || !layerOf(to)) return;
          if (to === from) return report('self');

          const allowed = LAYERS[layerOf(from)];
          if (
            !allowed.includes(layerOf(to)) &&
            !exceptions.includes(to) &&
            !exceptions.includes('*')
          ) {
            report('layer', {
              from,
              to,
              layer: layerOf(from),
              allowed: allowed.join(', '),
            });
          }
          if (
            type !== 'ImportExpression' &&
            (importKind ?? exportKind) !== 'type' &&
            graphOf(libs).lazy.has(`${from} ${to}`)
          ) {
            report('lazy', { from, to });
          }
          const path = pathsFrom(libs, to).get(from);
          if (path) report('cycle', { path: [from, ...path].join(' → ') });
        };
        return {
          ImportDeclaration: check,
          ImportExpression: check,
          ExportAllDeclaration: check,
          ExportNamedDeclaration: check,
        };
      },
    },
    'icon-button-label': {
      meta: {
        type: 'problem',
        messages: {
          label:
            'An icon button or link needs a name: add aria-label (or aria-labelledby) that says what it does.',
        },
      },
      create(context) {
        return {
          JSXElement(node) {
            const opening = node.openingElement;
            if (opening.name.type !== 'JSXIdentifier') return;
            if (!ICON_CONTROLS.has(opening.name.name)) return;
            const variant = attributeOf(opening, 'variant');
            if (variant?.value?.value !== 'icon') return;
            const slot = attributeOf(opening, 'slot');
            if (
              attributeOf(opening, 'aria-label') ||
              attributeOf(opening, 'aria-labelledby') ||
              (slot &&
                (slot.value?.type !== 'Literal' ||
                  NAMED_SLOTS.has(slot.value.value))) ||
              opening.attributes.some(
                (attribute) => attribute.type === 'JSXSpreadAttribute',
              )
            ) {
              return;
            }
            if (!isIconOnly(node.children)) return;
            context.report({ node: opening, messageId: 'label' });
          },
        };
      },
    },
    'no-classname-template-literal': {
      meta: {
        type: 'problem',
        messages: {
          useTv:
            'Do not use template literals in className. Use tv() with variants instead.',
        },
      },
      create(context) {
        return {
          'JSXAttribute[name.name="className"] TemplateLiteral'(node) {
            context.report({ node, messageId: 'useTv' });
          },
        };
      },
    },
  },
};
