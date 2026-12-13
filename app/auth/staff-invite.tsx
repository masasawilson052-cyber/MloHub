import { useThemedStyles } from '../../hooks/useThemedStyles';
import { Typography } from '../../theme/typography';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '../../components/ui/Button';
import { Colors, Spacing } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { RestaurantMemberRepository } from '../../repositories/restaurantMembers.repository';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';

import { translate } from '../../i18n/translate';
export default function StaffInviteScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { isAuthenticated } = useAuth();
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const accept = async () => {
    if (!token || Array.isArray(token)) {
      setState('error');
      setMessage(translate('ui.staffInvite.invalidLink'));
      return;
    }
    setState('loading');
    try {
      const result = await RestaurantMemberRepository.acceptInvitation(token);
      setState('success');
      setMessage(translate('ui.staffInvite.joinedAs', undefined, { role: result.role }));
      setTimeout(() => router.replace('/restaurant-portal'), 700);
    } catch (error: any) {
      setState('error');
      setMessage(error?.message || translate('ui.staffInvite.acceptFailed'));
    }
  };

  useEffect(() => {
    if (!isAuthenticated) {
      setMessage(translate('ui.staffInvite.signInRequired'));
    }
  }, [isAuthenticated]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Text style={styles.title}>{translate("common.ui.restaurantTeamInvitation")}</Text>
        <Text style={styles.message}>{message || translate('ui.staffInvite.reviewPrompt')}</Text>
        {!isAuthenticated ? (
          <Button
            title={translate('ui.staffInvite.signIn')}
            onPress={() => {
              const returnTo = token
                ? `/auth/staff-invite?token=${encodeURIComponent(String(token))}`
                : '/auth/staff-invite';
              router.push({
                pathname: '/auth/login',
                params: { returnTo },
              });
            }}
            fullWidth
          />
        ) : state === 'loading' ? (
          <ActivityIndicator size="large" color={colors.primary} />
        ) : state === 'success' ? (
          <Button title={translate('ui.staffInvite.openWorkspace')} onPress={() => router.replace('/restaurant-portal')} fullWidth />
        ) : (
          <Button title={translate('ui.staffInvite.acceptBtn')} onPress={accept} fullWidth />
        )}
      </View>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.appBackground },
  container: { flex: 1, justifyContent: 'center', padding: Spacing.xl, gap: Spacing.md },
  title: { fontSize: Typography.title.fontSize, fontWeight: '800', color: colors.textPrimary },
  message: { fontSize: Typography.body.fontSize, lineHeight: 22, color: colors.textSecondary },
});
