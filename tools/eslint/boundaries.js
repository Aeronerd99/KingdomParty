import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Which workspace projects each project may import. Anything absent is an error,
 * so a new package must be added here before it can import or be imported.
 */
const ALLOWED = {
  'packages/engine': [],
  'packages/sdk': ['packages/engine'],
  'packages/ui': ['packages/sdk'],
  'packages/server': ['packages/engine', 'packages/sdk'],
  'packages/web': ['packages/sdk', 'packages/ui'],
  'packages/harness': [
    'packages/engine',
    'packages/sdk',
    'packages/server',
    'packages/ui',
    'packages/web',
  ],
};
const ALLOWED_FOR_GAMES = ['packages/sdk', 'packages/ui'];

const SCOPE = '@kingdom-party/';

/** "packages/engine" or "games/werewolf" for a file inside one, otherwise null. */
function projectOfFile(root, file) {
  const [area, name] = path.relative(root, file).split(path.sep);
  return (area === 'packages' || area === 'games') && name ? `${area}/${name}` : null;
}

/** The workspace project an import points at, or null for outside packages. */
function projectOfImport(root, fromFile, source) {
  if (source.startsWith('file:')) source = fileURLToPath(source);
  if (source.startsWith('.') || path.isAbsolute(source)) {
    const file = path.resolve(path.dirname(fromFile), source);
    const [, installed] = file.split(`${path.sep}node_modules${path.sep}`);
    if (!installed) return projectOfFile(root, file);
    source = installed.replaceAll(path.sep, '/');
  }
  // Collapses "@kingdom-party/sdk/../server" to "@kingdom-party/server".
  source = path.posix.normalize(source);
  if (source.startsWith(SCOPE)) {
    const name = source.slice(SCOPE.length).split('/')[0];
    return name.startsWith('game-') ? `games/${name.slice(5)}` : `packages/${name}`;
  }
  return null;
}

const importBoundaries = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { root: { type: 'string' } } }],
    messages: { forbidden: '{{from}} must not import {{to}}. Allowed: {{allowed}}.' },
  },
  create(context) {
    const { root } = context.options[0];
    const from = projectOfFile(root, context.filename);
    if (!from) return {};
    const allowed = from.startsWith('games/') ? ALLOWED_FOR_GAMES : (ALLOWED[from] ?? []);

    function check(node) {
      let source = null;
      if (node?.type === 'Literal') source = node.value;
      else if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
        source = node.quasis[0].value.cooked;
      }
      if (typeof source !== 'string') return;
      const to = projectOfImport(root, context.filename, source);
      if (!to || to === from || allowed.includes(to)) return;
      context.report({
        node,
        messageId: 'forbidden',
        data: { from, to, allowed: allowed.join(', ') || 'no workspace packages' },
      });
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.source),
      TSExternalModuleReference: (node) => check(node.expression),
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
          check(node.arguments[0]);
        }
      },
    };
  },
};

/** "startWerewolfRound" and "games/werewolf" both become "-…-werewolf-…-". */
function toWords(text) {
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return `-${words.join('-')}-`;
}

const noGameNames = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          games: { type: 'array', items: { type: 'string' } },
          // Game names that are also ordinary words: flagged only as an exact
          // string, a package name or a path.
          ordinaryWords: { type: 'array', items: { type: 'string' } },
        },
      },
    ],
    messages: { named: 'Platform code must not name a specific game ("{{game}}").' },
  },
  create(context) {
    const { games, ordinaryWords = [] } = context.options[0];

    function check(node, text) {
      const words = toWords(text);
      const game = games.find((id) =>
        ordinaryWords.includes(id)
          ? text === id || words.includes(`-game-${id}-`) || words.includes(`-games-${id}-`)
          : words.includes(`-${id}-`),
      );
      if (game) context.report({ node, messageId: 'named', data: { game } });
    }

    return {
      Literal: (node) => typeof node.value === 'string' && check(node, node.value),
      TemplateElement: (node) => check(node, node.value.raw),
      JSXText: (node) => check(node, node.value),
      // An identifier that is exactly an ordinary word is not a reference to the game.
      Identifier: (node) => !ordinaryWords.includes(node.name) && check(node, node.name),
      JSXIdentifier: (node) => check(node, node.name),
    };
  },
};

export default {
  rules: { 'import-boundaries': importBoundaries, 'no-game-names': noGameNames },
};
