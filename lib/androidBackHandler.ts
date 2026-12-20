type CloseSheetFn = () => void;

const openSheetStack: CloseSheetFn[] = [];

export function registerBackSheet(onClose: CloseSheetFn): () => void {
  openSheetStack.push(onClose);
  return () => {
    const idx = openSheetStack.lastIndexOf(onClose);
    if (idx !== -1) openSheetStack.splice(idx, 1);
  };
}

export function clearBackSheetStackForTest(): void {
  openSheetStack.length = 0;
}

export function handleAndroidBackAction(params: {
  isHomeTab: boolean;
  lastHomeBackMs: number | null;
  nowMs: number;
  onExit: () => void;
  onPromptExitAgain: () => void;
}): { handled: boolean; nextLastHomeBackMs: number | null } {
  const topSheet = openSheetStack[openSheetStack.length - 1];
  if (topSheet) {
    openSheetStack.pop();
    topSheet();
    return { handled: true, nextLastHomeBackMs: params.lastHomeBackMs };
  }

  if (params.isHomeTab) {
    if (params.lastHomeBackMs != null && params.nowMs - params.lastHomeBackMs <= 2000) {
      params.onExit();
      return { handled: true, nextLastHomeBackMs: null };
    }
    params.onPromptExitAgain();
    return { handled: true, nextLastHomeBackMs: params.nowMs };
  }

  return { handled: false, nextLastHomeBackMs: params.lastHomeBackMs };
}
