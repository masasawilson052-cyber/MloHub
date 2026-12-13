import tsParser from '@typescript-eslint/parser';
import designPlugin from './eslint-plugin-mlohub-design.mjs';

export default [
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'hooks/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      'mlohub-design': designPlugin,
    },
    rules: {
      'mlohub-design/no-hex-color': 'error',
      'mlohub-design/no-numeric-fontsize': 'error',
      'mlohub-design/no-emoji-jsx': 'error',
      'mlohub-design/no-language-ternary': 'error',
      'mlohub-design/touchable-a11y': 'error',
      'mlohub-design/no-literal-jsx-text': 'error',
      'mlohub-design/no-ui-lit-key': 'error',
      'mlohub-design/no-to-locale': 'error',
      'mlohub-design/no-concat-translate': 'error',
    },
  },
  {
    files: ['services/**/*.{ts,tsx}', 'repositories/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}', 'utils/**/*.{ts,tsx}'],
    ignores: ['utils/format.ts', 'utils/formatters.ts'],
    linterOptions: {
      noInlineConfig: true,
    },
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      'mlohub-design': designPlugin,
    },
    rules: {
      'mlohub-design/no-to-locale': 'error',
    },
  },
  {
    files: ['app/+html.tsx', 'app/dev/**/*.{ts,tsx}'],
    rules: {
      'mlohub-design/no-literal-jsx-text': 'off',
    },
  },
];
