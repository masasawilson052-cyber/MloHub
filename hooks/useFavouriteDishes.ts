import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { FavouritesRepository } from '../repositories/favourites.repository';

export function useFavouriteDishes() {
  const { isAuthenticated } = useAuth();
  const [favouriteDishIds, setFavouriteDishIds] = useState<Set<string>>(() => new Set());

  const refresh = useCallback(async () => {
    if (!isAuthenticated) {
      setFavouriteDishIds(new Set());
      return;
    }
    try {
      const res = await FavouritesRepository.getMyFavourites();
      setFavouriteDishIds(new Set(res.dishes.map((d) => d.id)));
    } catch {
      // ignore
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleFavouriteDish = useCallback(async (menuItemId: string): Promise<boolean> => {
    const saved = await FavouritesRepository.toggleDish(menuItemId);
    setFavouriteDishIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(menuItemId);
      else next.delete(menuItemId);
      return next;
    });
    return saved;
  }, []);

  return {
    favouriteDishIds,
    toggleFavouriteDish,
    refreshFavouriteDishes: refresh,
  };
}
