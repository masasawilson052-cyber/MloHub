import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler } from 'react-native';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { resolveSheetDragEnd } from './sheetGestureMath';

export {
  resolveSheetDragEnd,
  type SheetDragEndInput,
  type SheetDragEndResult,
} from './sheetGestureMath';

export interface UseSheetGestureOptions {
  visible: boolean;
  onClose: () => void;
  maxHeight: number;
  snapPoints?: number[];
  initialSnap?: number;
  onSnapChange?: (_index: number) => void;
}

export function useSheetGesture({
  visible,
  onClose,
  maxHeight,
  snapPoints,
  initialSnap = 0,
  onSnapChange,
}: UseSheetGestureOptions) {
  const reducedMotion = useReducedMotion();
  const translateY = useRef(new Animated.Value(0)).current;

  const snapOffsets = useMemo(() => {
    if (!snapPoints || snapPoints.length === 0) return [0];
    const sorted = [...snapPoints]
      .filter((p) => Number.isFinite(p) && p > 0 && p <= 1)
      .sort((a, b) => a - b);
    if (sorted.length === 0) return [0];
    const maxRatio = sorted[sorted.length - 1];
    return sorted.map((ratio) => Math.max(0, Math.round(maxHeight * (maxRatio - ratio))));
  }, [snapPoints, maxHeight]);

  const clampedInitial = Math.min(Math.max(0, initialSnap), snapOffsets.length - 1);
  const [snapIndex, setSnapIndex] = useState(clampedInitial);

  const animateToOffset = useCallback(
    (offset: number, done?: () => void) => {
      if (reducedMotion) {
        translateY.setValue(offset);
        done?.();
        return;
      }
      Animated.spring(translateY, {
        toValue: offset,
        useNativeDriver: true,
        speed: 24,
        bounciness: 2,
      }).start(() => done?.());
    },
    [reducedMotion, translateY]
  );

  useEffect(() => {
    if (visible) {
      setSnapIndex(clampedInitial);
      translateY.setValue(snapOffsets[clampedInitial] ?? 0);
    }
  }, [visible, clampedInitial, snapOffsets, translateY]);

  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const handleDragUpdate = useCallback(
    (translationY: number) => {
      const baseOffset = snapOffsets[snapIndex] ?? 0;
      translateY.setValue(Math.max(0, baseOffset + translationY));
    },
    [snapIndex, snapOffsets, translateY]
  );

  const handleDragEnd = useCallback(
    (translationY: number, velocityY: number) => {
      const result = resolveSheetDragEnd({
        translationY,
        velocityY,
        currentHeight: maxHeight,
        snapOffsets,
        currentSnapIndex: snapIndex,
      });

      if (result.action === 'dismiss') {
        animateToOffset(result.targetOffset, onClose);
        return;
      }

      setSnapIndex(result.targetSnapIndex);
      onSnapChange?.(result.targetSnapIndex);
      animateToOffset(result.targetOffset);
    },
    [animateToOffset, maxHeight, onClose, onSnapChange, snapIndex, snapOffsets]
  );

  return {
    translateY,
    snapIndex,
    snapOffsets,
    handleDragUpdate,
    handleDragEnd,
  };
}
