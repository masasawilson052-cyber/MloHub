import React, { useEffect, useState } from 'react';
import { Modal, Platform, View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { AdminMfaChallenge } from '../admin/security/AdminMfaChallenge';
import { Button } from '../ui/Button';
import { Spacing, Radii, Typography } from '../../constants/theme';
import { translate } from '../../i18n/translate';

interface WebStaffMfaGateProps {
  role: string;
}

export const WebStaffMfaGate: React.FC<WebStaffMfaGateProps> = ({ role }) => {
  const { isAuthenticated, logout } = useAuth();
  const { colors } = useTheme();
  const { language } = useLanguage();
  const router = useRouter();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';

  const [needsMfa, setNeedsMfa] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || !isAuthenticated || !isSupabaseConfigured()) {
      setNeedsMfa(false);
      return;
    }
    const upper = String(role || '').toUpperCase();
    const requiresTotp = upper === 'OWNER' || upper === 'SUPER_ADMIN' || upper === 'ADMIN' || upper === 'FINANCE' || upper === 'OPERATIONS';
    if (!requiresTotp) {
      setNeedsMfa(false);
      return;
    }

    let active = true;
    (async () => {
      try {
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (!active) return;
        if (aal?.currentLevel === 'aal2') {
          setNeedsMfa(false);
          return;
        }
        const { data: factors } = await supabase.auth.mfa.listFactors();
        if (!active) return;
        const verified = factors?.totp?.find((f) => f.status === 'verified');
        setFactorId(verified?.id || null);
        setNeedsMfa(Boolean(verified));
      } catch {
        if (active) setNeedsMfa(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [isAuthenticated, role]);

  if (!needsMfa) return null;

  return (
    <Modal visible transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {factorId ? (
            <AdminMfaChallenge
              factorId={factorId}
              onSuccess={() => setNeedsMfa(false)}
              onCancel={logout}
            />
          ) : (
            <View style={{ gap: Spacing.md, padding: Spacing.md }}>
              <Text style={[styles.title, { color: colors.text }]}>
                {translate('security.mfaRequiredTitle', lang)}
              </Text>
              <Button
                title={translate('security.mfaSetupBtn', lang)}
                onPress={() => router.push('/admin/mfa-setup' as any)}
                fullWidth
              />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: Radii.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  title: {
    fontSize: Typography.H3.fontSize,
    fontWeight: '700',
  },
});
