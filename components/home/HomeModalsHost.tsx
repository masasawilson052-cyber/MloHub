import React, { Suspense } from 'react';

const LocationModal = React.lazy(() =>
  import('../LocationModal').then((m) => ({ default: m.LocationModal }))
);

interface HomeModalsHostProps {
  isLocationModalOpen: boolean;
  onCloseLocationModal: () => void;
  shouldShowWelcome?: boolean;
  onChooseAreaFromWelcome?: () => void;
  onCompleteWelcome?: () => Promise<void>;
}

export const HomeModalsHost: React.FC<HomeModalsHostProps> = ({
  isLocationModalOpen,
  onCloseLocationModal,
}) => (
  <>
    {isLocationModalOpen ? (
      <Suspense fallback={null}>
        <LocationModal visible={isLocationModalOpen} onClose={onCloseLocationModal} />
      </Suspense>
    ) : null}
  </>
);
