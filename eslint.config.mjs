import tsParser from '@typescript-eslint/parser';

export default [
  {
    files: [
      'app/**/*.{ts,tsx}',
      'components/**/*.{ts,tsx}',
      'hooks/**/*.{ts,tsx}',
      'context/**/*.{ts,tsx}',
      'services/**/*.{ts,tsx}',
      'repositories/**/*.{ts,tsx}',
      'utils/**/*.{ts,tsx}',
      'lib/**/*.{ts,tsx}',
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
      'no-console': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: [
      'app/restaurant-portal/**/*.{ts,tsx}',
      'components/restaurant/**/*.{ts,tsx}',
      'hooks/restaurant/**/*.{ts,tsx}',
      'components/restaurant-signup/**/*.{ts,tsx}',
      'app/auth/register-restaurant.tsx',
      'app/partner/**/*.{ts,tsx}',
      'hooks/useRestaurantSignupFlow.ts',
      'app/admin/**/*.{ts,tsx}',
      'components/admin/**/*.{ts,tsx}',
      'hooks/admin/**/*.{ts,tsx}',
      'components/orders/RefundTimelineCard.tsx',
      'components/common/PlatformBanner.tsx',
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
            'Do not use Alert.alert in restaurant portal or admin code. Use useToast(), ConfirmSheet, or inline errors instead.',
        },
      ],
    },
  },
];
