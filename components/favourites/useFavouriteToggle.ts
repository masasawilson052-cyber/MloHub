import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { FavouritesRepository } from '../../repositories/favourites.repository';
import { createOptimisticFavouriteToggler } from './favouriteToggleLogic';

export { createOptimisticFavouriteToggler, type FavouriteToggleDeps } from './favouriteToggleLogic';

export function useFavouriteToggle(params: {
  isFavourite: (_id: string) => boolean;
  setLocalFavourite: (_id: string, _saved: boolean) => void;
  kind?: 'DISH' | 'RESTAURANT';
}) {
  const { isAuthenticated } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const router = useRouter();

  const toggle = useCallback(
    (id: string) => {
      const run = createOptimisticFavouriteToggler({
        isAuthenticated,
        promptSignIn: () => {
          router.push('/auth/login');
        },
        isFavourite: params.isFavourite,
        setLocalFavourite: params.setLocalFavourite,
        toggleServer: (targetId) =>
          params.kind === 'RESTAURANT'
            ? Promise.resolve(false)
            : FavouritesRepository.toggleDish(targetId),
        onSavedToast: (targetId) => {
          showToast({
            message: t('favouritesSavedToast'),
            type: 'success',
            actionText: t('favouritesViewAction'),
            onAction: () => router.push('/favourites' as any),
          });
          void targetId;
        },
        onRemovedToast: (targetId) => {
          showToast({
            message: t('favouritesRemovedToast'),
            type: 'info',
            actionText: t('favouritesUndoAction'),
            onAction: () => {
              void FavouritesRepository.toggleDish(targetId).then((restored) => {
                params.setLocalFavourite(targetId, restored);
              });
            },
          });
        },
        onErrorToast: (message) => {
          showToast({ message, type: 'error' });
        },
        t,
      });

      return run(id);
    },
    [isAuthenticated, params, router, showToast, t]
  );

  return { toggle };
}
