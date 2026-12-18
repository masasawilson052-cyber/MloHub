import { MloHubDB } from '../../db';
import { RealtimeEventEngine } from '../../db/realtime/eventEngine';

export function getDemoDb() {
  return MloHubDB;
}

export function subscribeDemoRealtimeEvents(refreshState: () => void): () => void {
  const unsubOrders = RealtimeEventEngine.subscribe('orders:*', refreshState);
  const unsubNotif = RealtimeEventEngine.subscribe('notifications:*', refreshState);
  const unsubRestaurants = RealtimeEventEngine.subscribe('restaurants:*', refreshState);
  const unsubAuth = RealtimeEventEngine.subscribe('auth:*', refreshState);

  return () => {
    unsubOrders();
    unsubNotif();
    unsubRestaurants();
    unsubAuth();
  };
}
