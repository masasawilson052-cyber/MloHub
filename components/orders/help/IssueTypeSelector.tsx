import { pickLocalized } from '../../../i18n/translate';
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { useTheme } from '../../../context/ThemeContext';
import { OrderIssueType } from '../../../repositories/orderIssues.repository';
import { translate } from '../../../i18n/translate';
import { Icon, resolveIconName } from '../../ui/Icon';

interface IssueOption {
  type: OrderIssueType;
  icon: keyof typeof Ionicons.glyphMap;
  title_en: string;
  title_sw: string;
  desc_en: string;
  desc_sw: string;
}

const ISSUE_OPTIONS: IssueOption[] = [
  {
    type: 'MISSING_ITEMS',
    icon: 'fast-food-outline',
    title_en: 'Missing items',
    title_sw: 'Vitu havipo / Vimekosekana',
    desc_en: 'One or more items did not arrive',
    desc_sw: 'Chakula au kinywaji kimoja hakikuletwa',
  },
  {
    type: 'WRONG_ITEMS',
    icon: 'swap-horizontal-outline',
    title_en: 'Incorrect items',
    title_sw: 'Vitu si sahihi',
    desc_en: 'Received items different from your order',
    desc_sw: 'Umeletewa vitu tofauti na ulivyoagiza',
  },
  {
    type: 'QUALITY',
    icon: 'alert-circle-outline',
    title_en: 'Food quality or packaging',
    title_sw: 'Ubora wa chakula au kifungashio',
    desc_en: 'Spilled, cold, or poor quality',
    desc_sw: 'Kimeharibika, kimemwagika au kimepoa',
  },
  {
    type: 'LATE',
    icon: 'time-outline',
    title_en: 'Order is very late',
    title_sw: 'Oda imechelewa sana',
    desc_en: 'Past the promised arrival time',
    desc_sw: 'Muda wa ahadi umepita bado haijafika',
  },
  {
    type: 'NEVER_ARRIVED',
    icon: 'close-circle-outline',
    title_en: 'Never arrived',
    title_sw: 'Haikufika kabisa',
    desc_en: 'Marked delivered but not received',
    desc_sw: 'Inasema imefika lakini haujaipokea',
  },
  {
    type: 'PAID_NOT_CONFIRMED',
    icon: 'wallet-outline',
    title_en: 'Payment deduction issue',
    title_sw: 'Pesa ilikatwa bila kuthibitishwa',
    desc_en: 'Charged on phone but shows unpaid',
    desc_sw: 'Pesa imekatwa lakini oda haijasajiliwa kulipwa',
  },
  {
    type: 'OTHER',
    icon: 'help-circle-outline',
    title_en: 'Other issue',
    title_sw: 'Tatizo lingine',
    desc_en: 'Any other question or problem',
    desc_sw: 'Tatizo au swali lingine lolote',
  },
];

export interface IssueTypeSelectorProps {
  selectedType: OrderIssueType | null;
  onSelect: (type: OrderIssueType) => void;
  language: 'en' | 'sw';
}

export const IssueTypeSelector: React.FC<IssueTypeSelectorProps> = ({
  selectedType,
  onSelect,
  language,
}) => {
  const { colors } = useTheme();

  return (
    <View style={styles.container}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>
        {translate("customer.issueTypeSelector.whatWentWrong", language)}
      </Text>

      {ISSUE_OPTIONS.map((opt) => {
        const isSelected = selectedType === opt.type;
        return (
          <TouchableOpacity
            key={opt.type}
            style={[
              styles.optionCard,
              {
                backgroundColor: isSelected ? `${colors.primary}12` : colors.surface,
                borderColor: isSelected ? colors.primary : colors.border,
              },
            ]}
            onPress={() => onSelect(opt.type)}
            activeOpacity={0.7}
          >
            <View
              style={[
                styles.iconWrap,
                {
                  backgroundColor: isSelected ? colors.primary : `${colors.textSecondary}18`,
                },
              ]}
            >
              <Icon
                name={resolveIconName(String(opt.icon))}
                size={20}
                color={isSelected ? colors.white : colors.text}
              />
            </View>
            <View style={styles.textWrap}>
              <Text
                style={[
                  styles.optionTitle,
                  { color: isSelected ? colors.primary : colors.text },
                ]}
              >
                {pickLocalized(language, opt.title_en, opt.title_sw)}
              </Text>
              <Text style={[styles.optionDesc, { color: colors.textSecondary }]}>
                {pickLocalized(language, opt.desc_en, opt.desc_sw)}
              </Text>
            </View>
            <Icon
              name={resolveIconName(String(isSelected ? 'radio-button-on' : 'radio-button-off'))}
              size={20}
              color={isSelected ? colors.primary : colors.border}
            />
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: Spacing.sm,
  },
  sectionTitle: {
    ...Typography.heading3,
    fontWeight: '700',
    marginBottom: Spacing.md,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: 1.5,
    marginBottom: Spacing.sm,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  textWrap: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  optionTitle: {
    ...Typography.bodyMedium,
    fontWeight: '600',
  },
  optionDesc: {
    ...Typography.labelSmall,
    marginTop: 2,
  },
});
