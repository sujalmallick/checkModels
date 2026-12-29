"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface UseCopyToClipboardResult {
  copied: boolean;
  copiedKey: string | null;
  copy: (text: string, key?: string) => Promise<boolean>;
  reset: () => void;
}

/**
 * Copies text to the clipboard with auto-expiring feedback and unmount cleanup.
 * Safe when navigator.clipboard is unavailable or permission is denied.
 */
export function useCopyToClipboard(timeoutMs = 1500): UseCopyToClipboardResult {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const reset = useCallback(() => {
    clearTimer();
    setCopiedKey(null);
  }, [clearTimer]);

  const copy = useCallback(
    async (text: string, key = "default"): Promise<boolean> => {
      if (!text) return false;
      try {
        if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
          return false;
        }
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        clearTimer();
        timerRef.current = setTimeout(() => {
          setCopiedKey(null);
          timerRef.current = null;
        }, timeoutMs);
        return true;
      } catch {
        clearTimer();
        setCopiedKey(null);
        return false;
      }
    },
    [clearTimer, timeoutMs],
  );

  return {
    copied: copiedKey !== null,
    copiedKey,
    copy,
    reset,
  };
}
