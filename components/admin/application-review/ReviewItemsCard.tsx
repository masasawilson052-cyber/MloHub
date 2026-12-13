import { Typography } from '../../../theme/typography';
import { formatDateOnly } from '../../../utils/format';
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantVerificationDocument, RestaurantStoreEvidence } from '../../../types/domain';
import { getItemLabel, formatBilingualReason, parseStoredReason } from './reviewReasons';
import { ReviewRejectReasonBox } from './ReviewRejectReasonBox';
import { translate } from '../../../i18n/translate';

export interface ReviewItemDescriptor {
  kind: 'DOCUMENT' | 'EVIDENCE';
  id: string;
  key: string;
  storagePath: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  rejectReason?: string | null;
  metaText?: string;
}

interface Props {
  documents: RestaurantVerificationDocument[];
  evidence: RestaurantStoreEvidence[];
  busyKey: string | null;
  language: 'en' | 'sw';
  colors: ThemeColors;
  onViewLarge: (item: ReviewItemDescriptor) => void;
  onAcceptItem: (item: ReviewItemDescriptor) => Promise<void>;
  onRejectItem: (item: ReviewItemDescriptor, combinedReason: string) => Promise<void>;
}

export const ReviewItemsCard: React.FC<Props> = ({
  documents,
  evidence,
  busyKey,
  language,
  colors,
  onViewLarge,
  onAcceptItem,
  onRejectItem,
}) => {
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [selectedCode, setSelectedCode] = useState<string>('BLURRY');
  const [customNote, setCustomNote] = useState<string>('');

  const items: ReviewItemDescriptor[] = [
    ...documents.map((d) => ({
      kind: 'DOCUMENT' as const,
      id: d.id,
      key: d.documentType,
      storagePath: d.storagePath,
      status:
        d.verificationStatus === 'VERIFIED'
          ? ('ACCEPTED' as const)
          : d.verificationStatus === 'REJECTED'
          ? ('REJECTED' as const)
          : ('PENDING' as const),
      rejectReason: d.rejectionReason,
      metaText: formatDateOnly(d.createdAt, 'en'),
    })),
    ...evidence.map((e) => ({
      kind: 'EVIDENCE' as const,
      id: e.id,
      key: e.kind,
      storagePath: e.storagePath,
      status: e.status,
      rejectReason: e.rejectReason,
      metaText: [
        e.liveCapture ? (translate("admin.reviewItems.live", language)) : (translate("admin.reviewItems.notLive", language)),
        e.distanceFromPinM != null ? `${Math.round(e.distanceFromPinM)} m` : null,
        e.durationSeconds != null ? `${Math.round(e.durationSeconds)}s` : null,
      ]
        .filter(Boolean)
        .join(' • '),
    })),
  ];

  const handleConfirmReject = async (item: ReviewItemDescriptor) => {
    const formatted = formatBilingualReason(selectedCode, customNote);
    await onRejectItem(item, formatted.combined);
    setRejectingId(null);
    setCustomNote('');
  };

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: Radii.md,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 12,
        gap: 10,
      }}
    >
      <Text
        style={{
          fontSize: Typography.caption.fontSize,
          fontWeight: '800',
          color: colors.textSecondary,
          textTransform: 'uppercase',
          letterSpacing: 0.4,
        }}
      >
        {translate("admin.reviewItems.4DocumentsStoreEvidence", language)}
      </Text>

      {items.length === 0 ? (
        <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>
          {translate("admin.reviewItems.noDocumentsOrStore", language)}
        </Text>
      ) : (
        items.map((item) => {
          const itemBusy = busyKey === item.id;
          const isOpenReject = rejectingId === item.id;
          const statusColor =
            item.status === 'ACCEPTED'
              ? colors.success
              : item.status === 'REJECTED'
              ? colors.danger
              : colors.warning;
          const statusBg =
            item.status === 'ACCEPTED'
              ? colors.successSoft
              : item.status === 'REJECTED'
              ? colors.dangerSoft
              : colors.warningSoft;

          return (
            <View
              key={`${item.kind}-${item.id}`}
              style={{
                borderWidth: 1,
                borderColor: item.status === 'REJECTED' ? colors.danger : colors.border,
                backgroundColor: colors.surface,
                borderRadius: Radii.sm,
                padding: 10,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '800', color: colors.textPrimary }}>
                    {getItemLabel(item.key, language)}
                  </Text>
                  {!!item.metaText && (
                    <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>{item.metaText}</Text>
                  )}
                </View>
                <View style={{ backgroundColor: statusBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: statusColor }}>
                    {item.status}
                  </Text>
                </View>
              </View>

              {item.status === 'REJECTED' && !!item.rejectReason && (
                <Text style={{ fontSize: Typography.caption.fontSize, color: colors.danger, fontWeight: '600' }}>
                  {parseStoredReason(item.rejectReason, language)}
                </Text>
              )}

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingVertical: 6,
                    paddingHorizontal: 10,
                    backgroundColor: colors.primarySoft,
                    borderRadius: Radii.sm,
                  }}
                  onPress={() => onViewLarge(item)}
                  disabled={itemBusy}
                >
                  <Ionicons name="expand-outline" size={14} color={colors.primary} />
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>
                    {translate("admin.reviewItems.viewLarge", language)}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{
                    paddingVertical: 6,
                    paddingHorizontal: 11,
                    backgroundColor: item.status === 'ACCEPTED' ? colors.surfaceInteractive : colors.successSoft,
                    borderRadius: Radii.sm,
                    borderWidth: 1,
                    borderColor: colors.success,
                  }}
                  onPress={() => void onAcceptItem(item)}
                  disabled={itemBusy || item.status === 'ACCEPTED'}
                >
                  {itemBusy ? (
                    <ActivityIndicator size="small" color={colors.success} />
                  ) : (
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.success }}>
                      {translate("admin.reviewItems.accept", language)}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={{
                    paddingVertical: 6,
                    paddingHorizontal: 11,
                    backgroundColor: colors.dangerSoft,
                    borderRadius: Radii.sm,
                    borderWidth: 1,
                    borderColor: colors.danger,
                  }}
                  onPress={() => {
                    setRejectingId(isOpenReject ? null : item.id);
                    setSelectedCode(item.kind === 'EVIDENCE' ? 'NOT_AT_PIN' : 'BLURRY');
                    setCustomNote('');
                  }}
                  disabled={itemBusy}
                >
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.danger }}>
                    {translate("admin.reviewDecision.reject", language)}
                  </Text>
                </TouchableOpacity>
              </View>

              {isOpenReject && (
                <ReviewRejectReasonBox
                  selectedCode={selectedCode}
                  customNote={customNote}
                  busy={itemBusy}
                  language={language}
                  colors={colors}
                  onSelectCode={setSelectedCode}
                  onChangeNote={setCustomNote}
                  onCancel={() => setRejectingId(null)}
                  onConfirm={() => void handleConfirmReject(item)}
                />
              )}
            </View>
          );
        })
      )}
    </View>
  );
};
