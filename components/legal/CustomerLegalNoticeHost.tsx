import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { LegalConsentRepository } from '../../repositories/legalConsent.repository';
import { LegalReacceptModal } from './LegalReacceptModal';

export const CustomerLegalNoticeHost: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const { language } = useLanguage();
  const lang: 'en' | 'sw' = language === 'sw' ? 'sw' : 'en';
  const [visible, setVisible] = useState(false);
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setVisible(false);
      return;
    }
    let active = true;
    LegalConsentRepository.getAcceptanceStatus(null, lang)
      .then((status) => {
        if (!active) return;
        const needs = !status.customer_terms_accepted || !status.privacy_policy_accepted;
        setVersion(status.customer_terms_version || status.privacy_policy_version || null);
        setVisible(needs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated, user?.id, lang]);

  return (
    <LegalReacceptModal
      visible={visible}
      mode="customer"
      version={version}
      dismissible={false}
      onAccept={async () => {
        await LegalConsentRepository.acceptCustomerSignupTerms(lang);
        setVisible(false);
      }}
    />
  );
};
