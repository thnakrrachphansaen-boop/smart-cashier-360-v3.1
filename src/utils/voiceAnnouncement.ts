import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { PaymentMethod } from '../types/cashier';
import { roundMoney } from './calculatorEngine';
import { playCalcSound } from './soundEffects';

const LS_VOICE_ENABLED_KEY = 'sc360_voice_enabled_v1';
const LS_VOICE_VOLUME_KEY = 'voiceVolume';

let globalVoiceVolume = (() => {
  try {
    const stored = localStorage.getItem(LS_VOICE_VOLUME_KEY);
    if (stored === null) return 100;
    const value = Number(stored);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 100;
  } catch { return 100; }
})();

interface VoiceSelection {
  voice: SpeechSynthesisVoice | null;
  isKnownMale: boolean;
}

const MALE_VOICE_HINT = /niwat|pattara|sarawut|somchai|narong|male|man|boy|wavenet-b|standard-b|neural2-b/i;
const FEMALE_VOICE_HINT = /premwadee|achara|kanya|female|woman|girl|wavenet-a|standard-a|wavenet-c|standard-c/i;

let pendingSpeakTimer: ReturnType<typeof setTimeout> | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let globalVoiceEnabled = true;

// Deduplication guard to prevent duplicate announcements for the same transaction
const announcedKeys = new Map<string, number>();

export function setGlobalVoiceEnabled(enabled: boolean): void {
  globalVoiceEnabled = enabled;
}

export function getVoiceVolume(): number {
  return globalVoiceVolume;
}

export function setVoiceVolume(value: number): void {
  globalVoiceVolume = Math.max(0, Math.min(100, Math.round(value)));
  try { localStorage.setItem(LS_VOICE_VOLUME_KEY, String(globalVoiceVolume)); } catch { /* storage unavailable */ }
}

export function isGlobalVoiceEnabled(): boolean {
  return globalVoiceEnabled;
}

export function isVoiceAnnouncementSupported(): boolean {
  return (
    Capacitor.isNativePlatform() ||
    (typeof window !== 'undefined' &&
      (('speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined') ||
        'AudioContext' in window ||
        'webkitAudioContext' in (window as Window & { webkitAudioContext?: unknown })))
  );
}

export function loadVoiceEnabled(): boolean {
  try {
    const raw = localStorage.getItem(LS_VOICE_ENABLED_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveVoiceEnabled(enabled: boolean): void {
  globalVoiceEnabled = enabled;
  try {
    localStorage.setItem(LS_VOICE_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors gracefully
  }
}

export function formatThaiSpokenAmount(amount: number): string {
  const safe = Math.max(0, roundMoney(amount));
  const baht = Math.floor(safe);
  const satang = Math.round((safe - baht) * 100);
  if (satang > 0) {
    return `${baht} บาท ${satang} สตางค์`;
  }
  return `${baht} บาท`;
}

export function buildPaymentAnnouncementText(options: {
  method: PaymentMethod;
  netTotal: number;
  changeAmount?: number;
}): string {
  const totalSpoken = formatThaiSpokenAmount(options.netTotal);
  const change = Math.max(0, roundMoney(options.changeAmount || 0));

  if (options.method === 'cash') {
    if (change > 0) {
      return `รับชำระเงินสด จำนวน ${totalSpoken} เงินทอน ${formatThaiSpokenAmount(change)} ขอบคุณครับ`;
    }
    return `รับชำระเงินสด จำนวน ${totalSpoken} เรียบร้อยแล้ว ขอบคุณครับ`;
  }

  if (options.method === 'qr') {
    return `รับชำระผ่านพร้อมเพย์ จำนวน ${totalSpoken} เรียบร้อยแล้ว ขอบคุณครับ`;
  }

  if (change > 0) {
    return `รับชำระเงินสดและพร้อมเพย์ จำนวน ${totalSpoken} เงินทอน ${formatThaiSpokenAmount(change)} ขอบคุณครับ`;
  }
  return `รับชำระเงินสดและพร้อมเพย์ จำนวน ${totalSpoken} เรียบร้อยแล้ว ขอบคุณครับ`;
}

function selectThaiVoice(voices: SpeechSynthesisVoice[]): VoiceSelection {
  if (!voices || voices.length === 0) {
    return { voice: null, isKnownMale: false };
  }

  const thaiVoices = voices.filter(
    (v) => /^th([-_]|$)/i.test(v.lang) || /thai|ไทย/i.test(v.name)
  );

  if (thaiVoices.length === 0) {
    return { voice: null, isKnownMale: false };
  }

  const maleVoice = thaiVoices.find((v) => MALE_VOICE_HINT.test(v.name));
  if (maleVoice) {
    return { voice: maleVoice, isKnownMale: true };
  }

  const neutralThaiVoice = thaiVoices.find((v) => !FEMALE_VOICE_HINT.test(v.name));
  if (neutralThaiVoice) {
    return { voice: neutralThaiVoice, isKnownMale: false };
  }

  return { voice: thaiVoices[0], isKnownMale: false };
}

export function warmUpThaiVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.getVoices();
  } catch {
    // Ignore
  }
}

export function stopVoiceAnnouncement(): void {
  if (pendingSpeakTimer !== null) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  activeUtterance = null;
  if (Capacitor.isNativePlatform()) {
    void TextToSpeech.stop().catch(() => {});
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser speech cancellation quirks
    }
  }
}

async function speakViaWebSpeech(text: string): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    try {
      const synth = window.speechSynthesis;
      const wasSpeakingOrPending = synth.speaking || synth.pending;
      synth.cancel();

      const start = () => {
        try {
          const voices = synth.getVoices();
          const { voice, isKnownMale } = selectThaiVoice(voices);
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = voice?.lang || 'th-TH';
          if (voice) {
            utterance.voice = voice;
          }
          utterance.pitch = isKnownMale ? 0.98 : 0.95;
          utterance.rate = 1.0;
          utterance.volume = globalVoiceVolume / 100;

          utterance.onend = () => {
            if (activeUtterance === utterance) activeUtterance = null;
            resolve(true);
          };
          utterance.onerror = () => {
            if (activeUtterance === utterance) activeUtterance = null;
            resolve(false);
          };

          activeUtterance = utterance;
          if (synth.paused) synth.resume();
          synth.speak(utterance);
        } catch {
          activeUtterance = null;
          resolve(false);
        }
      };

      if (wasSpeakingOrPending) {
        pendingSpeakTimer = setTimeout(() => {
          pendingSpeakTimer = null;
          start();
        }, 60);
      } else {
        start();
      }
    } catch {
      resolve(false);
    }
  });
}

export async function speakThaiText(text: string, enabled: boolean = globalVoiceEnabled): Promise<void> {
  if (!enabled || !globalVoiceEnabled || globalVoiceVolume <= 0 || !text.trim()) return;

  if (Capacitor.isNativePlatform()) {
    try {
      await TextToSpeech.stop().catch(() => {});
      await TextToSpeech.speak({
        text,
        lang: 'th-TH',
        rate: 1.0,
        pitch: 1.0,
        volume: globalVoiceVolume / 100,
      });
      return;
    } catch {
      // Fallback to Web Speech / tone chime if Android TTS fails
    }
  }

  await speakViaWebSpeech(text);
}

/**
 * Announce Thai payment completion once per transaction key (prevents duplicate playback).
 */
export async function announcePaymentCompleted(options: {
  dedupKey: string;
  method: PaymentMethod;
  netTotal: number;
  changeAmount?: number;
  enabled?: boolean;
}): Promise<void> {
  const isEnabled = (options.enabled ?? globalVoiceEnabled) && globalVoiceEnabled && globalVoiceVolume > 0;
  if (!isEnabled) return;

  const now = Date.now();
  const prevTs = announcedKeys.get(options.dedupKey);
  if (prevTs && now - prevTs < 30000) {
    return;
  }
  announcedKeys.set(options.dedupKey, now);

  // Prune old dedup entries
  if (announcedKeys.size > 50) {
    for (const [k, ts] of announcedKeys.entries()) {
      if (now - ts > 60000) announcedKeys.delete(k);
    }
  }

  const { playPaymentSuccessChime, setGlobalVoiceChimeEnabled } = await import('./soundEffects');
  setGlobalVoiceChimeEnabled(true);
  playPaymentSuccessChime(globalVoiceVolume / 100);
  await new Promise((resolve) => setTimeout(resolve, 230));
  const text = buildPaymentAnnouncementText({
    method: options.method,
    netTotal: options.netTotal,
    changeAmount: options.changeAmount,
  });
  await speakThaiText(text, true);
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  warmUpThaiVoices();
}
