/**
 * Custom ESLint plugin enforcing design foundation rules across
 * app/, components/, and hooks/:
 *   1. mlohub-design/no-hex-color          — no hex colours outside theme/
 *   2. mlohub-design/no-numeric-fontsize   — no numeric fontSize outside theme/
 *   3. mlohub-design/no-emoji-jsx          — no emoji or symbol characters (★ ✓ ✕ ○) anywhere in strings/JSX
 *   4. mlohub-design/no-language-ternary   — no `language === 'sw'` ternaries (use t())
 *   5. mlohub-design/touchable-a11y        — touchables need accessibilityLabel or visible text
 *   6. mlohub-design/no-literal-jsx-text   — no literal letters inside JSXText (allow numbers/punctuation)
 */

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const EMOJI_OR_SYMBOL_RE = /[★✓✕○]|\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const LETTER_RE = /\p{L}/u;

function hasVisibleTextChild(node) {
  if (!node || !Array.isArray(node.children)) return false;
  for (const child of node.children) {
    if (child.type === 'JSXText' && child.value.trim().length > 0) return true;
    if (child.type === 'JSXExpressionContainer') return true;
    if (child.type === 'JSXElement') {
      const name = child.openingElement?.name?.name;
      if (name === 'Text' || name === 'Animated.Text') return true;
      if (hasVisibleTextChild(child)) return true;
    }
  }
  return false;
}

export default {
  meta: {
    name: 'eslint-plugin-mlohub-design',
    version: '1.1.0',
  },
  rules: {
    'no-hex-color': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          Literal(node) {
            if (typeof node.value === 'string' && HEX_COLOR_RE.test(node.value.trim())) {
              context.report({
                node,
                message: `Hard-coded hex colour "${node.value}" is forbidden outside theme/. Use theme tokens (useTheme / useThemedStyles).`,
              });
            }
          },
        };
      },
    },

    'no-numeric-fontsize': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          Property(node) {
            const keyName =
              node.key?.type === 'Identifier'
                ? node.key.name
                : node.key?.type === 'Literal'
                ? String(node.key.value)
                : '';
            if (
              keyName === 'fontSize' &&
              node.value?.type === 'Literal' &&
              typeof node.value.value === 'number'
            ) {
              context.report({
                node,
                message: `Numeric fontSize (${node.value.value}) is forbidden outside theme/. Use Typography tokens.`,
              });
            }
          },
        };
      },
    },

    'no-emoji-jsx': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        function check(node, text) {
          if (typeof text === 'string' && EMOJI_OR_SYMBOL_RE.test(text)) {
            context.report({
              node,
              message:
                'Emoji and symbol characters (★ ✓ ✕ ○) are forbidden in UI code. Use <Icon name="..." /> or Ionicons instead.',
            });
          }
        }
        return {
          JSXText(node) {
            check(node, node.value);
          },
          Literal(node) {
            if (typeof node.value === 'string') check(node, node.value);
          },
          TemplateElement(node) {
            check(node, node.value?.raw);
          },
        };
      },
    },

    'no-literal-jsx-text': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          JSXText(node) {
            const parentType = node.parent?.type;
            if (parentType !== 'JSXElement' && parentType !== 'JSXFragment') return;
            const trimmed = (node.value || '').trim();
            if (trimmed && LETTER_RE.test(trimmed)) {
              context.report({
                node,
                message: `Hard-coded JSX text "${trimmed.slice(0, 48)}" is forbidden. Use t() or translate() with i18n keys instead.`,
              });
            }
          },
        };
      },
    },

    'no-language-ternary': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          ConditionalExpression(node) {
            const test = node.test;
            if (test?.type !== 'BinaryExpression') return;
            if (test.operator !== '===' && test.operator !== '!==') return;
            const leftIsLang = test.left?.type === 'Identifier' && test.left.name === 'language';
            const rightIsSw =
              test.right?.type === 'Literal' && (test.right.value === 'sw' || test.right.value === 'en');
            const rightIsLang = test.right?.type === 'Identifier' && test.right.name === 'language';
            const leftIsSw =
              test.left?.type === 'Literal' && (test.left.value === 'sw' || test.left.value === 'en');
            if ((leftIsLang && rightIsSw) || (rightIsLang && leftIsSw)) {
              const cVal = node.consequent?.type === 'Literal' ? node.consequent.value : null;
              const aVal = node.alternate?.type === 'Literal' ? node.alternate.value : null;
              if ((cVal === 'en' && aVal === 'sw') || (cVal === 'sw' && aVal === 'en')) {
                return;
              }
              context.report({
                node,
                message: "Avoid inline `language === 'sw'` ternaries. Use t('...') with i18n keys instead.",
              });
            }
          },
        };
      },
    },

    'touchable-a11y': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          JSXElement(node) {
            const tag = node.openingElement?.name?.name;
            if (tag !== 'TouchableOpacity' && tag !== 'Pressable') return;
            const attrs = node.openingElement.attributes || [];
            const hasA11yLabel = attrs.some(
              (a) => a.type === 'JSXAttribute' && a.name?.name === 'accessibilityLabel'
            );
            if (!hasA11yLabel && !hasVisibleTextChild(node)) {
              context.report({
                node: node.openingElement,
                message: `<${tag}> without visible text must provide an accessibilityLabel.`,
              });
            }
          },
        };
      },
    },

    'no-ui-lit-key': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        function check(node, val) {
          if (typeof val === 'string' && val.includes('ui.lit.')) {
            context.report({
              node,
              message: `Generated key "${val}" is forbidden. Use a meaningful semantic i18n key with placeholders.`,
            });
          }
        }
        return {
          Literal(node) {
            if (typeof node.value === 'string') check(node, node.value);
          },
          TemplateElement(node) {
            check(node, node.value?.raw);
          },
        };
      },
    },

    'no-to-locale': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        const filename = String(context.filename || context.getFilename?.() || '').replace(/\\/g, '/');
        if (filename.includes('utils/format')) return {};
        return {
          CallExpression(node) {
            if (
              node.callee?.type === 'MemberExpression' &&
              node.callee.property?.type === 'Identifier' &&
              /^(toLocaleString|toLocaleDateString|toLocaleTimeString)$/.test(node.callee.property.name)
            ) {
              context.report({
                node,
                message: `Avoid .${node.callee.property.name}(). Use formatMoney / formatNumber / formatDateTime / formatDateOnly / formatTimeOnly from utils/format.`,
              });
            }
          },
        };
      },
    },

    'no-concat-translate': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        function isTranslateCall(n) {
          if (!n || n.type !== 'CallExpression') return false;
          const name = n.callee?.type === 'Identifier' ? n.callee.name : '';
          return name === 't' || name === 'translate';
        }
        function isInsideJsx(node) {
          let cur = node.parent;
          while (cur) {
            if (cur.type === 'JSXExpressionContainer') return true;
            cur = cur.parent;
          }
          return false;
        }
        return {
          BinaryExpression(node) {
            if (node.operator !== '+' || !isInsideJsx(node)) return;
            if (isTranslateCall(node.left) || isTranslateCall(node.right)) {
              context.report({
                node,
                message: 'Do not concatenate t()/translate() with "+" inside JSX. Use a whole-sentence key with {placeholder} interpolation.',
              });
            }
          },
          TemplateLiteral(node) {
            if (!isInsideJsx(node)) return;
            const hasTranslateExpr = node.expressions.some((e) => isTranslateCall(e));
            const hasNonTrivialText = node.quasis.some((q) => /[A-Za-z0-9]/.test(q.value?.raw || ''));
            if (hasTranslateExpr && hasNonTrivialText) {
              context.report({
                node,
                message: 'Do not mix t()/translate() with literal text inside a JSX template literal. Use a whole-sentence key with {placeholder} interpolation.',
              });
            }
          },
        };
      },
    },
  },
};
