import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { useLanguage } from '../../context/LanguageContext';
import { PushNotificationService } from '../../services/pushNotifications.service';
import { InAppBannerHost } from './InAppBannerHost';
import { SoftAskSheet } from './SoftAskSheet';

export const NotificationRootHost: React.FC = () => {
  const { language } = useLanguage();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void PushNotificationService.setupNotificationChannels(language);
    void PushNotificationService.registerNotificationCategories(language);
  }, [language]);

  return (
    <>
      <InAppBannerHost />
      <SoftAskSheet />
    </>
  );
};
