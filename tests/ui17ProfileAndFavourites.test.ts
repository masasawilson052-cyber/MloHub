import * as fs from 'fs';
import * as path from 'path';
import { createOptimisticFavouriteToggler } from '../components/favourites/favouriteToggleLogic';
import {
  buildAddressesSummary,
  buildFavouritesSummary,
  buildNotificationSummary,
  buildPaymentNumbersSummary,
  formatMaskedPhone,
  formatPaymentMethodName,
  getInitials,
  mapDeletionPreview,
  normalizeTzMsisdn,
} from '../components/profile/profileHelpers';
import { PROFILE_UI17_EN } from '../i18n/profileUi17.en';
import { PROFILE_UI17_SW } from '../i18n/profileUi17.sw';

const t = (k: string, vars?: Record<string, string | number>) => {
  let out = PROFILE_UI17_EN[k] || k;
  if (vars) {
    for (const [vk, vv] of Object.entries(vars)) {
      out = out.replace(`{{${vk}}}`, String(vv));
    }
  }
  return out;
};

export async function runUi17ProfileAndFavouritesTests(): Promise<{ passed: number; failed: number }> {
  console.log('\n=== UI-17: Profile & Favourites Redesign Suite ===');
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ FAIL: ${label}`);
    }
  };

  // 1. i18n parity
  const enKeys = Object.keys(PROFILE_UI17_EN).sort();
  const swKeys = Object.keys(PROFILE_UI17_SW).sort();
  assert(
    enKeys.length === swKeys.length && enKeys.every((k, i) => k === swKeys[i]),
    `PROFILE_UI17_EN and PROFILE_UI17_SW have exact parity (${enKeys.length} keys)`
  );

  // 2. Live summaries & masking helpers
  assert(getInitials('Neema Juma') === 'NJ', 'getInitials computes 2-letter initials');
  assert(formatMaskedPhone('+255754123321').includes('••• 321'), 'formatMaskedPhone masks middle digits');
  assert(normalizeTzMsisdn('0754123321') === '+255754123321', 'normalizeTzMsisdn normalizes 07xx to +255');
  assert(normalizeTzMsisdn('12345') === null, 'normalizeTzMsisdn rejects invalid numbers');
  assert(formatPaymentMethodName('MIXX_BY_YAS') === 'Mixx by Yas', 'formatPaymentMethodName formats Mixx by Yas');

  assert(
    buildFavouritesSummary(4, 6, t) === '4 restaurants, 6 dishes',
    'buildFavouritesSummary formats live restaurant + dish counts'
  );
  assert(
    buildAddressesSummary(
      [
        { id: '1', label: 'Home', addressLine: 'Sinza', isDefault: true } as any,
        { id: '2', label: 'Work', addressLine: 'Posta', isDefault: false } as any,
      ],
      t
    ) === 'Home, Work',
    'buildAddressesSummary joins saved address labels'
  );
  assert(
    buildPaymentNumbersSummary(
      [{ id: '1', method: 'M_PESA', msisdn: '+255754123321', masked: '••• 321', isDefault: true, createdAt: '' }],
      t
    ) === 'M-Pesa ••• 321 is your default',
    'buildPaymentNumbersSummary formats default payment number'
  );
  assert(
    buildNotificationSummary(true, false, t) === 'Order updates on · Offers off',
    'buildNotificationSummary formats order/offer toggle summary'
  );

  // 3. Deletion preview mapping
  const blockedPreview = mapDeletionPreview({
    active_orders_count: 1,
    pending_payments_count: 0,
    refunds_in_progress_count: 1,
    refunds_total_tzs: 9500,
  });
  assert(blockedPreview.blocked === true && blockedPreview.refundsTotalTzs === 9500, 'mapDeletionPreview marks blocked on active orders');

  // 4. Optimistic favourite toggle (save, rollback on FAVOURITE_LIMIT, guest sign-in)
  let savedSet = new Set<string>();
  let toasts: string[] = [];
  const toggler = createOptimisticFavouriteToggler({
    isAuthenticated: true,
    promptSignIn: () => {},
    isFavourite: (id) => savedSet.has(id),
    setLocalFavourite: (id, s) => {
      if (s) savedSet.add(id);
      else savedSet.delete(id);
    },
    toggleServer: async () => true,
    onSavedToast: () => toasts.push('saved'),
    onRemovedToast: () => toasts.push('removed'),
    onErrorToast: (m) => toasts.push(`err:${m}`),
    t,
  });
  await toggler('dish-1');
  assert(savedSet.has('dish-1') && toasts[0] === 'saved', 'Optimistic toggle saves dish and emits Saved toast');

  const failingToggler = createOptimisticFavouriteToggler({
    isAuthenticated: true,
    promptSignIn: () => {},
    isFavourite: (id) => savedSet.has(id),
    setLocalFavourite: (id, s) => {
      if (s) savedSet.add(id);
      else savedSet.delete(id);
    },
    toggleServer: async () => {
      throw new Error('FAVOURITE_LIMIT');
    },
    onSavedToast: () => {},
    onRemovedToast: () => {},
    onErrorToast: (m) => toasts.push(`err:${m}`),
    t,
  });
  await failingToggler('dish-2');
  assert(!savedSet.has('dish-2') && toasts.some((x) => x.includes('maximum')), 'Optimistic toggle rolls back and shows FAVOURITE_LIMIT message');

  let authed = false;
  let prompted = false;
  const guestToggler = createOptimisticFavouriteToggler({
    get isAuthenticated() {
      return authed;
    },
    promptSignIn: async (cb) => {
      prompted = true;
      authed = true;
      await cb();
    },
    isFavourite: () => false,
    setLocalFavourite: () => {},
    toggleServer: async () => true,
    onSavedToast: () => {},
    onRemovedToast: () => {},
    onErrorToast: () => {},
    t,
  });
  await guestToggler('dish-3');
  assert(prompted, 'Guest tapping heart triggers sign-in flow');

  // 5. File size (< 300 for profile.tsx, < 400 for all new pages) & deleted modal files
  const root = process.cwd();
  const profileLines = fs.readFileSync(path.resolve(root, 'app/(tabs)/profile.tsx'), 'utf8').split(/\r?\n/).length;
  assert(profileLines < 300, `app/(tabs)/profile.tsx is under 300 lines (${profileLines} lines)`);

  const deletedModals = [
    'components/profile/AccountSettingsModal.tsx',
    'components/profile/PreferencesModal.tsx',
    'components/profile/SavedAddressesModal.tsx',
    'components/profile/SavedFavoritesModal.tsx',
    'components/profile/SupportModal.tsx',
    'components/profile/PrivacySecurityModal.tsx',
    'components/profile/InviteFriendsModal.tsx',
    'components/LanguageModal.tsx',
  ];
  for (const rel of deletedModals) {
    assert(!fs.existsSync(path.resolve(root, rel)), `Deleted legacy modal: ${rel}`);
  }

  const newRoutes = [
    'app/profile/edit.tsx',
    'app/profile/addresses.tsx',
    'app/profile/payment-numbers.tsx',
    'app/profile/privacy.tsx',
    'app/profile/help.tsx',
    'app/profile/about.tsx',
    'app/favourites.tsx',
  ];
  for (const rel of newRoutes) {
    const abs = path.resolve(root, rel);
    assert(fs.existsSync(abs), `${rel} exists`);
    if (fs.existsSync(abs)) {
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
      assert(lines < 400, `${rel} is under 400 lines (${lines} lines)`);
    }
  }

  return { passed, failed };
}
