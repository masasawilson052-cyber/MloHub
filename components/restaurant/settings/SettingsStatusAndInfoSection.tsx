import { Typography } from '../../../theme/typography';
import React from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemeColors } from '../../../theme/palettes';
import { SettingsStyles } from './settingsStyles';
import { OperatingOverride } from '../RestaurantSettings';
import { useLanguage } from '../../../context/LanguageContext';
import { formatBuildStampLine, getBuildInfo } from '../../../lib/buildInfo';
import { translate } from '../../../i18n/translate';

interface Props {
  styles: SettingsStyles;
  colors: ThemeColors;
  language: 'en' | 'sw';
  operatingStatus: OperatingOverride;
  onStatusChange: (status: OperatingOverride) => void;
  name: string;
  onChangeName: (v: string) => void;
  phone: string;
  onChangePhone: (v: string) => void;
  neighborhood: string;
  onChangeNeighborhood: (v: string) => void;
  isSavingInfo: boolean;
  onSaveInfoOnly: () => void;
}

export const SettingsStatusAndInfoSection: React.FC<Props> = ({
  styles,
  colors,
  language,
  operatingStatus,
  onStatusChange,
  name,
  onChangeName,
  phone,
  onChangePhone,
  neighborhood,
  onChangeNeighborhood,
  isSavingInfo,
  onSaveInfoOnly,
}) => {
  const { t } = useLanguage();
  const buildStamp = formatBuildStampLine(getBuildInfo(), language);

  return (
  <>
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name="flash-outline" size={20} color={colors.primary} />
        <View>
          <Text style={styles.sectionTitle}>{translate("portal.ui.liveKitchenOperatingStatus")}</Text>
          <Text style={styles.sectionSub}>{translate("portal.ui.temporaryStatusOverrideShownTo")}</Text>
        </View>
      </View>

      <View style={styles.statusOptionsRow}>
        {[
          { id: 'OPEN', label: 'Open ', color: colors.success, bg: colors.successSoft },
          { id: 'BUSY', label: 'Busy (Rush)', color: colors.warning, bg: colors.warningSoft },
          { id: 'PAUSED', label: 'Paused ', color: colors.warning, bg: colors.warningSoft },
          { id: 'CLOSED', label: 'Closed ', color: colors.danger, bg: colors.dangerSoft },
        ].map((st) => (
          <TouchableOpacity
            key={st.id}
            style={[
              styles.statusPill,
              operatingStatus === st.id && { backgroundColor: st.bg, borderColor: st.color, borderWidth: 1.5 },
            ]}
            onPress={() => onStatusChange(st.id as OperatingOverride)}
          >
            <Text
              style={[
                styles.statusPillText,
                operatingStatus === st.id && { color: st.color, fontWeight: '800' },
              ]}
            >
              {st.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>

    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name="storefront-outline" size={20} color={colors.primary} />
        <View>
          <Text style={styles.sectionTitle}>{translate("portal.ui.restaurantInformation")}</Text>
          <Text style={styles.sectionSub}>{translate("portal.ui.publicCulinaryProfileAndContact")}</Text>
        </View>
      </View>

      <View style={styles.formGrid}>
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>{translate("portal.ui.restaurantName")}</Text>
          <TextInput style={styles.textInput} value={name} onChangeText={onChangeName} />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>{translate("portal.ui.officialPhoneWhatsapp")}</Text>
          <TextInput style={styles.textInput} value={phone} onChangeText={onChangePhone} />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>{translate("portal.ui.primaryNeighborhood")}</Text>
          <TextInput style={styles.textInput} value={neighborhood} onChangeText={onChangeNeighborhood} />
        </View>

        <TouchableOpacity
          style={[styles.saveInfoBtn, isSavingInfo && { opacity: 0.6 }]}
          onPress={onSaveInfoOnly}
          disabled={isSavingInfo}
          activeOpacity={0.8}
        >
          {isSavingInfo ? (
            <ActivityIndicator size="small" color={colors.onPrimary} />
          ) : (
            <>
              <Ionicons name="checkmark-done" size={16} color={colors.onPrimary} />
              <Text style={styles.saveInfoBtnText}>
                {translate("restaurant.settingsStatusAndInfo.saveRestaurantInfo", language)}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <Text
        style={{
          marginTop: 12,
          fontSize: Typography.caption.fontSize,
          color: colors.textMuted,
          fontWeight: '600',
        }}
      >
        {`${t('portalBuildVersionLabel')}: ${buildStamp}`}
      </Text>
    </View>
  </>
  );
};
