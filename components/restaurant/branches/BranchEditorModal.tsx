import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, Modal, TextInput, Switch, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../../theme/spacing';
import { Radii } from '../../../theme/radius';
import { Typography } from '../../../theme/typography';
import { ThemeColors } from '../../../theme/palettes';
import { translate } from '../../../i18n/translate';

export interface BranchEditorModalProps {
  isModalOpen: boolean;
  setIsModalOpen: (v: boolean) => void;
  editingBranch: any;
  errorMsg: string | null;
  setIsLocationPickerOpen: (v: boolean) => void;
  name: string;
  setName: (v: string) => void;
  region: string;
  setRegion: (v: string) => void;
  district: string;
  setDistrict: (v: string) => void;
  ward: string;
  setWard: (v: string) => void;
  address: string;
  setAddress: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  showAdvancedGps: boolean;
  setShowAdvancedGps: (v: boolean) => void;
  latStr: string;
  setLatStr: (v: string) => void;
  lngStr: string;
  setLngStr: (v: string) => void;
  isActive: boolean;
  setIsActive: (v: boolean) => void;
  isSaving: boolean;
  handleSave: () => void;
  language: 'en' | 'sw';
  colors: ThemeColors;
  styles: any;
}

export const BranchEditorModal: React.FC<BranchEditorModalProps> = ({
  isModalOpen, setIsModalOpen, editingBranch, errorMsg, setIsLocationPickerOpen,
  name, setName, region, setRegion, district, setDistrict, ward, setWard,
  address, setAddress, phone, setPhone, showAdvancedGps, setShowAdvancedGps,
  latStr, setLatStr, lngStr, setLngStr, isActive, setIsActive, isSaving, handleSave,
  language, colors, styles,
}) => (
      <Modal visible={isModalOpen} transparent animationType="fade" onRequestClose={() => setIsModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingBranch
                  ? (translate("restaurant.branchManager.editBranch", language))
                  : (translate("restaurant.branchManager.addNewBranch", language))}
              </Text>
              <TouchableOpacity accessibilityLabel="Action" onPress={() => setIsModalOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={22} color={colors.brandInk} />
              </TouchableOpacity>
            </View>

            {errorMsg ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color={colors.error} style={{ marginRight: 6 }} />
                <Text style={styles.errorBannerText}>{errorMsg}</Text>
              </View>
            ) : null}

            <ScrollView style={styles.formScroll} showsVerticalScrollIndicator={false}>
              {/* Preset / Map Location Picker CTA */}
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingVertical: 12,
                  paddingHorizontal: 14,
                  backgroundColor: colors.successSoft,
                  borderRadius: Radii.lg,
                  borderWidth: 1,
                  borderColor: colors.textPrimary,
                  marginBottom: Spacing.md,
                }}
                onPress={() => setIsLocationPickerOpen(true)}
              >
                <Ionicons name="map-outline" size={18} color={colors.textPrimary} />
                <Text style={{ fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary }}>
                  {translate("restaurant.branchManager.pickLocationFromMap", language)}
                </Text>
              </TouchableOpacity>

              {/* Branch Name */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {translate("restaurant.branchManager.branchName", language)}
                </Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  placeholder={translate("restaurant.branchManager.eGMainBranch", language)}
                  placeholderTextColor={colors.inputPlaceholder}
                />
              </View>

              {/* Region & District */}
              <View style={styles.fieldRow}>
                <View style={[styles.fieldGroup, { flex: 1, marginRight: Spacing.sm }]}>
                  <Text style={styles.fieldLabel}>
                    {translate("restaurant.branchManager.region", language)}
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={region}
                    onChangeText={setRegion}
                    placeholder="Dar es Salaam"
                    placeholderTextColor={colors.inputPlaceholder}
                  />
                </View>

                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>
                    {translate("restaurant.branchManager.district", language)}
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={district}
                    onChangeText={setDistrict}
                    placeholder="Kinondoni"
                    placeholderTextColor={colors.inputPlaceholder}
                  />
                </View>
              </View>

              {/* Ward / Neighborhood */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {translate("restaurant.branchManager.wardNeighborhood", language)}
                </Text>
                <TextInput
                  style={styles.input}
                  value={ward}
                  onChangeText={setWard}
                  placeholder={translate("restaurant.branchManager.eGSinzaMikocheni", language)}
                  placeholderTextColor={colors.inputPlaceholder}
                />
              </View>

              {/* Street Address */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {translate("restaurant.branchManager.streetAddress", language)}
                </Text>
                <TextInput
                  style={styles.input}
                  value={address}
                  onChangeText={setAddress}
                  placeholder={translate("restaurant.branchManager.eGShekilangoRoad", language)}
                  placeholderTextColor={colors.inputPlaceholder}
                />
              </View>

              {/* Contact Phone */}
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {translate("restaurant.branchManager.branchContactPhone", language)}
                </Text>
                <TextInput
                  style={styles.input}
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="07XXXXXXXX"
                  keyboardType="phone-pad"
                  placeholderTextColor={colors.inputPlaceholder}
                />
              </View>

              {/* Collapsible Advanced GPS Section */}
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                  backgroundColor: colors.surfaceInteractive,
                  borderRadius: Radii.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  marginBottom: Spacing.sm,
                }}
                onPress={() => setShowAdvancedGps(!showAdvancedGps)}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name={showAdvancedGps ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textSecondary} />
                  <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>
                    {translate("restaurant.branchManager.advancedGpsCoordinates", language)}
                  </Text>
                </View>
                {latStr && lngStr ? (
                  <View style={{ backgroundColor: colors.successSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: Radii.sm }}>
                    <Text style={{ fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.textPrimary }}>{translate("portal.ui.gpsSet", language)}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>

              {showAdvancedGps && (
                <View style={styles.fieldRow}>
                  <View style={[styles.fieldGroup, { flex: 1, marginRight: Spacing.sm }]}>
                    <Text style={styles.fieldLabel}>
                      {translate("restaurant.branchManager.latitudeGps", language)}
                    </Text>
                    <TextInput
                      style={styles.input}
                      value={latStr}
                      onChangeText={setLatStr}
                      placeholder="-6.7645"
                      keyboardType="numeric"
                      placeholderTextColor={colors.inputPlaceholder}
                    />
                  </View>

                  <View style={[styles.fieldGroup, { flex: 1 }]}>
                    <Text style={styles.fieldLabel}>
                      {translate("restaurant.branchManager.longitudeGps", language)}
                    </Text>
                    <TextInput
                      style={styles.input}
                      value={lngStr}
                      onChangeText={setLngStr}
                      placeholder="39.2450"
                      keyboardType="numeric"
                      placeholderTextColor={colors.inputPlaceholder}
                    />
                  </View>
                </View>
              )}

              {/* Active Toggle */}
              <View style={styles.toggleRow}>
                <View style={{ flex: 1, marginRight: Spacing.md }}>
                  <Text style={styles.toggleLabel}>
                    {translate("restaurant.branchManager.branchActive", language)}
                  </Text>
                  <Text style={styles.toggleSub}>
                    {translate("restaurant.branchManager.enableToAllowCustomers", language)}
                  </Text>
                </View>
                <Switch
                  value={isActive}
                  onValueChange={setIsActive}
                  trackColor={{ false: colors.border, true: colors.primary }}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsModalOpen(false)}
                disabled={isSaving}
              >
                <Text style={styles.cancelBtnText}>
                  {translate("restaurant.branchManager.cancel", language)}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.saveBtn, isSaving && { opacity: 0.7 }]}
                onPress={handleSave}
                disabled={isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {translate("restaurant.branchManager.saveBranch", language)}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

);
