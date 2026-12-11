import tsParser from '@typescript-eslint/parser';

export default [
  {
    files: [
      'app/restaurant-portal/**/*.{ts,tsx}',
      'components/restaurant/**/*.{ts,tsx}',
      'hooks/restaurant/**/*.{ts,tsx}',
      'components/restaurant-signup/**/*.{ts,tsx}',
      'app/auth/register-restaurant.tsx',
      'app/partner/**/*.{ts,tsx}',
      'hooks/useRestaurantSignupFlow.ts',
      'components/admin/ApplicationDetail.tsx',
      'components/admin/ApplicationsQueue.tsx',
      'components/admin/application-review/**/*.{ts,tsx}',
      'components/admin/launch-review/**/*.{ts,tsx}',
      'components/admin/NewRestaurantsCohortPanel.tsx',
      'components/admin/live-ops/**/*.{ts,tsx}',
      'components/admin/OrdersMonitor.tsx',
      'components/admin/money-control/**/*.{ts,tsx}',
      'components/orders/RefundTimelineCard.tsx',
      'components/admin/SettlementsPayoutsCenter.tsx',
      'components/admin/settlements/**/*.{ts,tsx}',
      'components/admin/AdminRestaurantHealthPanel.tsx',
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
