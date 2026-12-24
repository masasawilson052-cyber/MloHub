import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler } from 'react-native';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { computeSnapOffsets, resolveSheetDragEnd } from './sheetGestureMath';

export {
  computeSnapOffsets,
  resolveSheetDragEnd,
  type SheetDragEndInput,
  type SheetDragEndResult,
} from './sheetGestureMath';

export interface UseSheetGestureOptions {
  visible: boolean;
  onClose: () => void;
  maxHeight: number;
  measuredHeight?: number;
  snapPoints?: number[];
  initialSnap?: number;
  onSnapChange?: (_index: number) => void;
}

export function useSheetGesture({
  visible,
  onClose,
  maxHeight,
  measuredHeight = 0,
  snapPoints,
  initialSnap = 0,
  onSnapChange,
}: UseSheetGestureOptions) {
  const reducedMotion = useReducedMotion();
  const translateY = useRef(new Animated.Value(0)).current;
  const effectiveHeight = measuredHeight > 0 ? measuredHeight : maxHeight;

  const snapOffsets = useMemo(
    () => computeSnapOffsets(snapPoints, effectiveHeight),
    [snapPoints, effectiveHeight]
  );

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
    if (visible && effectiveHeight > 0) {
      setSnapIndex(clampedInitial);
      translateY.setValue(snapOffsets[clampedInitial] ?? 0);
    }
  }, [visible, effectiveHeight, clampedInitial, snapOffsets, translateY]);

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
