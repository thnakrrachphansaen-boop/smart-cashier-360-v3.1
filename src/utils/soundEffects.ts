export type CalcSoundType =
  | 'digit'
  | 'operator'
  | 'delete'
  | 'clear'
  | 'equals'
  | 'paymentSuccess';

const LS_KEYPAD_VOLUME = 'keypadVolume';
let audioCtx: AudioContext | null = null;
let globalCalcSoundEnabled = true;
let globalKeypadVolume = (() => {
  try {
    const stored = Number(localStorage.getItem(LS_KEYPAD_VOLUME));
    return Number.isFinite(stored) ? Math.max(0, Math.min(100, stored)) : 60;
  } catch { return 60; }
})();

export function setGlobalCalcSoundEnabled(enabled: boolean): void {
  globalCalcSoundEnabled = enabled;
}

export function isGlobalCalcSoundEnabled(): boolean {
  return globalCalcSoundEnabled;
}

export function getKeypadVolume(): number {
  return globalKeypadVolume;
}

export function setKeypadVolume(value: number): void {
  globalKeypadVolume = Math.max(0, Math.min(100, Math.round(value)));
  try { localStorage.setItem(LS_KEYPAD_VOLUME, String(globalKeypadVolume)); } catch { /* storage unavailable */ }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
  delaySec = 0,
  volumeScale = 1
): void {
  try {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak * volumeScale, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  } catch {
    // Ignore audio context errors gracefully
  }
}

/**
 * Play crisp keypad & POS confirmation tones via Web Audio API.
 * Uses audio tones only so it never cancels or blocks speechSynthesis / native TTS.
 */
export function playCalcSound(
  sound: CalcSoundType,
  enabled: boolean = globalCalcSoundEnabled
): void {
  if (!enabled || !globalCalcSoundEnabled || globalKeypadVolume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const volume = globalKeypadVolume / 100;

  switch (sound) {
    case 'digit':
      playTone(ctx, 880, 620, 0.035, 0.06, 'sine', 0, volume);
      break;
    case 'operator':
      playTone(ctx, 640, 520, 0.045, 0.065, 'triangle', 0, volume);
      break;
    case 'delete':
      playTone(ctx, 460, 310, 0.045, 0.065, 'sine', 0, volume);
      break;
    case 'clear':
      playTone(ctx, 520, 340, 0.045, 0.06, 'triangle', 0, volume);
      playTone(ctx, 380, 260, 0.055, 0.05, 'triangle', 0.05, volume);
      break;
    case 'equals':
      playTone(ctx, 784, 1046, 0.075, 0.08, 'sine', 0, volume);
      break;
    case 'paymentSuccess':
      playPaymentSuccessChime(globalKeypadVolume / 100);
      break;
  }
}


/** Short, gentle payment confirmation chime. Uses the voice-volume channel, not keypad volume. */
export function playPaymentSuccessChime(volume: number): void {
  if (!globalVoiceChimeEnabled || volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const level = Math.max(0, Math.min(1, volume));
  playTone(ctx, 740, 740, 0.11, 0.10, 'sine', 0, level);
  playTone(ctx, 988, 988, 0.16, 0.095, 'sine', 0.105, level);
}

let globalVoiceChimeEnabled = true;
export function setGlobalVoiceChimeEnabled(enabled: boolean): void {
  globalVoiceChimeEnabled = enabled;
}
