import { Typography } from '../../../theme/typography';
import { pickLocalized } from '../../../i18n/translate';
import React, { useState } from 'react';
import { View, Text, Linking, TouchableOpacity, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../../constants/theme';
import { ThemeColors } from '../../../theme/palettes';
import { RestaurantApplication, RestaurantStoreEvidence } from '../../../types/domain';
import { GoogleMapView } from '../../GoogleMapView';
import { computeApplicationWaitSla } from './reviewReasons';
import { normalizeTanzaniaPhone } from '../../../services/RestaurantSignupOtpService';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { supabase } from '../../../lib/supabase';
import { translate } from '../../../i18n/translate';

export function isApplicationPhoneVerified(app: Pick<RestaurantApplication, 'ownerPhone' | 'phoneVerifiedAt' | 'verifiedPhone'>): boolean {
  if (!app.phoneVerifiedAt || !app.verifiedPhone || !app.ownerPhone) return false;
  const normOwner = normalizeTanzaniaPhone(app.ownerPhone) || app.ownerPhone.trim();
  const normVerified = normalizeTanzaniaPhone(app.verifiedPhone) || app.verifiedPhone.trim();
  return Boolean(normOwner && normVerified && normOwner === normVerified);
}

interface Props {
  application: RestaurantApplication;
  evidence: RestaurantStoreEvidence[];
  language: 'en' | 'sw';
  colors: ThemeColors;
}

export const ReviewOverviewCards: React.FC<Props> = ({
  application,
  evidence,
  language,
  colors,
}) => {
  const { t } = useLanguage();
  const { showToast } = useToast();
  const [locallyVerified, setLocallyVerified] = useState(false);
  const [showCallVerify, setShowCallVerify] = useState(false);
  const [callNote, setCallNote] = useState('');
  const [verifyingCall, setVerifyingCall] = useState(false);
  const phoneVerified = locallyVerified || isApplicationPhoneVerified(application);

  const handleConfirmCallVerify = async () => {
    setVerifyingCall(true);
    try {
      const { error } = await supabase.rpc('record_application_admin_phone_verification_secure', {
        p_application_id: application.id,
        p_note: callNote.trim() || null,
      });
      if (error) throw error;
      setLocallyVerified(true);
      setShowCallVerify(false);
      showToast({ message: translate('admin.phoneVerify.verifiedToast', language), type: 'success' });
    } catch (e: any) {
      showToast({ message: e?.message || 'Verification failed', type: 'error' });
    } finally {
      setVerifyingCall(false);
    }
  };
  const sla = computeApplicationWaitSla(application.submittedAt || application.createdAt);
  const slaColor =
    sla.severity === 'danger'
      ? colors.danger
      : sla.severity === 'warning'
      ? colors.warning
      : colors.textSecondary;
  const slaBg =
    sla.severity === 'danger'
      ? colors.dangerSoft
      : sla.severity === 'warning'
      ? colors.warningSoft
      : colors.surface;

  const hasPin = application.latitude != null && application.longitude != null;
  const mapMarker: any[] = hasPin
    ? [
        {
          id: application.id,
          name: application.businessName || 'Restaurant Pin',
          lat: application.latitude,
          lng: application.longitude,
          address: application.landmark || application.address,
        },
      ]
    : [];

  const cardStyle = {
    backgroundColor: colors.card,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 6,
  } as const;

  const labelStyle = {
    fontSize: Typography.caption.fontSize,
    fontWeight: '800' as const,
    color: colors.textSecondary,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.4,
  };

  return (
    <View style={{ gap: 10 }}>
      {/* Card 1: Owner */}
      <View style={cardStyle}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={labelStyle}>{translate("admin.reviewOverviewCards.1Owner", language)}</Text>
          <View style={{ backgroundColor: slaBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
            <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '800', color: slaColor }}>
              {pickLocalized(language, sla.labelEn, sla.labelSw)}
            </Text>
          </View>
        </View>
        <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
          {application.ownerName || '—'}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Ionicons name="call-outline" size={14} color={colors.textSecondary} />
          <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '600', color: colors.textPrimary }}>
            {application.ownerPhone || '—'}
          </Text>
          {phoneVerified ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: colors.successSoft,
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: Radii.full,
              }}
            >
              <Ionicons name="checkmark-circle" size={13} color={colors.success} />
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.success }}>
                {t('adminPhoneVerified')}
              </Text>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.warning }}>
                {t('adminPhoneNotVerified')}
              </Text>
              <TouchableOpacity
                onPress={() => setShowCallVerify((v) => !v)}
                accessibilityRole="button"
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: Radii.full,
                  backgroundColor: colors.primarySoft,
                }}
              >
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>
                  {translate('admin.phoneVerify.markVerifiedBtn', language)}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
        {showCallVerify && !phoneVerified && (
          <View style={{ gap: 6, marginTop: 6, padding: 8, backgroundColor: colors.surface, borderRadius: Radii.sm }}>
            <TextInput
              value={callNote}
              onChangeText={setCallNote}
              placeholder={translate('admin.phoneVerify.notePlaceholder', language)}
              placeholderTextColor={colors.textMuted}
              style={{ borderWidth: 1, borderColor: colors.border, borderRadius: Radii.sm, paddingHorizontal: 8, paddingVertical: 6, color: colors.textPrimary, fontSize: Typography.caption.fontSize }}
            />
            <TouchableOpacity
              onPress={() => void handleConfirmCallVerify()}
              disabled={verifyingCall}
              accessibilityRole="button"
              style={{ backgroundColor: colors.primary, paddingVertical: 8, borderRadius: Radii.sm, alignItems: 'center' }}
            >
              {verifyingCall ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.onPrimary }}>
                  {translate('admin.phoneVerify.confirmBtn', language)}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}
        {!!application.ownerEmail && (
          <Text style={{ fontSize: Typography.bodySmall.fontSize, color: colors.textSecondary }}>{application.ownerEmail}</Text>
        )}
      </View>

      {/* Card 2: Restaurant */}
      <View style={cardStyle}>
        <Text style={labelStyle}>{translate("admin.reviewOverviewCards.2Restaurant", language)}</Text>
        <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }}>
          {application.businessName || '—'}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {!!application.businessType && (
            <View style={{ backgroundColor: colors.primarySoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>
                {application.businessType}
              </Text>
            </View>
          )}
          {!!application.cuisineType && (
            <View style={{ backgroundColor: colors.surface, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>
                {application.cuisineType}
              </Text>
            </View>
          )}
          {(application.serviceOfferings || []).map((svc) => (
            <View key={svc} style={{ backgroundColor: colors.surface, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radii.full, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '600', color: colors.textSecondary }}>{svc}</Text>
            </View>
          ))}
        </View>
        {!!application.tinNumber && (
          <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>{translate("admin.ui.tin")}{' '}{application.tinNumber}</Text>
        )}
      </View>

      {/* Card 3: Location + Photo GPS Distances */}
      <View style={cardStyle}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={labelStyle}>{translate("admin.reviewOverviewCards.3LocationPhotoGps", language)}</Text>
          {hasPin && (
            <TouchableOpacity
              onPress={() =>
                void Linking.openURL(
                  `https://www.google.com/maps/search/?api=1&query=${application.latitude},${application.longitude}`
                )
              }
            >
              <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary }}>
                {translate("admin.reviewOverviewCards.openMaps", language)}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '600', color: colors.textPrimary }}>
           {application.landmark || application.address || '—'}
        </Text>
        <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
          {[application.ward, application.district, application.neighborhood, application.region]
            .filter(Boolean)
            .join(' • ')}
          {hasPin ? ` (${application.latitude!.toFixed(5)}, ${application.longitude!.toFixed(5)})` : ''}
        </Text>

        {hasPin && (
          <View style={{ height: 150, borderRadius: Radii.sm, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
            <GoogleMapView restaurants={mapMarker} selectedRestaurantId={application.id} height={150} />
          </View>
        )}

        {evidence.length > 0 && (
          <View style={{ gap: 4, marginTop: 4 }}>
            {evidence.map((ev) => {
              const far = ev.distanceFromPinM != null && ev.distanceFromPinM > 150;
              return (
                <View
                  key={ev.id}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    backgroundColor: far ? colors.dangerSoft : colors.surface,
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                    borderRadius: Radii.sm,
                  }}
                >
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>
                    {ev.kind} ({ev.liveCapture ? 'Live' : 'Not live'})
                  </Text>
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: far ? colors.danger : colors.textSecondary }}>
                    {ev.capturedLat != null && ev.capturedLng != null
                      ? `${ev.capturedLat.toFixed(4)}, ${ev.capturedLng.toFixed(4)}`
                      : 'No GPS'}
                    {ev.distanceFromPinM != null ? ` • ${Math.round(ev.distanceFromPinM)} m` : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
};
