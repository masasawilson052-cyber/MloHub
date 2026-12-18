import { log } from '../../lib/log';
import { BranchEditorModal } from './branches/BranchEditorModal';
import { createStyles } from './branches/branchManagerStyles';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Switch,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../theme/colors';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { RestaurantBranch } from '../../types/domain';
import { BranchRepository } from '../../repositories/branches.repository';
import { Button } from '../ui/Button';
import { BranchLocationPickerModal } from './BranchLocationPickerModal';

import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { translate } from '../../i18n/translate';

export interface BranchManagerProps {
  restaurantId: string;
  branches: RestaurantBranch[];
  onBranchUpdated: () => Promise<void> | void;
  language?: 'en' | 'sw';
}

export const BranchManager: React.FC<BranchManagerProps> = ({
  restaurantId,
  branches,
  onBranchUpdated,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<RestaurantBranch | null>(null);
  const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
  const [showAdvancedGps, setShowAdvancedGps] = useState(false);

  // Form Fields
  const [name, setName] = useState('');
  const [region, setRegion] = useState('Dar es Salaam');
  const [district, setDistrict] = useState('');
  const [ward, setWard] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleLocationPicked = (loc: {
    region: string;
    district: string;
    ward: string;
    address: string;
    latitude: number;
    longitude: number;
  }) => {
    setRegion(loc.region);
    setDistrict(loc.district);
    setWard(loc.ward);
    setAddress(loc.address);
    setLatStr(String(loc.latitude));
    setLngStr(String(loc.longitude));
  };

  const openAddModal = () => {
    setEditingBranch(null);
    setName('');
    setRegion('Dar es Salaam');
    setDistrict('Kinondoni');
    setWard('');
    setAddress('');
    setPhone('');
    setLatStr('');
    setLngStr('');
    setIsActive(true);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const openEditModal = (branch: RestaurantBranch) => {
    setEditingBranch(branch);
    setName(branch.name || '');
    setRegion(branch.region || 'Dar es Salaam');
    setDistrict(branch.district || '');
    setWard(branch.ward || '');
    setAddress(branch.address || '');
    setPhone(branch.phone || '');
    setLatStr(branch.latitude != null ? String(branch.latitude) : '');
    setLngStr(branch.longitude != null ? String(branch.longitude) : '');
    setIsActive(branch.isActive ?? true);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    setErrorMsg(null);

    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedName) {
      setErrorMsg(translate("restaurant.branchManager.branchNameIsRequired", language));
      return;
    }
    if (!trimmedAddress) {
      setErrorMsg(translate("restaurant.branchManager.streetAddressIsRequired", language));
      return;
    }
    if (!trimmedPhone) {
      setErrorMsg(translate("restaurant.branchManager.contactPhoneIsRequired", language));
      return;
    }

    const latitude = latStr.trim() ? parseFloat(latStr.trim()) : undefined;
    const longitude = lngStr.trim() ? parseFloat(lngStr.trim()) : undefined;

    if (latStr.trim() && isNaN(latitude as number)) {
      setErrorMsg(translate("restaurant.branchManager.invalidLatitudeValue", language));
      return;
    }
    if (lngStr.trim() && isNaN(longitude as number)) {
      setErrorMsg(translate("restaurant.branchManager.invalidLongitudeValue", language));
      return;
    }

    setIsSaving(true);
    try {
      if (editingBranch) {
        // Update existing branch
        await BranchRepository.update(editingBranch.id, {
          name: trimmedName,
          region: region.trim() || 'Dar es Salaam',
          district: district.trim() || undefined,
          ward: ward.trim() || undefined,
          address: trimmedAddress,
          phone: trimmedPhone,
          latitude,
          longitude,
          isActive,
        });
      } else {
        // Create new branch
        await BranchRepository.create({
          restaurantId,
          name: trimmedName,
          region: region.trim() || 'Dar es Salaam',
          district: district.trim() || undefined,
          ward: ward.trim() || undefined,
          address: trimmedAddress,
          phone: trimmedPhone,
          latitude,
          longitude,
          isActive,
        });
      }

      setIsModalOpen(false);
      await onBranchUpdated();
    } catch (err: any) {
      log.error('[BranchManager] Save error:', err);
      setErrorMsg(err?.message || (translate("restaurant.branchManager.failedToSaveBranch", language)));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <Text style={styles.title}>
            {translate("restaurant.branchManager.restaurantBranches", language)}
          </Text>
          <Text style={styles.subtitle}>
            {translate("restaurant.branchManager.atLeastOneActive", language)}
          </Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={openAddModal} activeOpacity={0.8}>
          <Ionicons name="add" size={18} color={colors.white} />
          <Text style={styles.addBtnText}>
            {translate("restaurant.branchManager.addBranch", language)}
          </Text>
        </TouchableOpacity>
      </View>

      {branches.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="business-outline" size={36} color={colors.textMuted} style={{ marginBottom: Spacing.sm }} />
          <Text style={styles.emptyTitle}>
            {translate("restaurant.branchManager.noBranchesAddedYet", language)}
          </Text>
          <Text style={styles.emptyDesc}>
            {translate("restaurant.branchManager.clickAddBranchTo", language)}
          </Text>
        </View>
      ) : (
        <View style={styles.branchList}>
          {branches.map((b) => (
            <View key={b.id} style={styles.branchCard}>
              <View style={styles.branchHeader}>
                <View style={styles.branchNameRow}>
                  <Text style={styles.branchName}>{b.name}</Text>
                  <View style={[styles.statusBadge, b.isActive ? styles.statusActive : styles.statusInactive]}>
                    <Text style={[styles.statusText, b.isActive ? styles.statusTextActive : styles.statusTextInactive]}>
                      {b.isActive
                        ? (translate("restaurant.branchManager.active", language))
                        : (translate("restaurant.branchManager.inactive", language))}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => openEditModal(b)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="pencil" size={16} color={colors.primary} />
                  <Text style={styles.editBtnText}>
                    {translate("restaurant.branchManager.edit", language)}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.branchDetails}>
                <View style={styles.detailRow}>
                  <Ionicons name="location-outline" size={14} color={colors.textMuted} style={styles.detailIcon} />
                  <Text style={styles.detailText}>
                    {[b.address, b.ward, b.district, b.region].filter(Boolean).join(', ')}
                  </Text>
                </View>

                {b.phone ? (
                  <View style={styles.detailRow}>
                    <Ionicons name="call-outline" size={14} color={colors.textMuted} style={styles.detailIcon} />
                    <Text style={styles.detailText}>{b.phone}</Text>
                  </View>
                ) : null}

                {b.latitude != null && b.longitude != null ? (
                  <View style={styles.detailRow}>
                    <Ionicons name="navigate-outline" size={14} color={colors.textMuted} style={styles.detailIcon} />
                    <Text style={styles.coordText}>{translate("portal.ui.gps")}{' '}{b.latitude.toFixed(4)}, {b.longitude.toFixed(4)}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      )}

      <BranchEditorModal
        isModalOpen={isModalOpen} setIsModalOpen={setIsModalOpen} editingBranch={editingBranch}
        errorMsg={errorMsg} setIsLocationPickerOpen={setIsLocationPickerOpen}
        name={name} setName={setName} region={region} setRegion={setRegion}
        district={district} setDistrict={setDistrict} ward={ward} setWard={setWard}
        address={address} setAddress={setAddress} phone={phone} setPhone={setPhone}
        showAdvancedGps={showAdvancedGps} setShowAdvancedGps={setShowAdvancedGps}
        latStr={latStr} setLatStr={setLatStr} lngStr={lngStr} setLngStr={setLngStr}
        isActive={isActive} setIsActive={setIsActive} isSaving={isSaving} handleSave={handleSave}
        language={language} colors={colors} styles={styles}
      />
      <BranchLocationPickerModal
        visible={isLocationPickerOpen}
        onClose={() => setIsLocationPickerOpen(false)}
        onSelectLocation={handleLocationPicked}
        initialCoordinates={{
          latitude: latStr ? parseFloat(latStr) : undefined,
          longitude: lngStr ? parseFloat(lngStr) : undefined,
        }}
        language={language}
      />
    </View>
  );
};
