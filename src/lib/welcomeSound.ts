import {
  encodeMonoPcmSamplesToWavBytes,
  playSynthesizedRetroWav,
  RETRO_AUDIO_SAMPLE_RATE,
  type RetroAudioController,
} from '@/lib/retroAudio';

const CHIME_FILE_NAME = 'jejak-welcome-chime-v2.wav';

interface ChimeNote {
  frequencyHz: number;
  startSec: number;
  durationSec: number;
  weight: number;
}

// Rich 4-note retro music-box / chime arpeggio: C5 -> E5 -> G5 -> C6 (~1.4s)
const WELCOME_CHIME_NOTES: readonly ChimeNote[] = [
  { frequencyHz: 523.25, startSec: 0.0, durationSec: 0.42, weight: 0.92 },
  { frequencyHz: 659.25, startSec: 0.19, durationSec: 0.48, weight: 0.94 },
  { frequencyHz: 783.99, startSec: 0.38, durationSec: 0.56, weight: 0.96 },
  { frequencyHz: 1046.5, startSec: 0.58, durationSec: 0.82, weight: 1.0 },
] as const;

const TOTAL_DURATION_SEC = 1.4;
const TARGET_PEAK_AMPLITUDE = 0.85;

function buildRetroChimeWavBytes(): Uint8Array {
  const numSamples = Math.floor(RETRO_AUDIO_SAMPLE_RATE * TOTAL_DURATION_SEC);
  const floatSamples = new Float32Array(numSamples);
  const globalFadeStartSec = TOTAL_DURATION_SEC - 0.08;

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / RETRO_AUDIO_SAMPLE_RATE;
    let sample = 0;

    for (const note of WELCOME_CHIME_NOTES) {
      const localT = t - note.startSec;
      if (localT < 0 || localT > note.durationSec) continue;

      const phase = (localT * note.frequencyHz) % 1;
      const fundamentalSine = Math.sin(phase * 2 * Math.PI);
      const warmTriangle = 4 * Math.abs(phase - 0.5) - 1;
      const secondHarmonic = Math.sin(phase * 4 * Math.PI);
      const tone =
        0.64 * fundamentalSine + 0.24 * warmTriangle + 0.12 * secondHarmonic;

      const attack = Math.min(1, localT / 0.014);
      const decay = Math.exp(-localT * 3.6);
      const noteTailFade =
        localT > note.durationSec - 0.05
          ? Math.max(0, (note.durationSec - localT) / 0.05)
          : 1;

      sample += tone * note.weight * attack * decay * noteTailFade;
    }

    if (t > globalFadeStartSec) {
      const tailRatio = Math.max(0, (TOTAL_DURATION_SEC - t) / 0.08);
      sample *= tailRatio;
    }

    floatSamples[i] = sample;
  }

  return encodeMonoPcmSamplesToWavBytes(
    floatSamples,
    RETRO_AUDIO_SAMPLE_RATE,
    TARGET_PEAK_AMPLITUDE
  );
}

export type WelcomeChimeController = RetroAudioController;

/**
 * Generates and plays a bright, clear retro chime WAV (`C5 -> E5 -> G5 -> C6`)
 * via `expo-audio`, waiting for `isLoaded` before triggering playback.
 */
export async function playRetroWelcomeChime(): Promise<WelcomeChimeController> {
  return playSynthesizedRetroWav({
    fileName: CHIME_FILE_NAME,
    wavBytes: buildRetroChimeWavBytes(),
    minKeepAliveMs: 1600,
  });
}
