import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VerificationDocumentType, RestaurantVerificationDocument } from '../../../types/domain';
import { ThemeColors } from '../../../theme/palettes';

interface Props {
  title: string;
  colors: ThemeColors;
  portalDocs: RestaurantVerificationDocument[];
  isUploadingDocType: string | null;
  onUploadDoc: (docType: VerificationDocumentType) => void;
}

const REQUIRED_DOCS: { type: VerificationDocumentType; label: string }[] = [
  { type: 'BUSINESS_LICENSE', label: 'Leseni ya Biashara (Business License)' },
  { type: 'TIN_DOCUMENT', label: 'Cheti cha TIN (TRA Tax Clearance)' },
  { type: 'FOOD_OPERATION_DOCUMENT', label: 'Cheti cha Afya na Usafi (Food Hygiene)' },
];

export const PortalGateDocChecklist: React.FC<Props> = ({
  title,
  colors,
  portalDocs,
  isUploadingDocType,
  onUploadDoc,
}) => (
  <View
    style={{
      width: '100%',
      backgroundColor: colors.appBackground,
      borderRadius: 12,
      padding: 14,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,
    }}
  >
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textPrimary, letterSpacing: 0.3 }}>{title}</Text>
      {isUploadingDocType && <ActivityIndicator size="small" color={colors.primary} />}
    </View>

    {REQUIRED_DOCS.map((item) => {
      const doc = portalDocs.find((d) => d.documentType === item.type);
      const isVerified = doc?.verificationStatus === 'VERIFIED';
      const isRejected = doc?.verificationStatus === 'REJECTED';
      const isPending = doc && !isVerified && !isRejected;
      const isUploadingThis = isUploadingDocType === item.type;

      return (
        <View
          key={item.type}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: 10,
            backgroundColor: colors.card,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: isVerified ? colors.success : isRejected ? colors.error : isPending ? colors.warning : colors.border,
          }}
        >
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>{item.label}</Text>
            <Text
              style={{
                fontSize: Typography.caption.fontSize,
                fontWeight: '600',
                color: isVerified
                  ? colors.success
                  : isRejected
                  ? colors.error
                  : isPending
                  ? colors.warning
                  : colors.textSecondary,
                marginTop: 2,
              }}
            >
              {isVerified
                ? '✓ Imethibitishwa na Msimamizi'
                : isRejected
                ? `❌ Imekataliwa: ${doc?.rejectionReason || 'Rekebisha nyaraka'}`
                : isPending
                ? '⏳ Imepakiwa (Inasubiri Uhakiki)'
                : '⚠️ Haijapakiwa bado'}
            </Text>
          </View>

          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingVertical: 6,
              paddingHorizontal: 10,
              backgroundColor: isVerified ? colors.surfaceInteractive : colors.primary,
              borderRadius: 6,
              opacity: isUploadingThis ? 0.6 : 1,
            }}
            onPress={() => onUploadDoc(item.type)}
            disabled={isUploadingThis || isVerified}
          >
            {isUploadingThis ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <>
                <Ionicons
                  name={isVerified ? 'checkmark-circle' : isPending ? 'cloud-upload-outline' : 'add-circle-outline'}
                  size={14}
                  color={isVerified ? colors.success : colors.textInverse}
                />
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: isVerified ? colors.success : colors.textInverse }}>
                  {isVerified ? 'Tayari' : isPending ? 'Badilisha' : 'Pakia'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      );
    })}
  </View>
);
