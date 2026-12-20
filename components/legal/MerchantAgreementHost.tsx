import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { translate } from '../../i18n/translate';
import { LegalConsentRepository } from '../../repositories/legalConsent.repository';
import { MERCHANT_AGREEMENT_VERSION } from '../../constants/legalDocs';
import { LegalReacceptModal } from './LegalReacceptModal';
import { Spacing, Radii, Typography } from '../../constants/theme';

interface MerchantAgreementHostProps {
  restaurantId: string;
}

export const MerchantAgreementHost: React.FC<MerchantAgreementHostProps> = ({ restaurantId }) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const { showToast } = useToast();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const [needsReaccept, setNeedsReaccept] = useState(false);
  const [inGrace, setInGrace] = useState(false);
  const [version, setVersion] = useState<string>(MERCHANT_AGREEMENT_VERSION);
  const [modalVisible, setModalVisible] = useState(false);

  useEffect(() => {
    if (!restaurantId) return;
    let active = true;
    LegalConsentRepository.getAcceptanceStatus(restaurantId, lang)
      .then((status) => {
        if (!active) return;
        setVersion(status.merchant_agreement_version || MERCHANT_AGREEMENT_VERSION);
        setNeedsReaccept(Boolean(status.merchant_needs_reaccept));
        setInGrace(Boolean(status.merchant_in_grace_period));
        if (status.merchant_needs_reaccept && !status.merchant_in_grace_period) {
          setModalVisible(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [restaurantId, lang]);

  if (!needsReaccept) return null;

  return (
    <>
      {inGrace ? (
        <View style={[styles.banner, { backgroundColor: colors.warning + '18', borderColor: colors.warning }]}>
          <Ionicons name="document-text-outline" size={18} color={colors.warning} />
          <Text style={[styles.bannerText, { color: colors.text }]}>
            {translate('legal.merchant.graceBanner', lang, { version })}
          </Text>
          <TouchableOpacity
            style={[styles.bannerBtn, { backgroundColor: colors.primary }]}
            onPress={() => setModalVisible(true)}
          >
            <Text style={[styles.bannerBtnText, { color: colors.white }]}>{translate('legal.merchant.acceptBtn', lang)}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <LegalReacceptModal
        visible={modalVisible}
        mode="merchant"
        version={version}
        dismissible={inGrace}
        onDismiss={() => setModalVisible(false)}
        onAccept={async () => {
          await LegalConsentRepository.acceptMerchantAgreement(restaurantId, lang, version);
          setNeedsReaccept(false);
          setModalVisible(false);
          showToast({ message: translate('legal.merchant.acceptedToast', lang), type: 'success' });
        }}
      />
    </>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  bannerText: {
    flex: 1,
    fontSize: Typography.caption.fontSize,
    fontWeight: '600',
  },
  bannerBtn: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: Radii.md,
  },
  bannerBtnText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
});
