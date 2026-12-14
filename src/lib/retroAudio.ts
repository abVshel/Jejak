import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export const RETRO_AUDIO_SAMPLE_RATE = 22050;
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export interface RetroAudioController {
  cleanup: () => void;
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodeMonoPcmSamplesToWavBytes(
  floatSamples: Float32Array,
  sampleRate: number,
  peakAmplitude: number
): Uint8Array {
  const numSamples = floatSamples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');

  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);

  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let maxAbsSample = 0;
  for (let i = 0; i < numSamples; i += 1) {
    const absVal = Math.abs(floatSamples[i]);
    if (absVal > maxAbsSample) {
      maxAbsSample = absVal;
    }
  }

  const scale = maxAbsSample > 0 ? peakAmplitude / maxAbsSample : 0;
  for (let i = 0; i < numSamples; i += 1) {
    const normalized = Math.max(
      -peakAmplitude,
      Math.min(peakAmplitude, floatSamples[i] * scale)
    );
    view.setInt16(44 + i * 2, Math.round(normalized * 32767), true);
  }

  return new Uint8Array(buffer);
}

function encodeUint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];

    const chunk = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);

    out += BASE64_ALPHABET[(chunk >> 18) & 63];
    out += BASE64_ALPHABET[(chunk >> 12) & 63];
    out += b1 !== undefined ? BASE64_ALPHABET[(chunk >> 6) & 63] : '=';
    out += b2 !== undefined ? BASE64_ALPHABET[chunk & 63] : '=';
  }
  return out;
}

function resolveWavSourceUri(fileName: string, wavBytes: Uint8Array): string {
  if (Platform.OS === 'web') {
    return `data:audio/wav;base64,${encodeUint8ToBase64(wavBytes)}`;
  }

  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  file.writeSync(wavBytes);

  if (!file.exists || file.size <= 44) {
    throw new Error(
      `File WAV tidak valid (exists=${String(file.exists)}, size=${file.size})`
    );
  }

  return file.uri;
}

/**
 * Plays a synthesized retro PCM WAV clip via `expo-audio`, waiting for `isLoaded`
 * before starting and falling back silently if audio output is unavailable.
 */
export async function playSynthesizedRetroWav({
  fileName,
  wavBytes,
  minKeepAliveMs,
}: {
  fileName: string;
  wavBytes: Uint8Array;
  minKeepAliveMs: number;
}): Promise<RetroAudioController> {
  let player: AudioPlayer | null = null;
  let subscription: { remove: () => void } | null = null;
  let released = false;
  let hasStartedPlayback = false;
  let playbackStartedAtMs = 0;
  let delayedReleaseTimer: ReturnType<typeof setTimeout> | null = null;

  const disposePlayerNow = () => {
    if (delayedReleaseTimer) {
      clearTimeout(delayedReleaseTimer);
      delayedReleaseTimer = null;
    }
    if (subscription) {
      try {
        subscription.remove();
      } catch {
        // Abaikan saat melepas listener audio.
      }
      subscription = null;
    }
    if (player) {
      try {
        player.pause();
      } catch {
        // Abaikan bila player sudah berhenti.
      }
      try {
        player.remove();
      } catch {
        // Abaikan bila player sudah dilepas.
      }
      player = null;
    }
  };

  const cleanup = () => {
    if (released) return;
    released = true;

    if (hasStartedPlayback && playbackStartedAtMs > 0) {
      const elapsedMs = Date.now() - playbackStartedAtMs;
      if (elapsedMs < minKeepAliveMs) {
        delayedReleaseTimer = setTimeout(
          disposePlayerNow,
          minKeepAliveMs - elapsedMs
        );
        return;
      }
    }

    disposePlayerNow();
  };

  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'mixWithOthers',
    });

    const sourceUri = resolveWavSourceUri(fileName, wavBytes);
    if (released) {
      return { cleanup };
    }

    player = createAudioPlayer({ uri: sourceUri }, { updateInterval: 40 });
    player.volume = 1.0;

    const triggerPlaybackWhenReady = () => {
      if (hasStartedPlayback || released || !player) return;
      hasStartedPlayback = true;
      playbackStartedAtMs = Date.now();
      try {
        player.volume = 1.0;
        player.muted = false;
        player.play();
      } catch {
        // Fallback hening bila pemutaran ditolak OS.
      }
    };

    subscription = player.addListener('playbackStatusUpdate', (status) => {
      if (status.isLoaded && !hasStartedPlayback) {
        triggerPlaybackWhenReady();
      }
    });

    if (player.isLoaded) {
      triggerPlaybackWhenReady();
    }
  } catch {
    disposePlayerNow();
  }

  return { cleanup };
}

function buildPolaroidShutterEjectWavBytes(): Uint8Array {
  const durationSec = 1.05;
  const numSamples = Math.floor(RETRO_AUDIO_SAMPLE_RATE * durationSec);
  const samples = new Float32Array(numSamples);

  // Deterministic pseudo-noise generator for crisp mechanical shutter texture
  let seed = 0x5f3759df;
  const nextNoise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / RETRO_AUDIO_SAMPLE_RATE;
    let value = 0;

    // 1. Crisp camera shutter snap (0.00 - 0.07s)
    if (t < 0.075) {
      const clickEnv = Math.exp(-t * 68);
      const mechPitch = Math.sin(2 * Math.PI * (760 - t * 3200) * t);
      const texture = nextNoise() * 0.45;
      value += (mechPitch * 0.65 + texture) * clickEnv;
    }

    // 2. Gentle instant-film roller motor whirr (0.14 - 0.90s)
    if (t >= 0.14 && t <= 0.92) {
      const localT = t - 0.14;
      const len = 0.78;
      const rampIn = Math.min(1, localT / 0.06);
      const rampOut =
        localT > len - 0.08 ? Math.max(0, (len - localT) / 0.08) : 1;
      const rollerPulse = 0.72 + 0.28 * Math.sin(2 * Math.PI * 24 * localT);
      const motorPhase = (localT * 195) % 1;
      const motorTriangle = 4 * Math.abs(motorPhase - 0.5) - 1;
      const motorHarmonic = Math.sin(motorPhase * 4 * Math.PI);
      const motorBed =
        (0.58 * motorTriangle + 0.24 * motorHarmonic + nextNoise() * 0.08) *
        0.34;
      value += motorBed * rollerPulse * rampIn * rampOut;
    }

    // 3. Soft paper detent stop tick (0.93 - 0.98s)
    if (t >= 0.93 && t < 0.99) {
      const localT = t - 0.93;
      const endClickEnv = Math.exp(-localT * 85);
      value += Math.sin(2 * Math.PI * 520 * localT) * 0.28 * endClickEnv;
    }

    samples[i] = value;
  }

  return encodeMonoPcmSamplesToWavBytes(samples, RETRO_AUDIO_SAMPLE_RATE, 0.78);
}

/**
 * Plays a short synthesized retro camera shutter click followed by a gentle
 * Polaroid roller eject sound, silently falling back on unsupported platforms.
 */
export function playPolaroidShutterEjectSound(): Promise<RetroAudioController> {
  try {
    return playSynthesizedRetroWav({
      fileName: 'jejak-polaroid-eject-v1.wav',
      wavBytes: buildPolaroidShutterEjectWavBytes(),
      minKeepAliveMs: 1100,
    });
  } catch {
    return Promise.resolve({ cleanup: () => {} });
  }
}
