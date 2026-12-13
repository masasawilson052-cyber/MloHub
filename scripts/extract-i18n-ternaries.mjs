/**
 * TypeScript AST codemod (Prompt P2-2):
 * Extracts inline language ternaries (`language === 'sw' ? ... : ...`, `isSw ? ... : ...`,
 * `lang === 'sw' ? ... : ...`, etc.) across app/, components/, and hooks/ into clean
 * area-grouped i18n files (< 400 lines each) and replaces them with `translate(key, lang, params)`.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const REPO_ROOT = process.cwd();
const TARGET_DIRS = ['app', 'components', 'hooks'];
const MAX_KEYS_PER_FILE = 260;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(abs);
  }
  return out;
}

function classifyArea(relPath) {
  const p = relPath.replace(/\\/g, '/').toLowerCase();
  if (p.includes('admin')) return 'admin';
  if (p.includes('restaurant-signup') || p.includes('register-restaurant') || p.includes('partner/application')) return 'signup';
  if (p.includes('notification')) return 'notifications';
  if (p.includes('restaurant-portal') || p.includes('components/restaurant/') || p.includes('hooks/restaurant/') || p.includes('partner')) return 'restaurant';
  if (p.includes('components/ui/') || p.includes('components/common/') || p.includes('theme') || p.includes('navigation')) return 'common';
  return 'customer';
}

function classifyGroup(relPath) {
  const base = path.basename(relPath, path.extname(relPath))
    .replace(/[^a-zA-Z0-9]/g, '')
    .replace(/Screen$|Panel$|Modal$|Card$|Section$|Tab$|Bar$|Sheet$|View$|Flow$/i, '');
  const clean = (base || 'general').slice(0, 22);
  return clean.charAt(0).toLowerCase() + clean.slice(1);
}

function slugifyKey(enText) {
  const words = enText
    .replace(/\{v\d+\}/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  if (words.length === 0) return 'label';
  return words
    .map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
}

function unwrapParens(node) {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

/**
 * Checks if a conditional test is a language check.
 * Returns { isSwFirst: boolean, langExpr: string } or null.
 */
function parseLangCondition(condNode, sourceText) {
  const cond = unwrapParens(condNode);

  // Identifier: isSw, isSwahili
  if (ts.isIdentifier(cond)) {
    if (cond.text === 'isSw' || cond.text === 'isSwahili') {
      return { isSwFirst: true, langExpr: `${cond.text} ? 'sw' : 'en'` };
    }
    return null;
  }

  // !isSw
  if (ts.isPrefixUnaryExpression(cond) && cond.operator === ts.SyntaxKind.ExclamationToken) {
    const inner = unwrapParens(cond.operand);
    if (ts.isIdentifier(inner) && (inner.text === 'isSw' || inner.text === 'isSwahili')) {
      return { isSwFirst: false, langExpr: `${inner.text} ? 'sw' : 'en'` };
    }
    return null;
  }

  // BinaryExpression: language === 'sw', lang === 'en', 'sw' === language, language !== 'en', etc.
  if (ts.isBinaryExpression(cond)) {
    const op = cond.operatorToken.kind;
    const isEq = op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.EqualsEqualsToken;
    const isNeq = op === ts.SyntaxKind.ExclamationEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsToken;
    if (!isEq && !isNeq) return null;

    const left = unwrapParens(cond.left);
    const right = unwrapParens(cond.right);

    const isLangIdent = (n) => {
      if (ts.isIdentifier(n) && ['language', 'lang', 'checkoutLang', 'currentLanguage', 'locale'].includes(n.text)) {
        return n.text;
      }
      if (ts.isPropertyAccessExpression(n) && ['language', 'lang'].includes(n.name.text)) {
        return sourceText.slice(n.getStart(), n.getEnd());
      }
      return null;
    };

    const getLangLit = (n) => {
      if (ts.isStringLiteral(n) && (n.text === 'sw' || n.text === 'en')) return n.text;
      return null;
    };

    let langExpr = isLangIdent(left);
    let lit = getLangLit(right);
    if (!langExpr || !lit) {
      langExpr = isLangIdent(right);
      lit = getLangLit(left);
    }
    if (!langExpr || !lit) return null;

    const isSwFirst = (lit === 'sw' && isEq) || (lit === 'en' && isNeq);
    return { isSwFirst, langExpr };
  }

  return null;
}

/**
 * Extracts a string or template literal into { text, exprs: string[] } where expressions
 * become {v0}, {v1}, ...
 */
function extractStringOrTemplate(node, sourceText) {
  const n = unwrapParens(node);
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
    return { text: n.text, exprs: [] };
  }
  if (ts.isTemplateExpression(n)) {
    let text = n.head.text;
    const exprs = [];
    for (const span of n.templateSpans) {
      const exprCode = sourceText.slice(span.expression.getStart(), span.expression.getEnd());
      const idx = exprs.length;
      exprs.push(exprCode);
      text += `{v${idx}}` + span.literal.text;
    }
    return { text, exprs };
  }
  return null;
}

// Registry per area: Map<key, { en, sw }>
const areaRegistries = {
  common: new Map(),
  customer: new Map(),
  restaurant: new Map(),
  admin: new Map(),
  signup: new Map(),
  notifications: new Map(),
};
// Dedupe by area + en + sw
const dedupeMap = new Map();

function registerPair(area, group, enText, swText) {
  const dedupeKey = `${area}::${enText}::${swText}`;
  if (dedupeMap.has(dedupeKey)) return dedupeMap.get(dedupeKey);

  const reg = areaRegistries[area];
  const baseSlug = `${area}.${group}.${slugifyKey(enText)}`;
  let key = baseSlug;
  let counter = 2;
  while (reg.has(key)) {
    key = `${baseSlug}${counter++}`;
  }
  reg.set(key, { en: enText, sw: swText });
  dedupeMap.set(dedupeKey, key);
  return key;
}

const files = TARGET_DIRS.flatMap((d) => walk(path.join(REPO_ROOT, d)));
let totalReplaced = 0;
let modifiedFileCount = 0;

for (const absPath of files) {
  const relPath = path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
  const sourceText = fs.readFileSync(absPath, 'utf8');
  const sf = ts.createSourceFile(absPath, sourceText, ts.ScriptTarget.Latest, true, absPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  const area = classifyArea(relPath);
  const group = classifyGroup(relPath);
  const edits = [];

  function visit(node) {
    if (ts.isConditionalExpression(node)) {
      const condInfo = parseLangCondition(node.condition, sourceText);
      if (condInfo) {
        const truePart = extractStringOrTemplate(node.whenTrue, sourceText);
        const falsePart = extractStringOrTemplate(node.whenFalse, sourceText);
        if (truePart && falsePart) {
          // Ensure template expressions match in count and order (or simple swap if same single expr)
          const swPart = condInfo.isSwFirst ? truePart : falsePart;
          const enPart = condInfo.isSwFirst ? falsePart : truePart;

          let compatible = swPart.exprs.length === enPart.exprs.length;
          if (compatible && swPart.exprs.length > 0) {
            // Map expressions by exact source string so order differences between SW and EN still work!
            const uniqueExprs = [];
            const remap = (part) => {
              let out = part.text;
              // Replace from highest index down to avoid collisions
              const mappedIndices = part.exprs.map((expr) => {
                let idx = uniqueExprs.indexOf(expr);
                if (idx === -1) {
                  idx = uniqueExprs.length;
                  uniqueExprs.push(expr);
                }
                return idx;
              });
              // Temporary placeholders to avoid collisions
              part.exprs.forEach((_, i) => {
                out = out.replace(`{v${i}}`, `__TMP_V_${mappedIndices[i]}__`);
              });
              out = out.replace(/__TMP_V_(\d+)__/g, '{v$1}');
              return out;
            };
            const swMapped = remap(swPart);
            const enMapped = remap(enPart);

            const key = registerPair(area, group, enMapped, swMapped);
            const paramsObj = `{ ${uniqueExprs.map((e, i) => `v${i}: ${e}`).join(', ')} }`;
            const replacement = `translate(${JSON.stringify(key)}, ${condInfo.langExpr}, ${paramsObj})`;
            edits.push({ start: node.getStart(), end: node.getEnd(), text: replacement });
            totalReplaced++;
            return; // Do not descend into replaced ternary
          } else if (compatible && swPart.exprs.length === 0) {
            const key = registerPair(area, group, enPart.text, swPart.text);
            const replacement = `translate(${JSON.stringify(key)}, ${condInfo.langExpr})`;
            edits.push({ start: node.getStart(), end: node.getEnd(), text: replacement });
            totalReplaced++;
            return;
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);

  if (edits.length > 0) {
    // Sort edits descending so offsets stay valid
    edits.sort((a, b) => b.start - a.start);
    let nextText = sourceText;
    for (const e of edits) {
      nextText = nextText.slice(0, e.start) + e.text + nextText.slice(e.end);
    }

    // Add import { translate } from '<rel>/i18n/translate' if not already imported
    if (!/\bimport\s+\{[^}]*\btranslate\b[^}]*\}/.test(nextText)) {
      const i18nRel = path
        .relative(path.dirname(absPath), path.join(REPO_ROOT, 'i18n', 'translate'))
        .replace(/\\/g, '/');
      const importPath = i18nRel.startsWith('.') ? i18nRel : `./${i18nRel}`;
      const importStmt = `import { translate } from '${importPath}';\n`;
      // Insert after last top-level import or at top
      const importMatches = [...nextText.matchAll(/^import\s+[\s\S]*?;\r?\n/gm)];
      if (importMatches.length > 0) {
        const last = importMatches[importMatches.length - 1];
        const insertAt = last.index + last[0].length;
        nextText = nextText.slice(0, insertAt) + importStmt + nextText.slice(insertAt);
      } else {
        nextText = importStmt + nextText;
      }
    }

    fs.writeFileSync(absPath, nextText, 'utf8');
    modifiedFileCount++;
  }
}

// Emit chunked area files (< 400 lines each) under i18n/areas/
const areasDir = path.join(REPO_ROOT, 'i18n', 'areas');
fs.mkdirSync(areasDir, { recursive: true });

const allEnImports = [];
const allSwImports = [];
const allEnSpreads = [];
const allSwSpreads = [];

for (const [area, reg] of Object.entries(areaRegistries)) {
  const entries = Array.from(reg.entries());
  const chunks = [];
  for (let i = 0; i < entries.length; i += MAX_KEYS_PER_FILE) {
    chunks.push(entries.slice(i, i + MAX_KEYS_PER_FILE));
  }
  if (chunks.length === 0) chunks.push([]);

  chunks.forEach((chunk, idx) => {
    const suffix = chunks.length === 1 ? '' : `.part${idx + 1}`;
    const varBase = `${area.toUpperCase()}${chunks.length === 1 ? '' : `_PART${idx + 1}`}`;
    const enFile = `${area}${suffix}.en.ts`;
    const swFile = `${area}${suffix}.sw.ts`;

    const enLines = [
      `export const ${varBase}_EN: Record<string, string> = {`,
      ...chunk.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v.en)},`),
      `};`,
      '',
    ];
    const swLines = [
      `export const ${varBase}_SW: Record<string, string> = {`,
      ...chunk.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v.sw)},`),
      `};`,
      '',
    ];

    fs.writeFileSync(path.join(areasDir, enFile), enLines.join('\n'), 'utf8');
    fs.writeFileSync(path.join(areasDir, swFile), swLines.join('\n'), 'utf8');

    allEnImports.push(`import { ${varBase}_EN } from './areas/${enFile.replace(/\.ts$/, '')}';`);
    allSwImports.push(`import { ${varBase}_SW } from './areas/${swFile.replace(/\.ts$/, '')}';`);
    allEnSpreads.push(`  ...${varBase}_EN,`);
    allSwSpreads.push(`  ...${varBase}_SW,`);
  });
}

const translateHelper = `${allEnImports.join('\n')}
${allSwImports.join('\n')}

export const AREA_TRANSLATIONS_EN: Record<string, string> = {
${allEnSpreads.join('\n')}
};

export const AREA_TRANSLATIONS_SW: Record<string, string> = {
${allSwSpreads.join('\n')}
};

export function translate(
  key: string,
  lang: 'en' | 'sw' | string = 'en',
  params?: Record<string, string | number | null | undefined>
): string {
  const dict = lang === 'sw' ? AREA_TRANSLATIONS_SW : AREA_TRANSLATIONS_EN;
  let text = dict[key] ?? AREA_TRANSLATIONS_EN[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.split(\`{\${k}}\`).join(v == null ? '' : String(v));
    }
  }
  return text;
}
`;

fs.writeFileSync(path.join(REPO_ROOT, 'i18n', 'translate.ts'), translateHelper, 'utf8');

console.log(`✅ Extracted ${totalReplaced} inline language ternaries across ${modifiedFileCount} files.`);
for (const [area, reg] of Object.entries(areaRegistries)) {
  console.log(`   ${area}: ${reg.size} keys`);
}
