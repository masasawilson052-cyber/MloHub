import React from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../theme/palettes';
import { SignupStyles } from './signupStyles';

const TIMELINE_ORDER = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'] as const;

function resolveStepIndex(status: string): number {
  if (status === 'DRAFT') return 0;
  if (status === 'SUBMITTED' || status === 'PENDING') return 1;
  if (status === 'UNDER_REVIEW') return 2;
  if (status === 'CHANGES_REQUESTED') return 3;
  if (status === 'APPROVED') return 4;
  return 1;
}

interface Props {
  status: string;
  t: (key: any) => string;
  colors: ThemeColors;
  styles: SignupStyles;
}

export const ApplicationTimelineCard: React.FC<Props> = ({ status, t, colors, styles }) => {
  const activeIdx = resolveStepIndex(status);
  const items = [
    { key: 'DRAFT', title: t('appStatusStepDraft'), desc: t('appStatusStepDraftDesc') },
    { key: 'SUBMITTED', title: t('appStatusStepSubmitted'), desc: t('appStatusStepSubmittedDesc') },
    { key: 'UNDER_REVIEW', title: t('appStatusStepUnderReview'), desc: t('appStatusStepUnderReviewDesc') },
    { key: 'CHANGES_REQUESTED', title: t('appStatusStepChanges'), desc: t('appStatusStepChangesDesc') },
    { key: 'APPROVED', title: t('appStatusStepApproved'), desc: t('appStatusStepApprovedDesc') },
  ];

  return (
    <View style={styles.card}>
      <Text style={styles.label}>{t('appStatusTimelineTitle')}</Text>
      {items.map((item, idx) => {
        if (item.key === 'CHANGES_REQUESTED' && status !== 'CHANGES_REQUESTED') return null;
        const isDone =
          status === 'APPROVED'
            ? true
            : item.key === 'CHANGES_REQUESTED'
            ? status === 'CHANGES_REQUESTED'
            : idx < activeIdx;
        const isCurrent = TIMELINE_ORDER[activeIdx] === item.key;

        return (
          <View key={item.key} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <Ionicons
              name={isDone ? 'checkmark-circle' : isCurrent ? 'radio-button-on' : 'ellipse-outline'}
              size={22}
              color={
                item.key === 'CHANGES_REQUESTED' && isCurrent
                  ? colors.warning
                  : isDone
                  ? colors.success
                  : isCurrent
                  ? colors.primary
                  : colors.textMuted
              }
            />
            <View style={{ flex: 1, gap: 2, paddingBottom: 10 }}>
              <Text style={[styles.label, (isDone || isCurrent) && { color: colors.textPrimary }]}>
                {item.title}
              </Text>
              <Text style={styles.helperText}>{item.desc}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
};
