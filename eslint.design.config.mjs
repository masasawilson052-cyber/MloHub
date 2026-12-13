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
    },
  },
  {
    files: ['app/+html.tsx', 'app/dev/**/*.{ts,tsx}'],
    rules: {
      'mlohub-design/no-literal-jsx-text': 'off',
    },
  },
];
