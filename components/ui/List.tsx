import React from 'react';
import { FlashList, type FlashListProps } from '@shopify/flash-list';

export type ListProps<T> = FlashListProps<T>;

export function List<T>(props: ListProps<T>) {
  return <FlashList<T> {...props} />;
}
