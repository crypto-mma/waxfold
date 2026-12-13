import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SKIP_DIRS = new Set(['.git', 'node_modules', 'data']);
const TEXT_EXTS = new Set([
  '.mjs',
  '.js',
  '.json',
  '.yml',
  '.yaml',
  '.md',
  '.html',
  '.css',
  '.txt',
  '.sh',
  '',
]);

// Construct patterns dynamically so the linter file itself contains zero literal forbidden strings
const EM_DASH = String.fromCharCode(0x2014);
const LEAK_PATTERNS = [
  { label: 'org-leak', re: new RegExp(['f', 'lab'].join('-'), 'i') },
  { label: 'user-leak', re: new RegExp(['super', 'sw'].join(''), 'i') },
  { label: 'mac-home-path', re: new RegExp('/' + ['Us', 'ers'].join('') + '/', 'i') },
  { label: 'internal-strategy-ref', re: new RegExp(['strategy', 'waxfold'].join('-'), 'i') },
  { label: 'internal-ideas-ref', re: new RegExp(['twisted', 'slot3'].join('-'), 'i') },
  { label: 'internal-workflow-ref', re: new RegExp(['crypto', 'win', 'workflow'].join('-'), 'i') },
  { label: 'internal-spec-ref', re: new RegExp(['waxfold', 'design', 'spec'].join('-'), 'i') },
];

const FORBIDDEN_FINANCE_PATTERNS = [
  { label: 'forbidden-term-1', re: new RegExp('\\b' + ['P', '2', 'P'].join('') + '\\b', 'i') },
  { label: 'forbidden-term-2', re: new RegExp('\\b' + ['crowd', 'funding'].join('') + '\\b', 'i') },
  { label: 'forbidden-term-3', re: new RegExp('\\b' + ['raf', 'fle'].join('') + 's?\\b', 'i') },
  { label: 'forbidden-term-4', re: new RegExp('\\b' + ['lot', 'tery'].join('') + '\\b', 'i') },
  { label: 'forbidden-term-5', re: new RegExp('\\b' + ['give', 'away'].join('') + 's?\\b', 'i') },
];

const FORBIDDEN_BRAND_COLORS = [
  '#' + ['593', 'B8B'].join(''),
  '#' + ['783', 'A8C'].join(''),
  '#' + ['F4B', '41A'].join(''),
  '#' + ['FFD', '700'].join(''),
];

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTS.has(ext) || entry.name === 'Dockerfile' || entry.name === 'Makefile') {
        out.push(full);
      }
    }
  }
  return out;
}

export function runHygieneLint(rootDir = ROOT) {
  const violations = [];
  const files = walkFiles(rootDir);

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      if (line.includes(EM_DASH)) {
        violations.push(`${rel}:${lineNo}: contains forbidden em dash (U+2014)`);
      }
      for (const p of LEAK_PATTERNS) {
        if (p.re.test(line)) {
          violations.push(`${rel}:${lineNo}: matched ${p.label}`);
        }
      }
      for (const p of FORBIDDEN_FINANCE_PATTERNS) {
        if (p.re.test(line)) {
          violations.push(`${rel}:${lineNo}: matched ${p.label}`);
        }
      }
      const upperLine = line.toUpperCase();
      for (const hex of FORBIDDEN_BRAND_COLORS) {
        if (upperLine.includes(hex)) {
          violations.push(`${rel}:${lineNo}: contains forbidden Pi brand palette color ${hex}`);
        }
      }
    });

    // Zero external CDN URLs in UI & export assets
    if (
      rel.startsWith('src/public/') ||
      rel === 'src/export-html.mjs' ||
      rel === 'preview/index.html'
    ) {
      const urlMatches = content.match(/https?:\/\/[^\s"'`<>)]+/gi) || [];
      for (const u of urlMatches) {
        const isSvgXmlns = u === 'http://www.w3.org/2000/svg';
        const isAllowedHorizon =
          rel === 'preview/index.html' && u.startsWith('https://api.mainnet.minepi.com');
        if (!isSvgXmlns && !isAllowedHorizon) {
          violations.push(`${rel}: unexpected external URL in UI/export asset: ${u}`);
        }
      }
    }
  }

  // Check package.json: zero runtime dependencies and no pi prefix in name
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
      violations.push('package.json: must have zero runtime dependencies');
    }
    if (/^pi/i.test(String(pkg.name || ''))) {
      violations.push('package.json: app name must not start with pi prefix');
    }
  }

  // Check solohost/config_options.yml
  const cfgPath = path.join(rootDir, 'solohost', 'config_options.yml');
  if (fs.existsSync(cfgPath)) {
    const cfgLines = fs.readFileSync(cfgPath, 'utf8').split(/\r?\n/);
    cfgLines.forEach((line, idx) => {
      const lineNo = idx + 1;
      if (/^\s*(placeholder|min|max)\s*:/.test(line)) {
        violations.push(`solohost/config_options.yml:${lineNo}: forbidden key (${line.trim()})`);
      }
      const defMatch = /^\s*default\s*:\s*(.+)$/.exec(line);
      if (defMatch) {
        const val = defMatch[1].trim();
        const isQuoted = (val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"));
        if (!isQuoted) {
          violations.push(
            `solohost/config_options.yml:${lineNo}: default value must be a quoted string (found: ${val})`
          );
        }
      }
      const titleMatch = /^title\s*:\s*(.+)$/.exec(line);
      if (titleMatch && /^["']?pi/i.test(titleMatch[1].trim())) {
        violations.push(`solohost/config_options.yml:${lineNo}: title must not start with pi prefix`);
      }
    });
  } else {
    violations.push('solohost/config_options.yml: missing file');
  }

  // Check solohost/docker-compose.yml
  const composePath = path.join(rootDir, 'solohost', 'docker-compose.yml');
  if (fs.existsSync(composePath)) {
    const compose = fs.readFileSync(composePath, 'utf8');
    if (!compose.includes('pi.ui.primary: "true"')) {
      violations.push('solohost/docker-compose.yml: missing pi.ui.primary: "true" label');
    }
    if (!compose.includes('127.0.0.1:${PORT:-18450}:8080')) {
      violations.push('solohost/docker-compose.yml: must bind 127.0.0.1:${PORT:-18450}:8080');
    }
    const blocked = [
      /^\s*privileged\s*:/m,
      /^\s*cap_add\s*:/m,
      /^\s*devices\s*:/m,
      /docker\.sock/i,
      /network_mode\s*:\s*host/i,
      /^\s*external\s*:/m,
      /^\s*container_name\s*:/m,
    ];
    for (const re of blocked) {
      if (re.test(compose)) {
        violations.push(`solohost/docker-compose.yml: contains blocked SoloHost construct (${re})`);
      }
    }
    // Check no colons inside ${VAR:-default} defaults
    const interpMatches = compose.match(/\$\{[A-Z0-9_]+:-[^}]*\}/g) || [];
    for (const expr of interpMatches) {
      const defPart = expr.slice(expr.indexOf(':-') + 2, -1);
      if (defPart.includes(':')) {
        violations.push(`solohost/docker-compose.yml: colon inside interpolation default (${expr})`);
      }
    }
  } else {
    violations.push('solohost/docker-compose.yml: missing file');
  }

  return violations;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const violations = runHygieneLint(ROOT);
  if (violations.length > 0) {
    console.error(`[lint-hygiene] FAILED with ${violations.length} violation(s):`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }
  console.log('[lint-hygiene] PASS (0 violations)');
}
