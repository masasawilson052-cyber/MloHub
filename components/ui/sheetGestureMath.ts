export interface SheetDragEndInput {
  translationY: number;
  velocityY: number;
  currentHeight: number;
  snapOffsets: number[];
  currentSnapIndex: number;
}

export interface SheetDragEndResult {
  action: 'dismiss' | 'snap';
  targetSnapIndex: number;
  targetOffset: number;
}

/**
 * Pure state transition for BottomSheet pan-end gesture.
 * Dismisses on >35% drag-down or fast downward flick (velocityY > 800),
 * otherwise snaps to the closest snap offset.
 */
export function resolveSheetDragEnd(input: SheetDragEndInput): SheetDragEndResult {
  const { translationY, velocityY, currentHeight, snapOffsets, currentSnapIndex } = input;
  const safeHeight = Math.max(1, currentHeight);
  const currentOffset = snapOffsets[currentSnapIndex] ?? 0;
  const draggedOffset = Math.max(0, currentOffset + translationY);

  if (velocityY > 800 || translationY > safeHeight * 0.35) {
    return {
      action: 'dismiss',
      targetSnapIndex: -1,
      targetOffset: safeHeight,
    };
  }

  if (snapOffsets.length <= 1) {
    return {
      action: 'snap',
      targetSnapIndex: 0,
      targetOffset: snapOffsets[0] ?? 0,
    };
  }

  // Flick upward snaps toward most expanded (smallest offset)
  if (velocityY < -600 && currentSnapIndex < snapOffsets.length - 1) {
    const nextIdx = snapOffsets.length - 1;
    return {
      action: 'snap',
      targetSnapIndex: nextIdx,
      targetOffset: snapOffsets[nextIdx],
    };
  }

  let bestIdx = 0;
  let bestDist = Math.abs(draggedOffset - snapOffsets[0]);
  for (let i = 1; i < snapOffsets.length; i += 1) {
    const dist = Math.abs(draggedOffset - snapOffsets[i]);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  return {
    action: 'snap',
    targetSnapIndex: bestIdx,
    targetOffset: snapOffsets[bestIdx],
  };
}
