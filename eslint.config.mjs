import tsParser from '@typescript-eslint/parser';

export default [
  {
    files: [
      'app/restaurant-portal/**/*.{ts,tsx}',
      'components/restaurant/**/*.{ts,tsx}',
      'hooks/restaurant/**/*.{ts,tsx}',
    ],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Alert',
          property: 'alert',
          message:
            'Do not use Alert.alert in restaurant portal code. Use useToast(), ConfirmSheet, or inline errors instead.',
        },
      ],
    },
  },
];
