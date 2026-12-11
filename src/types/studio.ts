export type CompilerTarget = 'positron' | 'neutrino';

export type EditorTab = 'scene' | 'srt' | 'script';

export type PreviewMode = 'video' | 'snapshots';

export type CompileStatus = 'compiled' | 'modified' | 'error';

export interface SceneItem {
  id: string;
  start: number;
  duration: number;
  title: string;
  subtitle: string;
}

export interface SceneConfig {
  compiler: CompilerTarget;
  aspect: '16:9' | '9:16';
  resolution: string;
  fps: number;
  background: string;
  scenes: SceneItem[];
}

export interface SrtCue {
  index: number;
  start: number;
  end: number;
  text: string;
}

export interface ScriptBeat {
  sceneId: string;
  cue?: number;
  transition?: string;
  camera?: {
    zoom?: number;
    pan?: string;
  };
  narration?: string;
}

export interface JsonScript {
  scriptVersion: string;
  voiceover?: string;
  beats: ScriptBeat[];
}

export interface VoiceoverTrack {
  name: string;
  duration: number;
  sampleRate: number | null;
  sizeBytes: number | null;
  metaLabel: string;
  objectUrl: string | null;
  waveform: number[];
  isDefaultSample: boolean;
}

export interface KeyframeSnapshot {
  id: string;
  sceneId: string;
  title: string;
  subtitle: string;
  time: number;
  frame: number;
  caption: string | null;
  background: string;
}

export interface CompiledProject {
  compiler: CompilerTarget;
  config: SceneConfig;
  cues: SrtCue[];
  script: JsonScript;
  totalDuration: number;
  totalFrames: number;
  snapshots: KeyframeSnapshot[];
  compileTimeSec: string;
}
