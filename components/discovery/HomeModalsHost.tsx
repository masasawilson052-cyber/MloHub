import React, { Suspense } from 'react';

const LocationModal = React.lazy(() =>
  import('../LocationModal').then((m) => ({ default: m.LocationModal }))
);
const WelcomeSheet = React.lazy(() =>
  import('../WelcomeSheet').then((m) => ({ default: m.WelcomeSheet }))
);

interface HomeModalsHostProps {
  isLocationModalOpen: boolean;
  onCloseLocationModal: () => void;
  shouldShowWelcome: boolean;
  onChooseAreaFromWelcome: () => void;
  onCompleteWelcome: () => Promise<void>;
}

export const HomeModalsHost: React.FC<HomeModalsHostProps> = ({
  isLocationModalOpen,
  onCloseLocationModal,
  shouldShowWelcome,
  onChooseAreaFromWelcome,
  onCompleteWelcome,
}) => (
  <>
    {isLocationModalOpen ? (
      <Suspense fallback={null}>
        <LocationModal visible={isLocationModalOpen} onClose={onCloseLocationModal} />
      </Suspense>
    ) : null}
    {shouldShowWelcome ? (
      <Suspense fallback={null}>
        <WelcomeSheet
          visible={shouldShowWelcome}
          onChooseArea={onChooseAreaFromWelcome}
          onStart={onCompleteWelcome}
          onClose={onCompleteWelcome}
        />
      </Suspense>
    ) : null}
  </>
);
