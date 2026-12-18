import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { runtimeConfig } from '../../lib/runtimeConfig';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import {
  Button,
  IconButton,
  Icon,
  ICON_MAP,
  Card,
  ListRow,
  SectionHeader,
  Chip,
  FilterChip,
  Badge,
  StatusBadge,
  TextField,
  PhoneField,
  SearchInput,
  Price,
  Rating,
  Avatar,
  SkeletonCard,
  SkeletonList,
  EmptyState,
  ErrorState,
  BannerHost,
  ConfirmSheet,
  SegmentedControl,
  TabBar,
  DataTable,
} from '../../components/ui';
import { translate } from '../../i18n/translate';

const SAMPLE_TABLE_ROWS = [
  { id: '1', name: 'Mama Amina Lishe', area: 'Sinza', orders: 42 },
  { id: '2', name: 'Mbezi Fast Bites', area: 'Mbezi Beach', orders: 31 },
  { id: '3', name: 'Kariakoo Pilau House', area: 'Kariakoo', orders: 58 },
];

export default function DevUiGalleryScreen() {
  const { language, setLanguage, t } = useLanguage();
  const { colors, isDark, setMode } = useTheme();
  const { showToast } = useToast();
  const styles = useThemedStyles(createStyles);

  const [textVal, setTextVal] = useState('');
  const [phoneVal, setPhoneVal] = useState('0754 123 456');
  const [searchVal, setSearchVal] = useState('');
  const [chipSelected, setChipSelected] = useState(true);
  const [segment, setSegment] = useState<'a' | 'b'>('a');
  const [activeTab, setActiveTab] = useState('home');
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (runtimeConfig.isProduction) {
    return (
      <SafeAreaView style={styles.blockedWrap}>
        <EmptyState
          title={t('devGalleryTitle')}
          description={t('devGalleryBlocked')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>{t('devGalleryTitle')}</Text>
        <View style={styles.topActions}>
          <Button
            title={language.toUpperCase()}
            size="sm"
            variant="secondary"
            onPress={() => setLanguage(language === 'sw' ? 'en' : 'sw')}
          />
          <IconButton
            icon={<Icon name={isDark ? 'sun' : 'moon'} size={20} color={colors.textPrimary} />}
            variant="surface"
            accessibilityLabel={t('changeLanguage')}
            onPress={() => setMode(isDark ? 'LIGHT' : 'DARK')}
          />
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <SectionHeader title="BannerHost (Priority Collapse)" />
        <BannerHost
          banners={[
            { id: 'b1', priority: 100, variant: 'warning', title: 'Priority 100', message: 'Only the highest priority banner shows by default.' },
            { id: 'b2', priority: 50, variant: 'info', message: 'Second banner collapsed under "2 more".' },
            { id: 'b3', priority: 20, variant: 'success', message: 'Third banner collapsed under "2 more".' },
          ]}
        />

        <SectionHeader title="Typography (Plus Jakarta Sans)" />
        <Card>
          <Text style={styles.tDisplay}>Display · Chakula Bora</Text>
          <Text style={styles.tTitle}>Title · MloHub Dar es Salaam</Text>
          <Text style={styles.tHeading}>Heading · Migahawa Karibu Nawe</Text>
          <Text style={styles.tBody}>Body · Clean Latin coverage for Swahili and English.</Text>
          <Text style={styles.tCaption}>Caption · Contrast verified 4.5:1+</Text>
          <Price amountTzs={12500} size="lg" />
        </Card>

        <SectionHeader title="Buttons & IconButton (>= 44/48px)" />
        <View style={styles.rowWrap}>
          <Button title="Primary" variant="primary" onPress={() => showToast('Primary tapped', 'info')} />
          <Button title="Secondary" variant="secondary" onPress={() => setConfirmOpen(true)} />
          <Button title="Tertiary" variant="tertiary" onPress={() => showToast('Tertiary tapped', 'info')} />
          <Button title="Destructive" variant="destructive" onPress={() => setConfirmOpen(true)} />
          <IconButton icon={<Icon name="heart" size={20} color={colors.primary} />} variant="surface" accessibilityLabel="Favorite" onPress={() => {}} />
        </View>

        <SectionHeader title="Chips, Badges, Rating & Avatar" />
        <View style={styles.rowWrap}>
          <Chip label="Pilau" selected={chipSelected} onPress={() => setChipSelected(!chipSelected)} />
          <FilterChip label="Open now" icon="clock" selected={chipSelected} count={8} onPress={() => setChipSelected(!chipSelected)} />
          <Badge label="Mpya" variant="primary" />
          <StatusBadge label="Accepted" tone="success" dot />
          <Rating rating={4.6} reviewCount={18} />
          <Avatar name="Mama Amina" size="md" />
        </View>

        <SectionHeader title="Inputs" />
        <Card>
          <View style={styles.stack}>
            <TextField label="Name" value={textVal} onChangeText={setTextVal} placeholder="Amina Hassan" />
            <PhoneField label="Phone" value={phoneVal} onChangeText={setPhoneVal} />
            <SearchInput value={searchVal} onChangeText={setSearchVal} placeholder="Search dishes..." />
          </View>
        </Card>

        <SectionHeader title="Icons (Zero Emoji)" />
        <View style={styles.iconGrid}>
          {(Object.keys(ICON_MAP) as Array<keyof typeof ICON_MAP>).slice(0, 16).map((key) => (
            <View key={key} style={styles.iconTile}>
              <Icon name={key} size={20} color={colors.primary} />
              <Text style={styles.iconLabel}>{key}</Text>
            </View>
          ))}
        </View>

        <SectionHeader title="ListRow, SegmentedControl & TabBar" />
        <SegmentedControl
          options={[
            { value: 'a', label: 'Delivery' },
            { value: 'b', label: 'Takeaway' },
          ]}
          selectedValue={segment}
          onValueChange={setSegment}
        />
        <Card>
          <ListRow
            title="Mama Amina Lishe"
            subtitle="Sinza · 20–30 min"
            leftContent={<Icon name="store" size={20} color={colors.primary} />}
            showChevron
            onPress={() => {}}
          />
        </Card>
        <TabBar
          items={[
            { key: 'home', label: t('tabHomeLabel'), icon: 'home' },
            { key: 'search', label: t('tabSearchLabel'), icon: 'search' },
            { key: 'orders', label: t('tabOrders'), icon: 'orders' },
            { key: 'profile', label: t('tabProfile'), icon: 'user' },
          ]}
          activeKey={activeTab}
          onSelect={setActiveTab}
        />

        <SectionHeader title="DataTable (Admin)" />
        <DataTable
          columns={[
            { key: 'name', label: 'Restaurant', sortable: true },
            { key: 'area', label: 'Area', sortable: true },
            { key: 'orders', label: 'Orders', sortable: true, align: 'right' },
          ]}
          rows={SAMPLE_TABLE_ROWS}
          pageSize={2}
        />

        <SectionHeader title="Skeletons, Empty & Error States" />
        <SkeletonCard />
        <SkeletonList count={2} />
        <EmptyState title="Nothing here yet" description="Empty state preview." />
        <ErrorState message="Could not load data." onRetry={() => {}} />
      </ScrollView>

      <ConfirmSheet
        visible={confirmOpen}
        title="Confirm action"
        message="This is the ConfirmSheet component."
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        onConfirm={() => setConfirmOpen(false)}
        onCancel={() => setConfirmOpen(false)}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.appBackground },
    blockedWrap: { flex: 1, backgroundColor: colors.appBackground, justifyContent: 'center', padding: Spacing.lg },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.surface,
    },
    topTitle: { ...Typography.heading, color: colors.textPrimary },
    topActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    content: { padding: Spacing.md, gap: Spacing.md, maxWidth: 960, width: '100%', alignSelf: 'center', paddingBottom: Spacing.xxl },
    rowWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm },
    stack: { gap: Spacing.md },
    tDisplay: { ...Typography.display, color: colors.textPrimary },
    tTitle: { ...Typography.title, color: colors.textPrimary },
    tHeading: { ...Typography.heading, color: colors.textPrimary },
    tBody: { ...Typography.body, color: colors.textSecondary },
    tCaption: { ...Typography.caption, color: colors.textMuted },
    iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    iconTile: {
      width: 76,
      padding: Spacing.sm,
      borderRadius: Radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      gap: Spacing.xs,
    },
    iconLabel: { ...Typography.caption, color: colors.textSecondary },
  });
