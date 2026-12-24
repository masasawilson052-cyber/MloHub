import React, { Component, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../context/ThemeContext';
import { translate } from '../../i18n/translate';
import { captureMonitoringException } from '../../lib/monitoring';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';
import { Radii } from '../../theme/radius';
import { Spacing } from '../../theme/spacing';
import { Typography } from '../../theme/typography';
import { Icon } from '../ui/Icon';

const SUPPORT_CODES_KEY = '@mlohub_support_codes_v1';

export function buildSupportCode(sentryEventId?: string | null): string {
  const clean = String(sentryEventId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length >= 4) {
    return `MH-${clean.slice(0, 4)}`;
  }
  const rand = Math.floor(0x1000 + Math.random() * 0xefff)
    .toString(16)
    .toUpperCase()
    .slice(0, 4);
  return `MH-${rand}`;
}

async function persistSupportCode(code: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(SUPPORT_CODES_KEY);
    const prev = raw ? (JSON.parse(raw) as string[]) : [];
    const next = [code, ...prev.filter((c) => c !== code)].slice(0, 5);
    await AsyncStorage.setItem(SUPPORT_CODES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

export interface AppErrorFallbackProps {
  error: Error;
  retry: () => void;
  scope?: string;
  language?: 'en' | 'sw';
  onGoHome?: () => void;
}

function detectFallbackLanguage(explicit?: 'en' | 'sw'): 'en' | 'sw' {
  if (explicit === 'sw' || explicit === 'en') return explicit;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem('@mlohub_language');
      if (stored === 'sw') return 'sw';
    }
  } catch {
    // ignore
  }
  return 'en';
}

export const AppErrorFallback: React.FC<AppErrorFallbackProps> = ({
  error,
  retry,
  scope = 'root',
  language,
  onGoHome,
}) => {
  const { colors } = useTheme();
  const lang = detectFallbackLanguage(language);
  const [supportCode, setSupportCode] = useState<string>(() => buildSupportCode(null));
  const [supportPhone, setSupportPhone] = useState<string | null>(null);

  useEffect(() => {
    const eventId = captureMonitoringException(error, { boundaryScope: scope }) as
      | string
      | undefined;
    const code = buildSupportCode(eventId);
    setSupportCode(code);
    void persistSupportCode(code);

    let active = true;
    PlatformSwitchesRepository.getPublicSwitches()
      .then((sw) => {
        if (!active) return;
        setSupportPhone(sw.supportContact?.phone || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [error, scope]);

  const handleGoHome = () => {
    if (onGoHome) {
      onGoHome();
      return;
    }
    try {
      const { router } = require('expo-router');
      if (router && typeof router.replace === 'function') {
        router.replace('/');
        return;
      }
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.appBackground }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.cardElevated, borderColor: colors.border },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: colors.primarySoft }]}>
          <Icon name="warning" size={28} color={colors.primary} />
        </View>

        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {translate(scope === 'root' ? 'oopsTitle' : 'pageErrorTitle', lang)}
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {translate('oopsBody', lang)}
        </Text>

        {__DEV__ && error?.message ? (
          <Text style={[styles.devMsg, { color: colors.error }]} numberOfLines={3}>
            {error.message}
          </Text>
        ) : null}

        <View style={styles.actionsRow}>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={retry}
          >
            <Text style={[styles.primaryBtnText, { color: colors.textInverse }]}>
              {translate('oopsRetry', lang)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.secondaryBtn, { borderColor: colors.border }]}
            onPress={handleGoHome}
          >
            <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>
              {translate('oopsGoHome', lang)}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.supportBox, { borderTopColor: colors.divider }]}>
          <Text style={[styles.supportText, { color: colors.textMuted }]}>
            {translate('oopsSupportCode', lang).replace('{{code}}', supportCode)}
          </Text>
          {supportPhone ? (
            <TouchableOpacity onPress={() => void Linking.openURL(`tel:${supportPhone}`)}>
              <Text style={[styles.contactLink, { color: colors.primary }]}>
                {supportPhone}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
};

interface ReactBoundaryProps {
  children: React.ReactNode;
  scope?: string;
  language?: 'en' | 'sw';
  onErrorCaptured?: (_err: Error) => void;
}

interface ReactBoundaryState {
  error: Error | null;
}

export class ReactErrorBoundary extends Component<ReactBoundaryProps, ReactBoundaryState> {
  public state: ReactBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): ReactBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error): void {
    this.props.onErrorCaptured?.(error);
  }

  public render(): React.ReactNode {
    if (this.state.error) {
      return (
        <AppErrorFallback
          error={this.state.error}
          scope={this.props.scope}
          language={this.props.language}
          retry={() => this.setState({ error: null })}
        />
      );
    }
    return this.props.children;
  }
}

export function createRouteErrorBoundary(scope: string) {
  return function RouteErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
    return <AppErrorFallback error={error} retry={retry} scope={scope} />;
  };
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: Radii.lg,
    borderWidth: 1,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...Typography.heading,
    textAlign: 'center',
  },
  subtitle: {
    ...Typography.body,
    textAlign: 'center',
  },
  devMsg: {
    ...Typography.caption,
    textAlign: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    width: '100%',
    marginTop: Spacing.xs,
  },
  primaryBtn: {
    flex: 1,
    borderRadius: Radii.md,
    paddingVertical: Spacing.sm + 2,
    alignItems: 'center',
  },
  primaryBtnText: {
    ...Typography.label,
  },
  secondaryBtn: {
    flex: 1,
    borderRadius: Radii.md,
    borderWidth: 1,
    paddingVertical: Spacing.sm + 2,
    alignItems: 'center',
  },
  secondaryBtnText: {
    ...Typography.label,
  },
  supportBox: {
    width: '100%',
    borderTopWidth: 1,
    paddingTop: Spacing.md,
    alignItems: 'center',
    gap: 4,
  },
  supportText: {
    ...Typography.caption,
    textAlign: 'center',
  },
  contactLink: {
    ...Typography.label,
  },
});
