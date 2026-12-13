import { Typography } from '../../theme/typography';
import React from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { SupportTicketForm } from './SupportTicketForm';
import { translate } from '../../i18n/translate';

interface SupportTicketModalProps {
  visible: boolean;
  orderId?: string | null;
  orderNumber?: string | null;
  onClose: () => void;
}

export const SupportTicketModal: React.FC<SupportTicketModalProps> = ({
  visible,
  orderId,
  orderNumber,
  onClose,
}) => {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const isSw = language === 'sw';

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={[styles.header, { borderBottomColor: colors.divider }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {translate("common.supportTicket.mlohubSupport", isSw ? 'sw' : 'en')}
            </Text>
            <TouchableOpacity accessibilityLabel="Close" onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.body}>
            <SupportTicketForm
              orderId={orderId}
              orderNumber={orderNumber}
              onSubmitted={() => setTimeout(onClose, 1200)}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
  },
  title: { fontSize: Typography.body.fontSize, fontWeight: '800' },
  closeBtn: { padding: 4 },
  body: { padding: 16 },
});
