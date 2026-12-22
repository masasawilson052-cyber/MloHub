export interface FavouriteToggleDeps {
  isAuthenticated: boolean;
  promptSignIn: (_onComplete: () => Promise<void>) => void;
  isFavourite: (_id: string) => boolean;
  setLocalFavourite: (_id: string, _saved: boolean) => void;
  toggleServer: (_id: string) => Promise<boolean>;
  onSavedToast: (_id: string) => void;
  onRemovedToast: (_id: string) => void;
  onErrorToast: (_message: string) => void;
  t: (_key: string, _vars?: Record<string, string | number>) => string;
}

export function createOptimisticFavouriteToggler(deps: FavouriteToggleDeps) {
  return async function executeToggle(id: string): Promise<boolean | null> {
    if (!deps.isAuthenticated) {
      deps.promptSignIn(async () => {
        await executeToggle(id);
      });
      return null;
    }

    const wasSaved = deps.isFavourite(id);
    const optimisticNext = !wasSaved;
    deps.setLocalFavourite(id, optimisticNext);

    try {
      const confirmed = await deps.toggleServer(id);
      deps.setLocalFavourite(id, confirmed);
      if (confirmed) {
        deps.onSavedToast(id);
      } else {
        deps.onRemovedToast(id);
      }
      return confirmed;
    } catch (err: any) {
      deps.setLocalFavourite(id, wasSaved);
      const msg = String(err?.message || '');
      if (msg.includes('FAVOURITE_LIMIT')) {
        deps.onErrorToast(deps.t('favouritesLimitError'));
      } else {
        deps.onErrorToast(msg || deps.t('discoveryLoadError'));
      }
      return null;
    }
  };
}
