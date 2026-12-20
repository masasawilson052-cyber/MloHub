import { log } from '../../lib/log';
import React, { useState, useEffect, useMemo } from 'react';
import { ScrollView } from 'react-native';
import { Spacing } from '../../theme/spacing';
import { RestaurantEntity } from '../../types/entities';
import { Button } from '../ui/Button';
import { BranchOperationsRepository } from '../../repositories/branchOperations.repository';
import { BranchRepository } from '../../repositories/branches.repository';
import { BranchManager } from './BranchManager';
import { RestaurantBranch } from '../../types/domain';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { useSettingsMedia } from '../../hooks/restaurant/useSettingsMedia';
import { createSettingsStyles } from './settings/settingsStyles';
import { SettingsStatusAndInfoSection } from './settings/SettingsStatusAndInfoSection';
import { SettingsMediaSection } from './settings/SettingsMediaSection';
import { SettingsHoursSection } from './settings/SettingsHoursSection';
import { SettingsOrderSection } from './settings/SettingsOrderSection';
import { BranchScheduleOverridesPanel } from './settings/BranchScheduleOverridesPanel';
import { StampCardSettingsCard } from './settings/StampCardSettingsCard';
import { KitchenAlertsAndPrintingCard } from './settings/KitchenAlertsAndPrintingCard';
import { translate } from '../../i18n/translate';

export type OperatingOverride = 'OPEN' | 'BUSY' | 'PAUSED' | 'CLOSED';

export interface DaySchedule {
  day: string;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
}

export interface RestaurantSettingsProps {
  restaurant: RestaurantEntity;
  branches: RestaurantBranch[] | any[];
  selectedBranchId?: string;
  onSaveProfile: (updates: Partial<RestaurantEntity>) => Promise<void>;
  onUpdateOperatingStatus: (status: OperatingOverride) => Promise<void>;
  onBranchUpdated?: () => Promise<void> | void;
  language?: 'en' | 'sw';
}

const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const getStandardOperatingSchedule = (): DaySchedule[] => [
  { day: 'Monday', isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { day: 'Tuesday', isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { day: 'Wednesday', isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { day: 'Thursday', isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { day: 'Friday', isOpen: true, openTime: '08:00', closeTime: '23:00' },
  { day: 'Saturday', isOpen: true, openTime: '09:00', closeTime: '23:00' },
  { day: 'Sunday', isOpen: true, openTime: '09:00', closeTime: '21:00' },
];

export const RestaurantSettings: React.FC<RestaurantSettingsProps> = ({
  restaurant,
  branches,
  selectedBranchId,
  onSaveProfile,
  onUpdateOperatingStatus,
  onBranchUpdated,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createSettingsStyles(colors), [colors]);
  const { showToast } = useToast();
  const { t } = useLanguage();
  const activeBranch = branches.find((b) => b.id === selectedBranchId) || null;
  const activeBranchId = activeBranch?.id;

  const [hasConfiguredHours, setHasConfiguredHours] = useState(false);
  const [operatingStatus, setOperatingStatus] = useState<OperatingOverride>(restaurant.isOpen ? 'OPEN' : 'CLOSED');
  const [name, setName] = useState(restaurant.name || '');
  const [phone, setPhone] = useState(restaurant.phone || '');
  const [neighborhood, setNeighborhood] = useState(restaurant.neighborhood || '');
  const [schedule, setSchedule] = useState<DaySchedule[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingHours, setIsSavingHours] = useState(false);
  const [isSavingInfo, setIsSavingInfo] = useState(false);

  const media = useSettingsMedia({ restaurant, language, onSaveProfile, showToast, t });

  useEffect(() => {
    if (!activeBranchId) {
      setHasConfiguredHours(false);
      setSchedule([]);
      return;
    }

    BranchOperationsRepository.getBranchOperationalStatus(activeBranchId)
      .then((st) => {
        if (st?.mode) setOperatingStatus(st.mode as OperatingOverride);
      })
      .catch((e) => log.warn('[RestaurantSettings] getBranchOperationalStatus error:', e));

    BranchOperationsRepository.getOperatingHours(activeBranchId)
      .then((hours) => {
        if (hours && hours.length > 0) {
          setHasConfiguredHours(true);
          const mapped = DAYS_OF_WEEK.map((dayName, dayIdx) => {
            const h = hours.find((x) => x.dayOfWeek === dayIdx);
            if (h) {
              return {
                day: dayName,
                isOpen: !h.isClosed,
                openTime: h.opensAt ? h.opensAt.substring(0, 5) : '08:00',
                closeTime: h.closesAt ? h.closesAt.substring(0, 5) : '22:00',
              };
            }
            return { day: dayName, isOpen: false, openTime: '08:00', closeTime: '22:00' };
          });
          setSchedule(mapped);
        } else {
          setHasConfiguredHours(false);
          setSchedule([]);
        }
      })
      .catch((e) => {
        log.warn('[RestaurantSettings] getOperatingHours error:', e);
        setHasConfiguredHours(false);
        setSchedule([]);
      });
  }, [activeBranchId]);

  useEffect(() => {
    setName(restaurant.name || '');
    setPhone(restaurant.phone || activeBranch?.phone || restaurant.payoutPhoneNumber || '');
    setNeighborhood(restaurant.neighborhood || '');
  }, [restaurant, activeBranch]);

  const persistBranchHours = async (branchId: string, scheduleToSave: DaySchedule[]) => {
    const hoursToSave = scheduleToSave.map((d, index) => {
      const dayIndex = DAYS_OF_WEEK.indexOf(d.day);
      return {
        dayOfWeek: dayIndex >= 0 ? dayIndex : index,
        opensAt: d.openTime ? `${d.openTime}:00` : '08:00:00',
        closesAt: d.closeTime ? `${d.closeTime}:00` : '22:00:00',
        isClosed: !d.isOpen,
      };
    });
    await BranchOperationsRepository.upsertOperatingHours(branchId, hoursToSave);

    const hoursObj: Record<string, string> = {};
    scheduleToSave.forEach((s) => {
      if (s.isOpen) hoursObj[s.day.toLowerCase()] = `${s.openTime}-${s.closeTime}`;
    });
    await BranchRepository.update(branchId, { openingHours: hoursObj }).catch((e) =>
      log.warn('[RestaurantSettings] BranchRepository.update hours error:', e)
    );
  };

  const handleStatusChange = async (newStatus: OperatingOverride) => {
    setOperatingStatus(newStatus);
    await onUpdateOperatingStatus(newStatus);
    showToast({ message: newStatus === 'OPEN' ? t('portalStoreOpened') : t('portalStorePaused'), type: 'success' });
  };

  const handleSaveAll = async () => {
    try {
      setIsSaving(true);
      await onSaveProfile({
        name,
        phone,
        neighborhood,
        logoUrl: media.logoUrl,
        coverImageUrl: media.coverImageUrl,
        foodSpotPhotos: media.foodSpotPhotos,
      });

      if (activeBranchId) {
        if (phone) {
          await BranchRepository.update(activeBranchId, { phone } as any).catch((e) =>
            log.warn('[RestaurantSettings] Branch phone sync notice:', e)
          );
        }
        await persistBranchHours(activeBranchId, schedule);
        setHasConfiguredHours(true);
      }

      if (onBranchUpdated) await onBranchUpdated();
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveHoursOnly = async () => {
    if (!activeBranchId) {
      showToast({
        message:
          translate("restaurant.restaurantSettings.pleaseSelectOrAdd", language),
        type: 'warning',
      });
      return;
    }
    try {
      setIsSavingHours(true);
      const scheduleToSave = schedule.length > 0 ? schedule : getStandardOperatingSchedule();
      await persistBranchHours(activeBranchId, scheduleToSave);
      if (schedule.length === 0) setSchedule(scheduleToSave);
      setHasConfiguredHours(true);
      if (onBranchUpdated) await onBranchUpdated();
      showToast({ message: t('portalHoursSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setIsSavingHours(false);
    }
  };

  const handleSaveInfoOnly = async () => {
    try {
      setIsSavingInfo(true);
      await onSaveProfile({ name, phone, neighborhood });
      if (activeBranchId && phone) {
        await BranchRepository.update(activeBranchId, { phone } as any).catch((e) =>
          log.warn('[RestaurantSettings] Branch phone sync notice:', e)
        );
      }
      if (onBranchUpdated) await onBranchUpdated();
      showToast({ message: t('portalSettingsSaved'), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || t('portalSettingsSaveFailed'), type: 'error' });
    } finally {
      setIsSavingInfo(false);
    }
  };

  const toggleDayOpen = (index: number) => {
    setSchedule((prev) => prev.map((d, i) => (i === index ? { ...d, isOpen: !d.isOpen } : d)));
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.container}>
      <SettingsStatusAndInfoSection
        styles={styles}
        colors={colors}
        language={language}
        operatingStatus={operatingStatus}
        onStatusChange={handleStatusChange}
        name={name}
        onChangeName={setName}
        phone={phone}
        onChangePhone={setPhone}
        neighborhood={neighborhood}
        onChangeNeighborhood={setNeighborhood}
        isSavingInfo={isSavingInfo}
        onSaveInfoOnly={handleSaveInfoOnly}
      />

      <SettingsMediaSection
        styles={styles}
        colors={colors}
        language={language}
        logoUrl={media.logoUrl}
        coverImageUrl={media.coverImageUrl}
        foodSpotPhotos={media.foodSpotPhotos}
        uploadingTarget={media.uploadingTarget}
        onUploadLogo={media.handleUploadLogo}
        onRemoveLogo={media.handleRemoveLogo}
        onUploadCover={media.handleUploadCover}
        onRemoveCover={media.handleRemoveCover}
        onAddGalleryPhoto={media.handleAddGalleryPhoto}
        onRemoveGalleryPhoto={media.handleRemoveGalleryPhoto}
      />

      <BranchManager
        restaurantId={restaurant.id}
        branches={branches}
        onBranchUpdated={onBranchUpdated || (() => {})}
        language={language}
      />

      <SettingsOrderSection
        branch={activeBranch}
        language={language}
        onUpdated={onBranchUpdated}
      />

      <SettingsHoursSection
        styles={styles}
        colors={colors}
        language={language}
        activeBranch={activeBranch}
        hasConfiguredHours={hasConfiguredHours}
        schedule={schedule}
        isSavingHours={isSavingHours}
        onApplyStandardSchedule={() => {
          setSchedule(getStandardOperatingSchedule());
          setHasConfiguredHours(true);
        }}
        onToggleDayOpen={toggleDayOpen}
        onSaveHoursOnly={handleSaveHoursOnly}
      />

      {activeBranchId ? (
        <BranchScheduleOverridesPanel branchId={activeBranchId} language={language} />
      ) : null}

      <KitchenAlertsAndPrintingCard restaurantId={restaurant.id} />

      <StampCardSettingsCard restaurantId={restaurant.id} />

      <Button
        title={isSaving ? 'Saving Changes...' : 'Save All Settings'}
        onPress={handleSaveAll}
        loading={isSaving}
        variant="primary"
        size="lg"
        fullWidth={true}
        style={{ marginBottom: Spacing.xl }}
      />
    </ScrollView>
  );
};
