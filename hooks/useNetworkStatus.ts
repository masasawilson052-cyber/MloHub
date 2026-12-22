import { useConnection } from './useConnection';

export function useNetworkStatus(): { isOnline: boolean } {
  const { isOnline } = useConnection();
  return { isOnline };
}
