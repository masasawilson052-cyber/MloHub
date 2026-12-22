import { useSavedFirst } from './useSavedFirst';
import { CustomerAddressesRepository } from '../repositories/customerAddresses.repository';
import { FavouritesRepository } from '../repositories/favourites.repository';
import { PaymentNumbersRepository } from '../repositories/paymentNumbers.repository';
import { CACHE_TTL_MS } from '../services/offlineCacheLogic';

export function useProfileSummary(userId?: string, enabled: boolean = false) {
  return useSavedFirst(
    `profile_summary_${userId || 'anon'}`,
    async () => {
      const [favs, addrs, pays] = await Promise.all([
        FavouritesRepository.getMyFavourites(),
        CustomerAddressesRepository.list(userId!),
        PaymentNumbersRepository.list(),
      ]);
      return {
        favRestCount: favs.restaurants.length,
        favDishCount: favs.dishes.length,
        addrList: addrs,
        payList: pays,
      };
    },
    { ttlMs: CACHE_TTL_MS.DEFAULT, userScoped: true, enabled: Boolean(enabled && userId) }
  );
}
