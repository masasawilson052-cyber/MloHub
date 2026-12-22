import React from 'react';
import { View } from 'react-native';
import type { MeasuredRect } from '../services/cart/cartCore';

export type { MeasuredRect };

export function measureViewRect(
  ref?: React.RefObject<View | null>
): Promise<MeasuredRect | null> {
  return new Promise((resolve) => {
    const node: any = ref?.current;
    if (!node) {
      resolve(null);
      return;
    }

    let settled = false;
    const finish = (rect: MeasuredRect | null) => {
      if (!settled) {
        settled = true;
        resolve(rect);
      }
    };

    const timeoutId = setTimeout(() => finish(null), 120);

    try {
      if (typeof node.measureInWindow === 'function') {
        node.measureInWindow((x: number, y: number, width: number, height: number) => {
          clearTimeout(timeoutId);
          if (
            typeof x === 'number' &&
            typeof y === 'number' &&
            width > 0 &&
            height > 0 &&
            Number.isFinite(x) &&
            Number.isFinite(y)
          ) {
            finish({ x, y, width, height });
          } else {
            finish(null);
          }
        });
        return;
      }

      if (typeof node.getBoundingClientRect === 'function') {
        clearTimeout(timeoutId);
        const rect = node.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) {
          finish({
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
          });
          return;
        }
      }
    } catch {
      // Ignore measurement errors and resolve null
    }

    clearTimeout(timeoutId);
    finish(null);
  });
}
