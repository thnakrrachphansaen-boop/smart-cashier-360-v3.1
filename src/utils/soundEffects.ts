export type CalcSoundType =
  | 'digit'
  | 'operator'
  | 'delete'
  | 'clear'
  | 'equals'
  | 'paymentSuccess';

let audioCtx: AudioContext | null = null;
let globalCalcSoundEnabled = true;

export function setGlobalCalcSoundEnabled(enabled: boolean): void {
  globalCalcSoundEnabled = enabled;
}

export function isGlobalCalcSoundEnabled(): boolean {
  return globalCalcSoundEnabled;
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
  delaySec = 0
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
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.005);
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
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (sound) {
    case 'digit':
      playTone(ctx, 880, 620, 0.035, 0.06, 'sine');
      break;
    case 'operator':
      playTone(ctx, 640, 520, 0.045, 0.065, 'triangle');
      break;
    case 'delete':
      playTone(ctx, 460, 310, 0.045, 0.065, 'sine');
      break;
    case 'clear':
      playTone(ctx, 520, 340, 0.045, 0.06, 'triangle', 0);
      playTone(ctx, 380, 260, 0.055, 0.05, 'triangle', 0.05);
      break;
    case 'equals':
      playTone(ctx, 784, 1046, 0.075, 0.08, 'sine');
      break;
    case 'paymentSuccess':
      playTone(ctx, 784, 784, 0.09, 0.09, 'sine', 0);
      playTone(ctx, 1046.5, 1046.5, 0.14, 0.1, 'sine', 0.095);
      break;
  }
}
