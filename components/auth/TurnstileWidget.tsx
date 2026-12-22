import React, { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';

interface TurnstileWidgetProps {
  onToken: (_token: string) => void;
  resetKey?: number;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({ onToken, resetKey: _resetKey = 0 }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const siteKey = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY || '';

  useEffect(() => {
    if (Platform.OS !== 'web' || !siteKey || typeof document === 'undefined' || !containerRef.current) {
      return;
    }

    const renderWidget = () => {
      const ts = (window as any).turnstile;
      if (!ts || !containerRef.current) return;
      containerRef.current.innerHTML = '';
      ts.render(containerRef.current, {
        sitekey: siteKey,
        callback: (token: string) => onToken(token),
        'expired-callback': () => onToken(''),
      });
    };

    if ((window as any).turnstile) {
      renderWidget();
      return;
    }

    const scriptId = 'cf-turnstile-script';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = renderWidget;
      document.head.appendChild(script);
    }
  }, [siteKey, onToken]);

  if (Platform.OS !== 'web' || !siteKey) {
    return null;
  }

  return (
    <View style={{ marginVertical: 8, alignItems: 'center' }}>
      <div ref={containerRef} />
    </View>
  );
};
