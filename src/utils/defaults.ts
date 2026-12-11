import type { VoiceoverTrack } from '../types/studio';

export const DEFAULT_SCENE_MJS = `export default {
  compiler: "positron",
  aspect: "16:9",
  resolution: "1920x1080",
  fps: 30,
  background: "#FFFFFF",
  scenes: [
    {
      id: "intro",
      start: 0.0,
      duration: 4.8,
      title: "Compile JSON & SRT into Video",
      subtitle: "Deterministic rendering in seconds"
    },
    {
      id: "workflow",
      start: 4.8,
      duration: 5.2,
      title: "Attach Any Voiceover Track",
      subtitle: "WAV, M4A, MP3 auto-aligned"
    },
    {
      id: "export",
      start: 10.0,
      duration: 4.8,
      title: "Instant Frame-Accurate Preview",
      subtitle: "Ready for 1080p render"
    }
  ]
};`;

export const DEFAULT_SCENE_JSON = JSON.stringify(
  {
    compiler: 'neutrino',
    aspect: '9:16',
    resolution: '1080x1920',
    fps: 30,
    background: '#FFFFFF',
    scenes: [
      {
        id: 'intro',
        start: 0.0,
        duration: 4.8,
        title: 'Compile JSON & SRT into Video',
        subtitle: 'Deterministic rendering in seconds',
      },
      {
        id: 'workflow',
        start: 4.8,
        duration: 5.2,
        title: 'Attach Any Voiceover Track',
        subtitle: 'WAV, M4A, MP3 auto-aligned',
      },
      {
        id: 'export',
        start: 10.0,
        duration: 4.8,
        title: 'Instant Frame-Accurate Preview',
        subtitle: 'Ready for 1080p render',
      },
    ],
  },
  null,
  2,
);

export const DEFAULT_SRT = `1
00:00:00,200 --> 00:00:03,600
Write your scene timeline in clean, structured JSON.

2
00:00:03,800 --> 00:00:07,400
Sync timed SRT captions directly to your voiceover.

3
00:00:07,600 --> 00:00:11,200
Drop in WAV, M4A, or MP3 narration without transcoding.

4
00:00:11,400 --> 00:00:14,800
Compile and scrub every frame on the right.`;

export const DEFAULT_JSON_SCRIPT = `{
  "scriptVersion": "1.0",
  "voiceover": "narration-v2.wav",
  "beats": [
    {
      "sceneId": "intro",
      "cue": 1,
      "transition": "cut",
      "camera": { "zoom": 1.0, "pan": "center" },
      "narration": "Write your scene timeline in clean, structured JSON."
    },
    {
      "sceneId": "workflow",
      "cue": 2,
      "transition": "crossfade-150ms",
      "camera": { "zoom": 1.05, "pan": "left-to-center" },
      "narration": "Sync timed SRT captions directly to your voiceover."
    },
    {
      "sceneId": "export",
      "cue": 4,
      "transition": "cut",
      "camera": { "zoom": 1.0, "pan": "center" },
      "narration": "Compile and scrub every frame on the right."
    }
  ]
}`;

export const DEFAULT_WAVEFORM_BARS: number[] = [
  0.33, 0.66, 0.84, 0.5, 1.0, 0.66, 0.33, 0.84, 0.5, 0.66, 0.33, 0.84, 0.5, 0.33,
];

export const DEFAULT_VOICEOVER_TRACK: VoiceoverTrack = {
  name: 'narration-v2.wav',
  duration: 14.8,
  sampleRate: 48000,
  sizeBytes: null,
  metaLabel: '14.8s · 48 kHz · Ready',
  objectUrl: null,
  waveform: DEFAULT_WAVEFORM_BARS,
  isDefaultSample: true,
};
