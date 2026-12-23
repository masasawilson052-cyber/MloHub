import React from 'react';
import { Platform } from 'react-native';
import { getAppPlatformVariant } from '../../lib/appVariant';
import { CustomerProviders } from '../providers/CustomerProviders';
import { TabBarAccessoryProvider } from '../navigation/TabBarAccessoryContext';

export const WebGlobalStyles: React.FC = () =>
  Platform.OS === 'web' ? (
    <style
      // @ts-ignore
      dangerouslySetInnerHTML={{
        __html: `
          html, body, #root { transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease; }
          html[data-theme="dark"] { color-scheme: dark; background-color: #101112; scrollbar-color: #303236 #101112; }
          html[data-theme="light"] { color-scheme: light; background-color: #F7F7F5; scrollbar-color: #D6D9D5 #F7F7F5; }
          input::-ms-reveal, input::-ms-clear { display: none !important; }
          input:focus-visible, textarea:focus-visible, button:focus-visible, [tabindex]:focus-visible { outline: 2px solid #FF5A1F !important; outline-offset: 1px !important; }
        `,
      }}
    />
  ) : null;

export const RootProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const variant = getAppPlatformVariant();
  if (variant === 'partner' || variant === 'admin') {
    return <>{children}</>;
  }
  return (
    <CustomerProviders>
      <TabBarAccessoryProvider>{children}</TabBarAccessoryProvider>
    </CustomerProviders>
  );
};
