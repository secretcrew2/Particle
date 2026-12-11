import type { VoiceoverTrack } from '../types/studio';
import { DEFAULT_WAVEFORM_BARS } from './defaults';

export async function analyzeAudioFile(file: File): Promise<VoiceoverTrack> {
  const objectUrl = URL.createObjectURL(file);
  const sizeKb = Math.max(1, Math.round(file.size / 1024));

  try {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API unavailable');
    }

    const ctx = new AudioCtx();
    try {
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      const duration = Number(audioBuffer.duration.toFixed(1));
      const sampleRateKhz = (audioBuffer.sampleRate / 1000).toFixed(
        audioBuffer.sampleRate % 1000 === 0 ? 0 : 1,
      );
      const waveform = extractWaveformBars(audioBuffer, 16);

      return {
        name: file.name,
        duration,
        sampleRate: audioBuffer.sampleRate,
        sizeBytes: file.size,
        metaLabel: `${duration.toFixed(1)}s · ${sampleRateKhz} kHz · Ready`,
        objectUrl,
        waveform,
        isDefaultSample: false,
      };
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    // Fallback using HTMLAudioElement metadata if decodeAudioData fails on exotic codecs
    const fallbackDuration = await probeAudioDuration(objectUrl);
    return {
      name: file.name,
      duration: fallbackDuration ?? 14.8,
      sampleRate: null,
      sizeBytes: file.size,
      metaLabel: fallbackDuration
        ? `${fallbackDuration.toFixed(1)}s · ${sizeKb} KB · Attached`
        : `${sizeKb} KB · Attached`,
      objectUrl,
      waveform: DEFAULT_WAVEFORM_BARS,
      isDefaultSample: false,
    };
  }
}

function extractWaveformBars(buffer: AudioBuffer, barCount: number): number[] {
  const channel = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / barCount));
  const raw: number[] = [];

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(channel.length, start + blockSize);
    let sumSq = 0;
    for (let j = start; j < end; j++) {
      sumSq += channel[j] * channel[j];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    raw.push(rms);
  }

  const max = Math.max(...raw, 0.001);
  return raw.map((v) => Math.max(0.2, Math.min(1, v / max)));
}

function probeAudioDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const cleanup = () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('error', onError);
    };
    const onLoaded = () => {
      const dur = Number.isFinite(audio.duration) ? Number(audio.duration.toFixed(1)) : null;
      cleanup();
      resolve(dur);
    };
    const onError = () => {
      cleanup();
      resolve(null);
    };
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('error', onError);
    audio.src = url;
  });
}
