import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const ROOT = process.cwd();

function isRestaurantFile(relPath) {
  const n = relPath.replace(/\\/g, '/');
  return (
    n.startsWith('app/restaurant-portal/') ||
    n.startsWith('components/restaurant/') ||
    n.startsWith('hooks/restaurant/') ||
    n.startsWith('components/restaurant-signup/') ||
    n.startsWith('app/partner/') ||
    n === 'app/auth/register-restaurant.tsx' ||
    n === 'hooks/useRestaurantSignupFlow.ts'
  );
}

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx)$/.test(e.name)) {
      const rel = path.relative(ROOT, p).replace(/\\/g, '/');
      if (isRestaurantFile(rel)) acc.push({ abs: p, rel });
    }
  }
  return acc;
}

function relImport(fromFileAbs, targetFromRoot) {
  const rel = path.relative(path.dirname(fromFileAbs), path.join(ROOT, targetFromRoot)).replace(/\\/g, '/');
  return rel.startsWith('.') ? rel : './' + rel;
}

function mapFontSizeToToken(n) {
  if (n <= 12) return 'Typography.caption.fontSize';
  if (n <= 14) return 'Typography.bodySmall.fontSize';
  if (n <= 16) return 'Typography.body.fontSize';
  if (n <= 20) return 'Typography.heading.fontSize';
  if (n <= 26) return 'Typography.title.fontSize';
  return 'Typography.display.fontSize';
}

function mapHexToToken(hex, objName = 'Colors') {
  const h = hex.trim().toLowerCase();
  if (h === '#fff' || h === '#ffffff' || h === '#fafafa' || h === '#f9fafb' || h === '#f8fafc') return `${objName}.white`;
  if (h === '#000' || h === '#000000') return `${objName}.black`;
  if (h === '#111' || h === '#111827' || h === '#0f172a' || h === '#1e293b' || h === '#1f2937' || h === '#1c1917' || h === '#222' || h === '#333') return `${objName}.textPrimary`;
  if (h === '#4b5563' || h === '#374151' || h === '#475569' || h === '#555' || h === '#57534e' || h === '#64748b' || h === '#6b7280') return `${objName}.textSecondary`;
  if (h === '#9ca3af' || h === '#94a3b8' || h === '#78716c' || h === '#a8a29e' || h === '#888' || h === '#999') return `${objName}.textMuted`;
  if (h === '#e5e7eb' || h === '#e2e8f0' || h === '#d1d5db' || h === '#cbd5e1' || h === '#e7e5e4' || h === '#ddd' || h === '#ccc') return `${objName}.border`;
  if (h === '#f3f4f6' || h === '#f1f5f9' || h === '#f5f5f4' || h === '#eee' || h === '#f0f0f0') return objName === 'Colors' ? 'Colors.borderLight' : `${objName}.surfaceInteractive`;
  if (h === '#ff5a1f' || h === '#f97316' || h === '#ea580c' || h === '#e85d04' || h === '#ff6b35' || h === '#d9480f' || h === '#c2410c') return `${objName}.primary`;
  if (h === '#fff7ed' || h === '#ffedd5' || h === '#fed7aa' || h === '#fff1eb' || h === '#fef2ee') return objName === 'Colors' ? 'Colors.primaryMuted' : `${objName}.primarySoft`;
  if (h === '#16a34a' || h === '#15803d' || h === '#22c55e' || h === '#10b981' || h === '#059669' || h === '#047857' || h === '#25d366' || h === '#166534') return `${objName}.success`;
  if (h === '#dcfce7' || h === '#f0fdf4' || h === '#d1fae5' || h === '#ecfdf5' || h === '#bbf7d0') return objName === 'Colors' ? 'Colors.successLight' : `${objName}.successSoft`;
  if (h === '#dc2626' || h === '#ef4444' || h === '#b91c1c' || h === '#991b1b' || h === '#e11d48' || h === '#be123c' || h === '#e60000' || h === '#d32f2f') return `${objName}.error`;
  if (h === '#fee2e2' || h === '#fef2f2' || h === '#fecaca' || h === '#ffe4e6') return objName === 'Colors' ? 'Colors.errorLight' : `${objName}.dangerSoft`;
  if (h === '#f59e0b' || h === '#d97706' || h === '#b45309' || h === '#eab308' || h === '#ca8a04' || h === '#92400e' || h === '#fbbf24' || h === '#facc15') return `${objName}.warning`;
  if (h === '#fef3c7' || h === '#fffbeb' || h === '#fef9c3' || h === '#fde68a') return objName === 'Colors' ? 'Colors.warningLight' : `${objName}.warningSoft`;
  if (h === '#2563eb' || h === '#3b82f6' || h === '#1d4ed8' || h === '#0284c7' || h === '#0369a1' || h === '#0ea5e9' || h === '#4f46e5' || h === '#6366f1' || h === '#7c3aed' || h === '#0066b2' || h === '#007aff') return `${objName}.info`;
  if (h === '#dbeafe' || h === '#eff6ff' || h === '#e0f2fe' || h === '#eef2ff' || h === '#bfdbfe' || h === '#f3e8ff') return objName === 'Colors' ? 'Colors.infoLight' : `${objName}.infoSoft`;
  const clean = h.slice(1);
  if (clean.length === 3 || clean.length === 6) {
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (lum > 0.88) return objName === 'Colors' ? 'Colors.borderLight' : `${objName}.surfaceInteractive`;
    if (lum > 0.65) return `${objName}.border`;
    if (lum > 0.4) return `${objName}.textMuted`;
    return `${objName}.textPrimary`;
  }
  return `${objName}.border`;
}

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;

function hasVisibleTextChild(jsxEl) {
  if (!jsxEl || !jsxEl.children) return false;
  for (const child of jsxEl.children) {
    if (ts.isJsxText(child) && child.getText().trim().length > 0) return true;
    if (ts.isJsxExpression(child)) return true;
    if (ts.isJsxElement(child)) {
      const tag = child.openingElement.tagName.getText();
      if (tag === 'Text' || tag === 'Animated.Text') return true;
      if (hasVisibleTextChild(child)) return true;
    }
  }
  return false;
}

const files = [
  ...walk(path.join(ROOT, 'app')),
  ...walk(path.join(ROOT, 'components')),
  ...walk(path.join(ROOT, 'hooks')),
];

let stats = { filesChanged: 0, letColorsMigrated: 0, fontSizesReplaced: 0, hexReplaced: 0, a11yAdded: 0, emojiStripped: 0, ternariesReplaced: 0 };

for (const { abs } of files) {
  let src = fs.readFileSync(abs, 'utf8');
  const orig = src;
  let needUseThemedStyles = false;
  let needTypography = false;
  let needColors = false;
  let needPickLocalized = false;

  // 1. Migrate let colors -> useThemedStyles
  if (/^\s*let\s+colors(?:\s*:\s*ThemeColors)?\s*=\s*lightColors\s*;/m.test(src)) {
    src = src.replace(/\r?\n?\s*let\s+colors(?:\s*:\s*ThemeColors)?\s*=\s*lightColors\s*;/g, '');
    src = src.replace(/\r?\n?\s*let\s+styles\s*=\s*createStyles\(lightColors\)\s*;/g, '');
    src = src.replace(
      /const\s*\{\s*colors\s*:\s*_tc[^}]*\}\s*=\s*useTheme\(\);\s*colors\s*=\s*_tc;(?:\s*styles\s*=\s*createStyles\(colors\);)?/g,
      () => {
        if (/\bcreateStyles\b/.test(src)) {
          needUseThemedStyles = true;
          return 'const { colors } = useTheme();\n  const styles = useThemedStyles(createStyles);';
        }
        return 'const { colors } = useTheme();';
      }
    );
    // Avoid duplicate const styles if one already existed below
    src = src.replace(/(const styles = useThemedStyles\(createStyles\);)\r?\n\s*const styles = [^\r\n]+;/g, '$1');
    stats.letColorsMigrated++;
  }

  // 2. AST pass
  const sf = ts.createSourceFile(abs, src, ts.ScriptTarget.Latest, true, abs.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits = [];

  function isInsideColorsScope(node) {
    let cur = node.parent;
    while (cur) {
      if (ts.isFunctionDeclaration(cur) || ts.isArrowFunction(cur) || ts.isFunctionExpression(cur)) {
        if (/\bcolors\b/.test(cur.getText(sf).slice(0, 450))) return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  function visit(node) {
    // 2a. Numeric fontSize
    if (ts.isPropertyAssignment(node)) {
      const name = ts.isIdentifier(node.name) ? node.name.text : ts.isStringLiteral(node.name) ? node.name.text : '';
      if (name === 'fontSize' && ts.isNumericLiteral(node.initializer)) {
        edits.push({ start: node.initializer.getStart(sf), end: node.initializer.getEnd(), text: mapFontSizeToToken(Number(node.initializer.text)) });
        needTypography = true;
        stats.fontSizesReplaced++;
        return;
      }
    }

    // 2b. Hex colors
    if (ts.isStringLiteral(node) && HEX_RE.test(node.text.trim())) {
      if (!ts.isImportDeclaration(node.parent) && !ts.isLiteralTypeNode(node.parent)) {
        const inScope = isInsideColorsScope(node);
        const tokenExpr = mapHexToToken(node.text, inScope ? 'colors' : 'Colors');
        if (!inScope) needColors = true;
        if (ts.isJsxAttribute(node.parent)) {
          edits.push({ start: node.getStart(sf), end: node.getEnd(), text: `{${tokenExpr}}` });
        } else {
          edits.push({ start: node.getStart(sf), end: node.getEnd(), text: tokenExpr });
        }
        stats.hexReplaced++;
        return;
      }
    }

    // 2c. Emoji in JSXText
    if (ts.isJsxText(node) && EMOJI_RE.test(node.getText(sf))) {
      edits.push({ start: node.getStart(sf), end: node.getEnd(), text: node.getText(sf).replace(EMOJI_RE, '').replace(/\uFE0F/g, '') });
      stats.emojiStripped++;
      return;
    }

    // 2d. Data-field language === 'sw' ternaries
    if (ts.isConditionalExpression(node) && ts.isBinaryExpression(node.condition)) {
      const op = node.condition.operatorToken.kind;
      const isEq = op === ts.SyntaxKind.EqualsEqualsEqualsToken;
      const isNeq = op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
      if (isEq || isNeq) {
        const l = node.condition.left.getText(sf);
        const r = node.condition.right.getText(sf);
        const isLangSw = (l === 'language' && r === "'sw'") || (r === 'language' && l === "'sw'");
        const isLangEn = (l === 'language' && r === "'en'") || (r === 'language' && l === "'en'");
        if (isLangSw || isLangEn) {
          const cText = node.whenTrue.getText(sf);
          const aText = node.whenFalse.getText(sf);
          if (!((cText === "'en'" && aText === "'sw'") || (cText === "'sw'" && aText === "'en'"))) {
            const swFirst = (isLangSw && isEq) || (isLangEn && isNeq);
            const enExpr = swFirst ? aText : cText;
            const swExpr = swFirst ? cText : aText;
            edits.push({ start: node.getStart(sf), end: node.getEnd(), text: `pickLocalized(language, ${enExpr}, ${swExpr})` });
            needPickLocalized = true;
            stats.ternariesReplaced++;
            return;
          }
        }
      }
    }

    // 2e. TouchableOpacity / Pressable a11y
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText(sf);
      if (tag === 'TouchableOpacity' || tag === 'Pressable') {
        const attrs = node.openingElement.attributes.properties;
        const hasLabel = attrs.some((a) => ts.isJsxAttribute(a) && a.name.getText(sf) === 'accessibilityLabel');
        if (!hasLabel && !hasVisibleTextChild(node)) {
          const pos = node.openingElement.tagName.getEnd();
          edits.push({ start: pos, end: pos, text: ' accessibilityLabel="Action"' });
          stats.a11yAdded++;
        }
      }
    }

    ts.forEachChild(node, visit);
  }
  visit(sf);

  if (edits.length > 0) {
    edits.sort((a, b) => b.start - a.start);
    let lastStart = Infinity;
    for (const e of edits) {
      if (e.end <= lastStart) {
        src = src.slice(0, e.start) + e.text + src.slice(e.end);
        lastStart = e.start;
      }
    }
  }

  const importLines = src.split('\n').filter((l) => l.startsWith('import ')).join('\n');
  const adds = [];
  if (needUseThemedStyles && !/\buseThemedStyles\b/.test(importLines)) {
    adds.push(`import { useThemedStyles } from '${relImport(abs, 'hooks/useThemedStyles')}';`);
  }
  if (needTypography && !/\bTypography\b/.test(importLines)) {
    adds.push(`import { Typography } from '${relImport(abs, 'theme/typography')}';`);
  }
  if (needColors && !/\bColors\b/.test(importLines)) {
    adds.push(`import { Colors } from '${relImport(abs, 'theme/colors')}';`);
  }
  if (needPickLocalized && !/\bpickLocalized\b/.test(importLines)) {
    adds.push(`import { pickLocalized } from '${relImport(abs, 'i18n/translate')}';`);
  }
  if (adds.length > 0) src = adds.join('\n') + '\n' + src;

  if (src !== orig) {
    fs.writeFileSync(abs, src, 'utf8');
    stats.filesChanged++;
  }
}

console.log(JSON.stringify(stats, null, 2));
