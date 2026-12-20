import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { translate } from '../../../i18n/translate';

export interface DeliveryAssigneeChipsProps {
  orderId: string;
  deliveryMembers?: Array<{ id: string; fullName: string }>;
  language: 'en' | 'sw';
  styles: { chipsWrap: any; chip: any; chipText: any };
  onPick: (_deliveryMemberId: string | null) => void;
}

export const DeliveryAssigneeChips: React.FC<DeliveryAssigneeChipsProps> = ({
  deliveryMembers = [],
  language,
  styles,
  onPick,
}) => (
  <View style={styles.chipsWrap}>
    <TouchableOpacity style={styles.chip} onPress={() => onPick(null)} accessibilityRole="button">
      <Text style={styles.chipText}>{translate('portal.delivery.iDeliverMyself', language)}</Text>
    </TouchableOpacity>
    {deliveryMembers.map((m) => (
      <TouchableOpacity key={m.id} style={styles.chip} onPress={() => onPick(m.id)} accessibilityRole="button">
        <Text style={styles.chipText}>{m.fullName}</Text>
      </TouchableOpacity>
    ))}
  </View>
);
