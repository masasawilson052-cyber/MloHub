import React, { ReactNode } from 'react';
import { DbProvider } from '../../context/DbContext';
import { AdminPreviewProvider } from '../../context/AdminPreviewContext';
import { NotificationProvider } from '../../context/NotificationContext';
import { CustomerLocationProvider } from '../../context/CustomerLocationContext';
import { CartProvider } from '../../context/CartContext';
import { CartInteractionProvider } from '../../context/CartInteractionContext';

export function CustomerProviders({ children }: { children: ReactNode }) {
  return (
    <DbProvider>
      <AdminPreviewProvider>
        <NotificationProvider>
          <CustomerLocationProvider>
            <CartProvider>
              <CartInteractionProvider>{children}</CartInteractionProvider>
            </CartProvider>
          </CustomerLocationProvider>
        </NotificationProvider>
      </AdminPreviewProvider>
    </DbProvider>
  );
}
