// @ts-check
// Layer rules (CLAUDE.md 4.2) enforced with core ESLint only, no plugins.

const LIBRERIAS = [
  'express', 'express-*', 'drizzle-orm', 'drizzle-orm/*', 'drizzle-zod', 'zod', 'zod/*',
  'better-sqlite3', 'bcrypt', 'pino', 'pino-http', 'decimal.js', 'pdfkit', 'csv-parse',
  'csv-parse/*', 'yauzl', 'multer', 'cors', 'helmet', 'cookie-parser',
];

const SOLO_DEPENDENCIAS = ['bcrypt', 'pino', 'decimal.js', 'pdfkit', 'csv-parse', 'csv-parse/*', 'yauzl'];

const PROHIBIDO_ROUTER = {
  selector: "CallExpression[callee.object.name=/^(app|router)$/][callee.property.name=/^(get|post|put|patch|delete|all|head|options)$/]",
  message: 'Register routes only through ruta() (src/plataforma/http/ruta.js).',
};

const PROHIBIDO_ENUM = {
  selector: 'Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[init.callee.object.name="Object"][init.callee.property.name="freeze"]',
  message: 'Enum-like frozen objects are forbidden; use @typedef literal unions or catalog tables.',
};

export default [
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2025, sourceType: 'module' },
    rules: {
      'no-restricted-syntax': ['error', PROHIBIDO_ROUTER, PROHIBIDO_ENUM,
        { selector: "MemberExpression[property.name=/^(hashSync|compareSync|genSaltSync)$/]", message: 'bcrypt *Sync is forbidden.' },
        { selector: "TaggedTemplateExpression[tag.object.name='sql'][tag.property.name='raw']", message: 'sql.raw over user data is forbidden.' },
      ],
      'no-restricted-imports': ['error', { patterns: [{ group: SOLO_DEPENDENCIAS, message: 'Only src/dependencias/ may import this library.' }] }],
    },
  },
  {
    files: ['src/dependencias/**/*.js'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['src/plataforma/http/ruta.js'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['src/nucleo/**/*.js', 'src/modulos/*/dominio.js'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: LIBRERIAS, message: 'Domain code cannot import libraries.' },
          { group: ['node:*'], message: 'Domain code cannot import node:*.' },
          { group: ['#plataforma/*', '#dependencias/*', '#modulos/*', '#config/*'], message: 'Domain code only imports src/nucleo.' },
          { group: ['../*/**', '!../../nucleo/**'], message: 'Modules cannot import other modules.' },
        ],
      }],
    },
  },
  {
    files: ['src/modulos/*/casos-de-uso.js'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: LIBRERIAS, message: 'Use cases receive ports by injection.' },
          { group: ['#plataforma/*', '#config/*'], message: 'Use cases cannot import the platform.' },
          { group: ['../*/**', '!../../nucleo/**'], message: 'Modules cannot import other modules.' },
        ],
      }],
    },
  },
  {
    files: ['src/modulos/*/repositorio.js', 'src/modulos/*/esquemas.js', 'src/modulos/*/rutas.js'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: SOLO_DEPENDENCIAS, message: 'Only src/dependencias/ may import this library.' },
          { group: ['../*/**', '!../../nucleo/**', '!../../plataforma/**'], message: 'Modules cannot import other modules.' },
        ],
      }],
    },
  },
];
