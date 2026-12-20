import React, { useState, useEffect, useCallback } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, useWindowDimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { serverNow } from '../../utils/eatTime';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { ScreenState } from '../../components/ui/ScreenState';
import { RealtimeService } from '../../services/RealtimeService';
import { CustomMealRepository } from '../../repositories/customMeals.repository';
import { CustomerAddressesRepository } from '../../repositories/customerAddresses.repository';
import { PaymentCheckoutModal } from '../../components/PaymentCheckoutModal';
import { PaymentTransactionEntity } from '../../types/entities';
import { CustomMealRequest, RestaurantQuote, CustomerSavedAddress } from '../../types/domain';
import {
  CustomMealDraft, CustomMealFormErrors, initialDraft,
  ProgressBar, Step1DishPreferences, Step2TimeLocation, Step3BudgetReview, QuoteCard,
  validateStep1, validateStep2, validateCustomMealForm,
} from '../../components/custom-meal';
import { translate } from '../../i18n/translate';
import { useFeatureFlag } from '../../lib/featureFlags';
import { ComingSoonFeature } from '../../components/common/ComingSoonFeature';

const DRAFT_KEY = '@mlohub_custom_meal_draft_';

export default function CustomMealScreen() {
  const customMealsEnabled = useFeatureFlag('custom_meals');
  const { colors } = useTheme();
  const { language } = useLanguage();
  const { user } = useAuth();
  const routeParams = useLocalSearchParams<{ dish?: string; query?: string }>();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;

  const [activeTab, setActiveTab] = useState<'REQUEST' | 'QUOTES'>('REQUEST');
  const [formStep, setFormStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<CustomMealDraft>(initialDraft);
  const [exactAddress, setExactAddress] = useState(user?.location || '');
  const [exactPhone, setExactPhone] = useState(user?.phone || '');
  const [savedAddresses, setSavedAddresses] = useState<CustomerSavedAddress[]>([]);
  const [errors, setErrors] = useState<CustomMealFormErrors>({});
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [activeRequest, setActiveRequest] = useState<CustomMealRequest | null>(null);
  const [quotes, setQuotes] = useState<RestaurantQuote[]>([]);
  const [isLoadingQuotes, setIsLoadingQuotes] = useState(false);
  const [quotesError, setQuotesError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLockingQuote, setIsLockingQuote] = useState(false);

  const [selectedQuoteForPayment, setSelectedQuoteForPayment] = useState<RestaurantQuote | null>(null);
  const [lockedTotalForPayment, setLockedTotalForPayment] = useState<number>(0);
  const [showPaymentModal, setShowPaymentModal] = useState(false);

  useEffect(() => {
    if (!user?.id) { setDraft(initialDraft); return; }
    CustomerAddressesRepository.list(user.id).then(setSavedAddresses).catch(() => {});
    AsyncStorage.getItem(`${DRAFT_KEY}${user.id}`).then((st) => {
      if (st) { try { setDraft((p) => ({ ...p, ...JSON.parse(st) })); } catch {} }
    });
    if (user.phone) setExactPhone(user.phone);
    if (user.location) setExactAddress(user.location);
  }, [user?.id]);

  useEffect(() => {
    const prefill = (routeParams.dish || routeParams.query || '').trim();
    if (prefill) {
      setActiveTab('REQUEST');
      setFormStep(1);
      setDraft((prev) => ({ ...prev, dishName: prefill }));
    }
  }, [routeParams.dish, routeParams.query]);

  const updateDraft = (updates: Partial<CustomMealDraft>) => {
    setDraft((p) => {
      const next = { ...p, ...updates };
      if (user?.id) AsyncStorage.setItem(`${DRAFT_KEY}${user.id}`, JSON.stringify(next)).catch(() => {});
      return next;
    });
    setErrors({});
  };

  const loadUserRequests = useCallback(async () => {
    if (!user?.id) return;
    setIsLoadingQuotes(true);
    setQuotesError(null);
    try {
      const reqs = await CustomMealRepository.listUserRequests(user.id);
      if (reqs.length > 0) {
        const latest = reqs[0];
        setActiveRequestId(latest.id);
        setActiveRequest(latest);
        setQuotes(await CustomMealRepository.listQuotesForRequest(latest.id));
      } else {
        setQuotes([]);
      }
    } catch (err: any) {
      setQuotesError(err?.message || 'Failed to load chef quotes.');
    } finally {
      setIsLoadingQuotes(false);
    }
  }, [user?.id]);

  useEffect(() => { loadUserRequests(); }, [loadUserRequests]);

  useEffect(() => {
    if (!activeRequestId) return;
    const ref = () => { loadUserRequests(); };
    const qOff = RealtimeService.subscribe(`quotes:${activeRequestId}`, ref, { table: 'restaurant_quotes', filter: `request_id=eq.${activeRequestId}` });
    const rOff = RealtimeService.subscribe(`req:${activeRequestId}`, ref, { table: 'custom_meal_requests', filter: `id=eq.${activeRequestId}` });

    return () => { qOff(); rOff(); };
  }, [activeRequestId, loadUserRequests]);

  const handleNextStep = () => {
    if (formStep === 1) {
      const v = validateStep1(draft, language as any);
      if (!v.isValid) { setErrors(v.errors); return; }
      setFormStep(2);
    } else if (formStep === 2) {
      const v = validateStep2({ customerArea: draft.customerArea, exactPhone }, language as any);
      if (!v.isValid) { setErrors(v.errors); return; }
      setFormStep(3);
    }
  };

  const handleSubmitRequest = async () => {
    if (!user?.id) {
      setNoticeMessage(translate("customer.custom.pleaseSignInFirst", language));
      return;
    }
    const v = validateCustomMealForm({ ...draft, exactPhone }, language as any);
    if (!v.isValid) { setErrors(v.errors); return; }

    setIsSubmitting(true);
    setNoticeMessage(null);
    try {
      const servingsNum = parseInt(draft.servings.replace(/[^0-9]/g, ''), 10) || 2;
      const hoursNum = parseFloat(draft.leadTimeHours) || 4;
      const budgetNum = parseInt(draft.budgetTzs.replace(/[^0-9]/g, ''), 10) || 0;
      const budgetMaxNum = parseInt(draft.budgetMaxTzs.replace(/[^0-9]/g, ''), 10) || budgetNum;

      const created = await CustomMealRepository.createRequest({
        customerId: user.id,
        dishName: draft.dishTitle.trim(),
        occasion: draft.occasion,
        servingsCount: String(servingsNum),
        budgetTzs: draft.budgetType === 'OPEN_TO_QUOTES' ? 0 : budgetNum,
        budgetMinTzs: draft.budgetType === 'OPEN_TO_QUOTES' ? undefined : budgetNum,
        budgetMaxTzs: draft.budgetType === 'RANGE' ? budgetMaxNum : (draft.budgetType === 'OPEN_TO_QUOTES' ? undefined : budgetNum),
        budgetType: draft.budgetType,
        spiceLevel: draft.spiceLevel,
        dietaryTags: draft.selectedDietary,
        allergens: draft.selectedAllergens,
        customerArea: draft.customerArea.trim(),
        landmark: draft.landmark.trim() || undefined,
        exactDeliveryAddress: exactAddress.trim() || undefined,
        exactDeliveryPhone: exactPhone.trim() || undefined,
        desiredAt: new Date(serverNow() + hoursNum * 3600 * 1000).toISOString(),
        specialInstructions: draft.description.trim() || undefined,
      });

      await AsyncStorage.removeItem(`${DRAFT_KEY}${user.id}`).catch(() => {});
      setDraft(initialDraft);
      setActiveRequestId(created.id);
      setActiveRequest(created);
      setActiveTab('QUOTES');
      setFormStep(1);
      setQuotes(await CustomMealRepository.listQuotesForRequest(created.id));
      setNoticeMessage(translate("customer.custom.mealRequestDispatchedTo", language));
    } catch (e: any) {
      setNoticeMessage(e?.message || 'Failed to submit request');
    } finally { setIsSubmitting(false); }
  };

  const handleSelectQuote = async (quote: RestaurantQuote) => {
    if (!activeRequestId) return;
    setIsLockingQuote(true);
    try {
      const locked = await CustomMealRepository.lockQuoteSelection(activeRequestId, quote.id);
      setSelectedQuoteForPayment(quote);
      setLockedTotalForPayment(locked?.grand_total_tzs || quote.totalTzs || quote.amountTzs || 0);
      setShowPaymentModal(true);
      setQuotes(await CustomMealRepository.listQuotesForRequest(activeRequestId));
    } catch (err: any) {
      setNoticeMessage(err?.message || 'Failed to select quote.');
    } finally { setIsLockingQuote(false); }
  };

  const handlePaymentSuccess = async (payment: PaymentTransactionEntity) => {
    setShowPaymentModal(false);
    if (!activeRequestId) return;
    try {
      await CustomMealRepository.convertCustomMealToOrder(activeRequestId, payment.id);
      await loadUserRequests();
      setNoticeMessage(translate("customer.custom.customMealPaidAnd", language));
    } catch (err: any) {
      setNoticeMessage(err?.message || 'Payment confirmed.');
    }
  };

  if (!customMealsEnabled) {
    return <ComingSoonFeature feature="custom_meals" />;
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.appBackground }]} edges={['top']}>
      <ScrollView contentContainerStyle={[styles.content, isLargeScreen && styles.largeContainer]} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>
            {translate("customer.custom.requestACustomMeal", language)}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {translate("customer.custom.specifyYourMealReceive", language)}
          </Text>
        </View>

        <View style={[styles.tabs, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <TouchableOpacity style={[styles.tab, activeTab === 'REQUEST' && { backgroundColor: colors.primary }]} onPress={() => setActiveTab('REQUEST')}>
            <Text style={[styles.tabText, { color: activeTab === 'REQUEST' ? colors.textInverse : colors.text }]}>
              {translate("customer.custom.1MealRequest", language)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.tab, activeTab === 'QUOTES' && { backgroundColor: colors.primary }]} onPress={() => { setActiveTab('QUOTES'); if (activeRequestId) CustomMealRepository.listQuotesForRequest(activeRequestId).then(setQuotes); }}>
            <Text style={[styles.tabText, { color: activeTab === 'QUOTES' ? colors.textInverse : colors.text }]}>
              {translate("customer.custom.2ChefQuotes", language, { v0: quotes.length })}
            </Text>
          </TouchableOpacity>
        </View>

        {noticeMessage ? (
          <View style={[styles.notice, { backgroundColor: `${colors.primary}12`, borderColor: colors.primary }]}>
            <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
            <Text style={[styles.noticeText, { color: colors.text }]}>{noticeMessage}</Text>
          </View>
        ) : null}

        {activeTab === 'REQUEST' ? (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <ProgressBar currentStep={formStep} language={language as any} />
            {formStep === 1 && <Step1DishPreferences draft={draft} errors={errors} onChange={updateDraft} language={language as any} />}
            {formStep === 2 && <Step2TimeLocation draft={draft} exactAddress={exactAddress} exactPhone={exactPhone} savedAddresses={savedAddresses} errors={errors} onChange={updateDraft} onAddressChange={setExactAddress} onPhoneChange={setExactPhone} language={language as any} />}
            {formStep === 3 && <Step3BudgetReview draft={draft} exactAddress={exactAddress} exactPhone={exactPhone} errors={errors} isSubmitting={isSubmitting} onChange={updateDraft} onSubmit={handleSubmitRequest} language={language as any} />}

            <View style={styles.navRow}>
              {formStep > 1 && (
                <TouchableOpacity style={[styles.backBtn, { borderColor: colors.border }]} onPress={() => setFormStep((s) => (s - 1) as any)}>
                  <Ionicons name="arrow-back" size={16} color={colors.text} />
                  <Text style={[styles.backText, { color: colors.text }]}>{translate("customer.custom.back", language)}</Text>
                </TouchableOpacity>
              )}
              {formStep < 3 && (
                <TouchableOpacity style={[styles.nextBtn, { backgroundColor: colors.primary }]} onPress={handleNextStep}>
                  <Text style={[styles.nextText, { color: colors.textInverse }]}>{translate("customer.custom.next", language)}</Text>
                  <Ionicons name="arrow-forward" size={16} color={colors.textInverse} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : (
          <ScreenState
            variant="quotes"
            isLoading={isLoadingQuotes && quotes.length === 0}
            error={quotes.length === 0 ? quotesError : null}
            isEmpty={quotes.length === 0}
            hasData={quotes.length > 0}
            onRetry={loadUserRequests}
            emptyIcon="flame-outline"
            emptyTitle={translate("customer.custom.noQuotesReceivedYet", language)}
            emptyMessage={translate("customer.custom.yourRequestIsBeing", language)}
            emptyActionTitle={translate("customer.custom.createRequest", language)}
            onEmptyAction={() => setActiveTab('REQUEST')}
          >
            <View style={{ gap: Spacing.sm }}>
              {quotes.map((q) => <QuoteCard key={q.id} quote={q} isLocking={isLockingQuote} onAccept={handleSelectQuote} language={language as any} />)}
            </View>
          </ScreenState>
        )}
      </ScrollView>

      {showPaymentModal && selectedQuoteForPayment && activeRequestId && (
        <PaymentCheckoutModal
          visible={showPaymentModal}
          onClose={() => setShowPaymentModal(false)}
          onPaymentSuccess={handlePaymentSuccess}
          restaurantName={selectedQuoteForPayment.restaurantName || 'Restaurant'}
          restaurantId={selectedQuoteForPayment.restaurantId}
          customMealRequestId={activeRequestId}
          quoteId={selectedQuoteForPayment.id}
          amountTzs={lockedTotalForPayment}
          paymentTypeOverride="CUSTOM_MEAL_FULL"
          title={translate("customer.custom.customMealPayment", language)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { padding: Spacing.md, paddingBottom: 100 },
  largeContainer: { maxWidth: 760, width: '100%', alignSelf: 'center' },
  header: { marginBottom: Spacing.md },
  title: { ...Typography.heading1, fontWeight: '800' },
  subtitle: { ...Typography.bodySmall, marginTop: 4 },
  tabs: { flexDirection: 'row', borderRadius: Radii.lg, padding: 4, borderWidth: 1, marginBottom: Spacing.md },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: Radii.md },
  tabText: { ...Typography.bodySmall, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: Radii.xl, padding: Spacing.lg },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.lg },
  backBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: 4 },
  backText: { ...Typography.bodySmall, fontWeight: '600' },
  nextBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.sm + 2, paddingHorizontal: Spacing.lg, borderRadius: Radii.md, gap: 4, marginLeft: 'auto' },
  nextText: { ...Typography.bodySmall, fontWeight: '700' },
  notice: { flexDirection: 'row', alignItems: 'center', padding: Spacing.md, borderRadius: Radii.md, borderWidth: 1, gap: Spacing.xs, marginBottom: Spacing.md },
  noticeText: { ...Typography.bodySmall, flex: 1, fontWeight: '600' },
});
