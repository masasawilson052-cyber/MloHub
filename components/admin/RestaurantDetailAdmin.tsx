import { Typography } from '../../theme/typography';
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { RestaurantEntity } from '../../types/entities';
import { RestaurantRepository } from '../../repositories';
import { RestaurantLaunchReadiness } from '../../types/domain';
import { LaunchReviewCards } from './launch-review/LaunchReviewCards';
import { LaunchReviewDecisionBar } from './launch-review/LaunchReviewDecisionBar';
import { RestaurantActionPanel } from './restaurant-detail/RestaurantActionPanel';

interface RestaurantDetailAdminProps {
  restaurant: RestaurantEntity | null;
  visible: boolean;
  onClose: () => void;
  onSuspend: (restaurantId: string, reason: string) => Promise<void>;
  onReactivate: (restaurantId: string) => Promise<void>;
  onDelete?: (restaurantId: string) => Promise<void>;
  onArchive?: (restaurantId: string, reason: string) => Promise<void>;
  onUnarchive?: (restaurantId: string) => Promise<void>;
  onApproveLaunch?: (restaurantId: string) => Promise<void>;
  onRequestLaunchCorrections?: (restaurantId: string, reason: string) => Promise<void>;
  language?: 'en' | 'sw';
}

export const RestaurantDetailAdmin: React.FC<RestaurantDetailAdminProps> = ({
  restaurant,
  visible,
  onClose,
  onSuspend,
  onReactivate,
  onDelete,
  onArchive,
  onUnarchive,
  onApproveLaunch,
  onRequestLaunchCorrections,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const isSw = language === 'sw';
  const [readiness, setReadiness] = useState<RestaurantLaunchReadiness | null>(null);
  const [loadingReadiness, setLoadingReadiness] = useState(false);

  const fetchReadiness = useCallback(async () => {
    if (!restaurant?.id) return;
    setLoadingReadiness(true);
    try {
      setReadiness(await RestaurantRepository.getLaunchReadiness(restaurant.id));
    } catch {
      setReadiness(null);
    } finally {
      setLoadingReadiness(false);
    }
  }, [restaurant?.id]);

  useEffect(() => {
    if (visible && restaurant?.id) {
      void fetchReadiness();
    } else {
      setReadiness(null);
    }
  }, [visible, restaurant?.id, fetchReadiness]);

  if (!restaurant) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.appBackground, borderColor: colors.border }]}>
          <View style={[styles.header, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{restaurant.name}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: Typography.caption.fontSize }}>
                {restaurant.address || 'Dar es Salaam'} • {restaurant.verificationStatus || 'PENDING'}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            {loadingReadiness ? (
              <ActivityIndicator color={colors.primary} />
            ) : readiness ? (
              <>
                <LaunchReviewCards
                  restaurant={restaurant}
                  readiness={readiness}
                  loading={loadingReadiness}
                  colors={colors}
                  onRefreshReadiness={() => void fetchReadiness()}
                  language={language}
                />
                {onApproveLaunch && onRequestLaunchCorrections && (
                  <LaunchReviewDecisionBar
                    restaurantId={restaurant.id}
                    restaurantName={restaurant.name}
                    isPublished={Boolean((restaurant as any).isPublished)}
                    readiness={readiness}
                    colors={colors}
                    onApproveLaunch={onApproveLaunch}
                    onRequestLaunchCorrections={onRequestLaunchCorrections}
                    onDone={onClose}
                    language={language}
                  />
                )}
              </>
            ) : null}

            <RestaurantActionPanel
              restaurant={restaurant}
              onSuspend={onSuspend}
              onReactivate={onReactivate}
              onArchive={onArchive}
              onUnarchive={onUnarchive}
              onDelete={onDelete}
              onDone={onClose}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { height: '90%', borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, gap: 10 },
  title: { fontSize: Typography.heading.fontSize, fontWeight: '900' },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
});
