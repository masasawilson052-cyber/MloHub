/**
 * Fails if any file in app/, components/, or hooks/ contains an inline
 * language ternary with string/template literal branches (Prompt P2-2).
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const REPO_ROOT = process.cwd();
const TARGET_DIRS = ['app', 'components', 'hooks'];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(abs);
  }
  return out;
}

function unwrap(n) {
  while (ts.isParenthesizedExpression(n)) n = n.expression;
  return n;
}

function isStringish(n) {
  const u = unwrap(n);
  return ts.isStringLiteral(u) || ts.isNoSubstitutionTemplateLiteral(u) || ts.isTemplateExpression(u);
}

function isLangPassThrough(node) {
  const t = unwrap(node.whenTrue);
  const f = unwrap(node.whenFalse);
  if (ts.isStringLiteral(t) && ts.isStringLiteral(f)) {
    const pair = [t.text, f.text].sort().join(',');
    if (pair === 'en,sw' || pair === 'EN,SW') return true;
  }
  return false;
}

function isLangCond(node) {
  const c = unwrap(node);
  if (ts.isIdentifier(c) && (c.text === 'isSw' || c.text === 'isSwahili')) return true;
  if (ts.isBinaryExpression(c)) {
    const op = c.operatorToken.kind;
    if (
      op !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
      op !== ts.SyntaxKind.EqualsEqualsToken &&
      op !== ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      op !== ts.SyntaxKind.ExclamationEqualsToken
    ) {
      return false;
    }
    const l = unwrap(c.left);
    const r = unwrap(c.right);
    const isId = (x) =>
      (ts.isIdentifier(x) && ['language', 'lang', 'checkoutLang', 'currentLanguage'].includes(x.text)) ||
      (ts.isPropertyAccessExpression(x) && ['language', 'lang'].includes(x.name.text));
    const isLit = (x) => ts.isStringLiteral(x) && (x.text === 'sw' || x.text === 'en');
    return (isId(l) && isLit(r)) || (isId(r) && isLit(l));
  }
  return false;
}

const hits = [];
for (const abs of TARGET_DIRS.flatMap((d) => walk(path.join(REPO_ROOT, d)))) {
  const rel = path.relative(REPO_ROOT, abs).replace(/\\/g, '/');
  const src = fs.readFileSync(abs, 'utf8');
  const sf = ts.createSourceFile(abs, src, ts.ScriptTarget.Latest, true, abs.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  function visit(node) {
    if (ts.isConditionalExpression(node) && isLangCond(node.condition)) {
      if (isStringish(node.whenTrue) && isStringish(node.whenFalse) && !isLangPassThrough(node)) {
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
        hits.push(`${rel}:${line + 1}: ${src.slice(node.getStart(), node.getEnd()).replace(/\s+/g, ' ').slice(0, 90)}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

if (hits.length > 0) {
  console.error(`❌ Found ${hits.length} remaining inline language ternaries:`);
  console.error(hits.slice(0, 30).join('\n'));
  process.exit(1);
}

console.log('✅ Zero inline language ternaries remain across app/, components/, and hooks/.');
