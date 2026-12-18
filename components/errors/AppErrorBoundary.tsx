import React, { Component, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { translate } from '../../i18n/translate';
import { lightColors } from '../../theme/palettes';
import { Typography } from '../../theme/typography';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { captureMonitoringException } from '../../lib/monitoring';
import { ClientErrorLogger } from '../../services/clientErrorLogger';
import { PlatformSwitchesRepository } from '../../repositories/platformSwitches.repository';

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
    // Ignore storage read failures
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
  const lang = detectFallbackLanguage(language);
  const [supportContact, setSupportContact] = useState<{
    phone: string | null;
    whatsapp: string | null;
    email: string | null;
  }>({ phone: null, whatsapp: null, email: null });

  useEffect(() => {
    captureMonitoringException(error, { boundaryScope: scope });
    void ClientErrorLogger.capture(error, `error_boundary:${scope}`);

    let active = true;
    PlatformSwitchesRepository.getPublicSwitches()
      .then((sw) => {
        if (!active) return;
        setSupportContact({
          phone: sw.supportContact?.phone || null,
          whatsapp: sw.supportContact?.whatsapp || null,
          email: sw.supportContact?.email || null,
        });
      })
      .catch(() => {
        // Never cascade from error screen
      });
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
      // Fallback for web if router is unavailable
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  const hasAnySupportContact = Boolean(
    supportContact.phone || supportContact.whatsapp || supportContact.email
  );

  return (
    <View style={[styles.container, { backgroundColor: lightColors.appBackground }]}>
      <View style={[styles.card, { backgroundColor: lightColors.surface, borderColor: lightColors.border }]}>
        <View style={[styles.iconWrap, { backgroundColor: lightColors.dangerSoft }]}>
          <Ionicons name="alert-circle-outline" size={32} color={lightColors.danger} />
        </View>
        <Text style={[styles.title, { color: lightColors.textPrimary }]}>
          {translate('common.errorBoundary.title', lang)}
        </Text>
        <Text style={[styles.subtitle, { color: lightColors.textSecondary }]}>
          {translate('common.errorBoundary.subtitle', lang)}
        </Text>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.primaryBtn, { backgroundColor: lightColors.primary }]}
            onPress={retry}
          >
            <Text style={[styles.primaryBtnText, { color: lightColors.onPrimary }]}>
              {translate('common.errorBoundary.tryAgain', lang)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            style={[styles.secondaryBtn, { borderColor: lightColors.border }]}
            onPress={handleGoHome}
          >
            <Text style={[styles.secondaryBtnText, { color: lightColors.textPrimary }]}>
              {translate('common.errorBoundary.goHome', lang)}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.supportBox, { borderTopColor: lightColors.border }]}>
          <Text style={[styles.supportText, { color: lightColors.textMuted }]}>
            {hasAnySupportContact
              ? translate('common.errorBoundary.supportHelp', lang)
              : translate('common.errorBoundary.inAppHelpOnly', lang)}
          </Text>
          {supportContact.phone ? (
            <TouchableOpacity onPress={() => void Linking.openURL(`tel:${supportContact.phone}`)}>
              <Text style={[styles.contactLink, { color: lightColors.primary }]}>
                {supportContact.phone}
              </Text>
            </TouchableOpacity>
          ) : null}
          {supportContact.email ? (
            <TouchableOpacity onPress={() => void Linking.openURL(`mailto:${supportContact.email}`)}>
              <Text style={[styles.contactLink, { color: lightColors.primary }]}>
                {supportContact.email}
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
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: Radii.lg,
    borderWidth: 1,
    padding: Spacing.xl,
    alignItems: 'center',
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    ...Typography.title,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  subtitle: {
    ...Typography.body,
    textAlign: 'center',
    marginBottom: Spacing.lg,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    width: '100%',
    justifyContent: 'center',
  },
  primaryBtn: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radii.md,
  },
  primaryBtnText: {
    ...Typography.label,
    fontWeight: '700',
  },
  secondaryBtn: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radii.md,
    borderWidth: 1,
  },
  secondaryBtnText: {
    ...Typography.label,
    fontWeight: '600',
  },
  supportBox: {
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    width: '100%',
    alignItems: 'center',
    gap: 4,
  },
  supportText: {
    ...Typography.caption,
    textAlign: 'center',
  },
  contactLink: {
    ...Typography.caption,
    fontWeight: '600',
  },
});
