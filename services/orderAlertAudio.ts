import { Platform, Vibration } from 'react-native';
import { buildSpokenNewOrderAnnouncement } from '../utils/spokenTzs';
import { authStorage } from '../lib/authStorage';

const SPOKEN_ALERT_KEY = 'mlohub_kitchen_spoken_alert_enabled';

export async function getSpokenAlertEnabled(): Promise<boolean> {
  try {
    const raw = await authStorage.getItem(SPOKEN_ALERT_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export async function setSpokenAlertEnabled(enabled: boolean): Promise<void> {
  try {
    await authStorage.setItem(SPOKEN_ALERT_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage error
  }
}

const NEW_ORDER_CHIME_ASSET = require('../assets/sounds/new-order-chime.wav');
const SHIFT_TEST_CHIME_ASSET = require('../assets/sounds/shift-test-chime.wav');

type ChimeKind = 'new-order' | 'shift-test' | 'auto-accept';

let alertVolume = 1.0;

export function getAlertVolume(): number {
  return alertVolume;
}

export function setAlertVolume(vol: number): void {
  alertVolume = Math.max(0.1, Math.min(1.0, vol));
}

let sharedAudioCtx: AudioContext | null = null;
const decodedBuffers: Partial<Record<ChimeKind, AudioBuffer>> = {};
let nativeNewOrderPlayer: any = null;
let nativeShiftTestPlayer: any = null;
let nativeAudioModeReady = false;

function getAssetUrl(asset: any): string | null {
  if (!asset) return null;
  if (typeof asset === 'string') return asset;
  if (typeof asset === 'object' && typeof asset.uri === 'string') return asset.uri;
  if (typeof asset === 'object' && typeof asset.default === 'string') return asset.default;
  return null;
}

function getWebAudioContext(): AudioContext | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  sharedAudioCtx = new Ctor();
  return sharedAudioCtx;
}

export function isWebAudioUnlocked(): boolean {
  if (Platform.OS !== 'web') return true;
  return Boolean(sharedAudioCtx && sharedAudioCtx.state === 'running');
}

export async function unlockAlertAudio(): Promise<boolean> {
  if (Platform.OS === 'web') {
    const ctx = getWebAudioContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      // Pre-warm decoded buffers in the background (non-blocking)
      void loadWebAudioBuffer('shift-test');
      void loadWebAudioBuffer('new-order');
      return ctx.state === 'running';
    } catch {
      return false;
    }
  }

  try {
    const expoAudio = require('expo-audio');
    if (!nativeAudioModeReady && expoAudio?.setAudioModeAsync) {
      await expoAudio.setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'duckOthers',
        interruptionModeAndroid: 'duckOthers',
      });
      nativeAudioModeReady = true;
    }
    if (!nativeNewOrderPlayer && expoAudio?.createAudioPlayer) {
      nativeNewOrderPlayer = expoAudio.createAudioPlayer(NEW_ORDER_CHIME_ASSET);
    }
    if (!nativeShiftTestPlayer && expoAudio?.createAudioPlayer) {
      nativeShiftTestPlayer = expoAudio.createAudioPlayer(SHIFT_TEST_CHIME_ASSET);
    }
    return true;
  } catch {
    return false;
  }
}

async function loadWebAudioBuffer(kind: ChimeKind): Promise<AudioBuffer | null> {
  if (decodedBuffers[kind]) return decodedBuffers[kind]!;
  const ctx = getWebAudioContext();
  if (!ctx || typeof fetch !== 'function') return null;
  const asset = kind === 'new-order' ? NEW_ORDER_CHIME_ASSET : SHIFT_TEST_CHIME_ASSET;
  const url = getAssetUrl(asset);
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
    decodedBuffers[kind] = audioBuf;
    return audioBuf;
  } catch {
    return null;
  }
}

function playWebOscillatorFallback(ctx: AudioContext, kind: ChimeKind): void {
  const now = ctx.currentTime;
  const notes =
    kind === 'new-order'
      ? [
          { freq: 880, offset: 0, dur: 0.25 },
          { freq: 1108.73, offset: 0.14, dur: 0.28 },
          { freq: 1318.51, offset: 0.28, dur: 0.45 },
        ]
      : kind === 'auto-accept'
      ? [
          { freq: 659.25, offset: 0, dur: 0.12 },
          { freq: 987.77, offset: 0.1, dur: 0.18 },
        ]
      : [
          { freq: 880, offset: 0, dur: 0.22 },
          { freq: 1318.51, offset: 0.13, dur: 0.3 },
        ];

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(n.freq, now + n.offset);
    gain.gain.setValueAtTime(0.001, now + n.offset);
    gain.gain.linearRampToValueAtTime(0.45 * alertVolume, now + n.offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + n.offset + n.dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + n.offset);
    osc.stop(now + n.offset + n.dur + 0.02);
  }
}

export async function playChime(kind: ChimeKind): Promise<boolean> {
  if (Platform.OS === 'web') {
    const ctx = getWebAudioContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }
      if (ctx.state !== 'running') return false;
      const buf = kind === 'auto-accept' ? null : await loadWebAudioBuffer(kind);
      if (buf) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(alertVolume, ctx.currentTime);
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
        return true;
      }
      playWebOscillatorFallback(ctx, kind);
      return true;
    } catch {
      return false;
    }
  }

  try {
    await unlockAlertAudio();
    const player = kind === 'new-order' ? nativeNewOrderPlayer : nativeShiftTestPlayer;
    if (player) {
      if ('volume' in player) {
        player.volume = 1.0;
      }
      if (typeof player.seekTo === 'function') {
        await player.seekTo(0).catch(() => undefined);
      }
      player.play();
      return true;
    }
  } catch {
    // Fall through gracefully
  }
  return false;
}

export async function vibrateNewOrder(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([300, 150, 300]);
      }
    } catch {
      // ignore unsupported web vibration
    }
    return;
  }

  try {
    Vibration.vibrate([0, 400, 200, 400]);
  } catch {
    // ignore
  }
  try {
    const Haptics = require('expo-haptics');
    if (Haptics?.notificationAsync) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType?.Warning ?? 'warning');
    }
  } catch {
    // ignore
  }
}

export function findMatchingLanguageVoice<
  T extends { lang?: string; language?: string; identifier?: string }
>(
  voices: T[],
  language: 'en' | 'sw'
): T | null {
  const prefix = language === 'sw' ? 'sw' : 'en';
  for (const v of voices) {
    const raw = (v.lang || v.language || '').toLowerCase().replace('_', '-');
    if (raw === prefix || raw.startsWith(`${prefix}-`)) {
      return v;
    }
  }
  return null;
}

export async function speakNewOrderAmount(
  amountTzs: number,
  language: 'en' | 'sw',
  _pendingCount: number = 1,
  fulfillmentType?: string | null
): Promise<boolean> {
  const enabled = await getSpokenAlertEnabled();
  if (!enabled) return false;
  const phrase = buildSpokenNewOrderAnnouncement({
    amountTzs,
    fulfillmentType,
    language,
  });

  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    try {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices ? synth.getVoices() : [];
      const match = findMatchingLanguageVoice(voices, language);
      if (!match) {
        // No voice installed for this language -> chime only
        return false;
      }
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(phrase);
      utter.voice = match;
      utter.lang = match.lang || (language === 'sw' ? 'sw-TZ' : 'en-US');
      utter.rate = 0.96;
      utter.volume = 1.0;
      synth.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  try {
    const Speech = require('expo-speech');
    if (!Speech?.speak) return false;
    const voices = Speech.getAvailableVoicesAsync ? await Speech.getAvailableVoicesAsync() : [];
    const match = findMatchingLanguageVoice(voices || [], language);
    if (!match) {
      // No installed voice for language -> chime only
      return false;
    }
    Speech.stop?.();
    Speech.speak(phrase, {
      language: match.language || (language === 'sw' ? 'sw-TZ' : 'en-US'),
      voice: match.identifier,
      rate: 0.96,
      volume: 1.0,
    });
    return true;
  } catch {
    return false;
  }
}

export function stopAlertSpeech(): void {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    return;
  }
  try {
    const Speech = require('expo-speech');
    Speech?.stop?.();
  } catch {
    // ignore
  }
}

export function releaseNativeAudioPlayers(): void {
  try {
    nativeNewOrderPlayer?.remove?.();
    nativeShiftTestPlayer?.remove?.();
  } catch {
    // ignore
  }
  nativeNewOrderPlayer = null;
  nativeShiftTestPlayer = null;
}
