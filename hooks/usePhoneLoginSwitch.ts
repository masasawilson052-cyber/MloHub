import { useState, useEffect } from 'react';
import { PlatformSwitchesRepository } from '../repositories/platformSwitches.repository';

/**
 * Reads phone_login_enabled from get_public_platform_switches().
 */
export function usePhoneLoginSwitch(): {
  phoneLoginEnabled: boolean;
  loading: boolean;
} {
  const [phoneLoginEnabled, setPhoneLoginEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    PlatformSwitchesRepository.getPublicSwitches()
      .then((sw) => {
        if (!mounted) return;
        setPhoneLoginEnabled(Boolean(sw.phoneLoginEnabled));
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  return { phoneLoginEnabled, loading };
}
