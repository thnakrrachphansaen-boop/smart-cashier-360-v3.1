import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

export type HapticPattern = 'tap' | 'operator' | 'action' | 'success' | 'error';

const HAPTIC_DURATIONS: Record<HapticPattern, number | number[]> = {
  tap: 14,
  operator: 22,
  action: 30,
  success: [28, 35, 50],
  error: [45, 30, 45],
};

let globalHapticEnabled = true;

export function setGlobalHapticEnabled(enabled: boolean): void {
  globalHapticEnabled = enabled;
}

export function isGlobalHapticEnabled(): boolean {
  return globalHapticEnabled;
}

export function isVibrationSupported(): boolean {
  return (
    Capacitor.isNativePlatform() ||
    (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function')
  );
}

function vibrateWebFallback(pattern: HapticPattern): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(HAPTIC_DURATIONS[pattern]);
  } catch {
    // Ignore environments where vibrate is blocked or unsupported
  }
}

export function triggerHaptic(
  pattern: HapticPattern = 'tap',
  enabled: boolean = globalHapticEnabled
): void {
  if (!enabled) return;

  if (Capacitor.isNativePlatform()) {
    const runNative = async () => {
      try {
        if (pattern === 'tap') {
          await Haptics.impact({ style: ImpactStyle.Light });
        } else if (pattern === 'operator') {
          await Haptics.impact({ style: ImpactStyle.Medium });
        } else if (pattern === 'action') {
          await Haptics.impact({ style: ImpactStyle.Heavy });
        } else if (pattern === 'success') {
          await Haptics.notification({ type: NotificationType.Success });
        } else {
          await Haptics.notification({ type: NotificationType.Error });
        }
      } catch {
        vibrateWebFallback(pattern);
      }
    };
    void runNative();
    return;
  }

  vibrateWebFallback(pattern);
}
