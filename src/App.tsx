import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { SourceEditorPane } from './components/SourceEditorPane';
import { StudioHeader } from './components/StudioHeader';
import { VideoPreviewPane } from './components/VideoPreviewPane';
import type {
  CompileStatus,
  CompiledProject,
  CompilerTarget,
  EditorTab,
  PreviewMode,
  VoiceoverTrack,
} from './types/studio';
import { analyzeAudioFile } from './utils/audio';
import { compileProject, formatSceneSource, parseJsonScript, parseSceneSource, parseSrt } from './utils/compiler';
import {
  DEFAULT_JSON_SCRIPT,
  DEFAULT_SCENE_JSON,
  DEFAULT_SCENE_MJS,
  DEFAULT_SRT,
  DEFAULT_VOICEOVER_TRACK,
} from './utils/defaults';

type AspectRatio = '9:16' | '16:9';
type PreviewType = 'mp4' | 'html';

interface CompileResponse {
  jobId: string;
  previewUrl: string;
  type: PreviewType;
  aspectRatio: AspectRatio;
  duration: number;
  error?: string;
  log?: string;
}

interface RenderResponse {
  renderUrl: string;
  log?: string;
  error?: string;
}

interface SnapshotsResponse {
  snapshots: Array<{url: string; time: number}>;
  log?: string;
  error?: string;
}

interface DropEntry {
  isFile: boolean;
  isDirectory: boolean;
  file?: (success: (file: File) => void, failure?: (error: DOMException) => void) => void;
  createReader?: () => { readEntries: (success: (entries: DropEntry[]) => void, failure?: (error: DOMException) => void) => void };
}

interface DropDataItem {
  webkitGetAsEntry?: () => DropEntry | null;
}

interface RemotePreview {
  jobId?: string;
  duration?: number;
  url: string;
  htmlUrl?: string;
  renderUrl?: string;
  type: PreviewType;
  aspectRatio: AspectRatio;
}

interface GeneratedSnapshot {
  url: string;
  time: number;
}

interface SavedWorkspace {
  compiler?: CompilerTarget;
  sceneMjs?: string;
  sceneJson?: string;
  srt?: string;
  script?: string;
  captionsVisible?: boolean;
}

const STORAGE_KEY = 'framescript-studio-workspace-v1';
const AUDIO_EXTENSIONS = /\.(aac|aif|aiff|flac|m4a|mp3|oga|ogg|opus|wav|webm|wma)$/i;

function cleanBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function initialApiUrl(): string {
  const query = new URLSearchParams(window.location.search).get('api');
  const saved = window.localStorage.getItem('framescript-api-url');
  return cleanBaseUrl(query || saved || import.meta.env.VITE_API_URL || (window.location.port === '3000' ? 'http://localhost:4000' : window.location.origin));
}

function loadSavedWorkspace(): SavedWorkspace {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed as SavedWorkspace : {};
  } catch { return {}; }
}

function resolvePreviewUrl(previewUrl: string, apiUrl: string): string {
  const api = new URL(apiUrl || window.location.origin, window.location.origin);
  const preview = new URL(previewUrl, `${apiUrl}/`);
  const loopback = ['localhost', '127.0.0.1', '::1'];
  if (loopback.includes(preview.hostname) && !loopback.includes(api.hostname)) {
    return new URL(`${preview.pathname}${preview.search}`, api).toString();
  }
  if (api.protocol === 'https:' && api.host === preview.host) preview.protocol = 'https:';
  return preview.toString();
}

function loadRemotePreview(): RemotePreview | null {
  try {
    const preview: unknown = JSON.parse(window.localStorage.getItem('framescript-last-preview') || 'null');
    if (!preview || typeof preview !== 'object') return null;
    const value = preview as Partial<RemotePreview>;
    if (typeof value.url !== 'string' || !['mp4', 'html'].includes(value.type ?? '') || !['9:16', '16:9'].includes(value.aspectRatio ?? '')) return null;
    return value as RemotePreview;
  } catch { return null; }
}

function readEntry(entry: DropEntry): Promise<File[]> {
  if (entry.isFile && entry.file) return new Promise((resolve, reject) => entry.file!(file => resolve([file]), reject));
  if (!entry.isDirectory || !entry.createReader) return Promise.resolve([]);
  const reader = entry.createReader();
  return new Promise((resolve, reject) => {
    const files: File[] = [];
    const readNext = () => reader.readEntries(async entries => {
      if (!entries.length) { resolve(files); return; }
      try { files.push(...(await Promise.all(entries.map(readEntry))).flat()); readNext(); }
      catch (error) { reject(error); }
    }, reject);
    readNext();
  });
}

async function collectDroppedFiles(event: DragEvent<HTMLElement>): Promise<File[]> {
  const entries = Array.from(event.dataTransfer.items)
    .map(item => (item as unknown as DropDataItem).webkitGetAsEntry?.())
    .filter((entry): entry is DropEntry => entry !== null && entry !== undefined);
  if (entries.length) return (await Promise.all(entries.map(readEntry))).flat();
  return Array.from(event.dataTransfer.files);
}

export default function App() {
  const saved = useMemo(loadSavedWorkspace, []);
  const [compiler, setCompiler] = useState<CompilerTarget>(saved.compiler ?? 'positron');
  const [activeTab, setActiveTab] = useState<EditorTab>('scene');
  const [sceneMjs, setSceneMjs] = useState(saved.sceneMjs ?? DEFAULT_SCENE_MJS);
  const [sceneJson, setSceneJson] = useState(saved.sceneJson ?? DEFAULT_SCENE_JSON);
  const [srtSource, setSrtSource] = useState(saved.srt ?? DEFAULT_SRT);
  const [scriptSource, setScriptSource] = useState(saved.script ?? DEFAULT_JSON_SCRIPT);
  const [sceneFilename, setSceneFilename] = useState('scene.mjs');
  // The built-in track is only a local preview placeholder; it has no File to upload.
  // Start empty so the UI never claims an unattached placeholder is compile-ready.
  const [voiceover, setVoiceover] = useState<VoiceoverTrack | null>(null);
  const [voiceoverFile, setVoiceoverFile] = useState<File | null>(null);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('video');
  const [captionsVisible, setCaptionsVisible] = useState(saved.captionsVisible ?? true);
  const [currentTime, setCurrentTime] = useState(4.2);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [apiUrl, setApiUrl] = useState(initialApiUrl);
  const [remotePreview, setRemotePreview] = useState<RemotePreview | null>(loadRemotePreview);
  const [previewOutdated, setPreviewOutdated] = useState(true);
  const [generatedSnapshots, setGeneratedSnapshots] = useState<GeneratedSnapshot[]>([]);
  const [compileStatus, setCompileStatus] = useState<CompileStatus>('compiled');
  const [compilerLog, setCompilerLog] = useState('Ready to compile a scene, subtitles, and voiceover.');
  const [errorDetailsOpen, setErrorDetailsOpen] = useState(false);
  const [editorMeta, setEditorMeta] = useState({ label: 'Ready', isError: false });
  const [compileBusy, setCompileBusy] = useState(false);
  const [renderBusy, setRenderBusy] = useState(false);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeSceneSource = compiler === 'positron' ? sceneMjs : sceneJson;
  const initialProject = useMemo(() => {
    try {
      return compileProject(
        compiler === 'positron' ? sceneMjs : sceneJson,
        srtSource,
        scriptSource,
        compiler,
        voiceover?.duration ?? DEFAULT_VOICEOVER_TRACK.duration,
      );
    } catch {
      return compileProject(DEFAULT_SCENE_MJS, DEFAULT_SRT, DEFAULT_JSON_SCRIPT, 'positron', DEFAULT_VOICEOVER_TRACK.duration);
    }
  // Only used to seed the local preview; source edits update it through tryLiveSync.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [compiledProject, setCompiledProject] = useState<CompiledProject>(initialProject);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ compiler, sceneMjs, sceneJson, srt: srtSource, script: scriptSource, captionsVisible }));
      window.localStorage.setItem('framescript-api-url', cleanBaseUrl(apiUrl));
    } catch { /* local persistence is optional */ }
  }, [compiler, sceneMjs, sceneJson, srtSource, scriptSource, captionsVisible, apiUrl]);

  useEffect(() => {
    try {
      if (remotePreview) window.localStorage.setItem('framescript-last-preview', JSON.stringify(remotePreview));
      else window.localStorage.removeItem('framescript-last-preview');
    } catch { /* preview recovery is optional */ }
  }, [remotePreview]);

  useEffect(() => {
    const url = voiceover?.objectUrl;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [voiceover?.objectUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !voiceover?.objectUrl) return;
    audio.muted = isMuted;
    if (isPlaying) {
      if (Math.abs(audio.currentTime - currentTime) > 0.25) audio.currentTime = Math.min(currentTime, audio.duration || currentTime);
      audio.play().catch(() => {});
    } else audio.pause();
  }, [isPlaying, isMuted, currentTime, voiceover?.objectUrl]);

  useEffect(() => {
    if (!isPlaying) return;
    const playbackDuration = Math.max(compiledProject.totalDuration, voiceover?.duration ?? 0);
    const interval = window.setInterval(() => {
      setCurrentTime(previous => {
        const next = Number((previous + 0.1).toFixed(1));
        if (next >= playbackDuration) {
          if (audioRef.current && voiceover?.objectUrl) audioRef.current.currentTime = 0;
          return 0;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [isPlaying, compiledProject.totalDuration, voiceover?.duration, voiceover?.objectUrl]);

  const tryLiveSync = useCallback((scene: string, srt: string, script: string, target: CompilerTarget) => {
    setPreviewOutdated(true);
    try {
      const next = compileProject(scene, srt, script, target, voiceover?.duration ?? null);
      setCompiledProject(next);
      setEditorMeta({ label: `${next.config.scenes.length} scenes · Valid`, isError: false });
    } catch { /* Keep the last valid local preview while source is being edited. */ }
  }, [voiceover?.duration]);

  const handleSelectCompiler = (target: CompilerTarget) => {
    if (target === compiler) return;
    setCompiler(target);
    const source = target === 'positron' ? sceneMjs : sceneJson;
    tryLiveSync(source, srtSource, scriptSource, target);
    setCompilerLog(`Selected ${target === 'positron' ? 'Positron · 16:9' : 'Neutrino · 9:16'}.`);
  };

  const handleChangeSceneSource = (value: string) => {
    if (compiler === 'positron') setSceneMjs(value); else setSceneJson(value);
    setCompileStatus('modified');
    tryLiveSync(value, srtSource, scriptSource, compiler);
  };

  const handleChangeSrtSource = (value: string) => {
    setSrtSource(value);
    setCompileStatus('modified');
    tryLiveSync(activeSceneSource, value, scriptSource, compiler);
  };

  const handleChangeScriptSource = (value: string) => {
    setScriptSource(value);
    setCompileStatus('modified');
    tryLiveSync(activeSceneSource, srtSource, value, compiler);
  };

  const handleFormatActiveEditor = () => {
    try {
      if (activeTab === 'scene') {
        const { formatted, config } = formatSceneSource(activeSceneSource, compiler);
        if (compiler === 'positron') setSceneMjs(formatted); else setSceneJson(formatted);
        setPreviewOutdated(true);
        setEditorMeta({ label: `${config.scenes.length} scenes · Formatted`, isError: false });
      } else if (activeTab === 'script') {
        const parsed = parseJsonScript(scriptSource);
        setScriptSource(JSON.stringify(parsed, null, 2));
        setEditorMeta({ label: `${parsed.beats.length} beats · Formatted`, isError: false });
      } else {
        setEditorMeta({ label: `${parseSrt(srtSource).length} cues · Valid`, isError: false });
      }
    } catch (error) {
      setEditorMeta({ label: 'Format error', isError: true });
      setCompilerLog(error instanceof Error ? error.message : 'Could not format source.');
    }
  };

  const handleValidate = () => {
    try {
      if (compiler === 'neutrino') {
        const parsed: unknown = JSON.parse(activeSceneSource);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Scene JSON must contain an object.');
      } else {
        parseSceneSource(activeSceneSource, compiler);
      }
      const cues = parseSrt(srtSource);
      parseJsonScript(scriptSource);
      setCompileStatus('compiled');
      setEditorMeta({ label: `${cues.length} SRT cues · Valid`, isError: false });
      setCompilerLog('Source syntax and subtitle cues look valid. Compile Preview to inspect the composition, then render the MP4 when it is ready.');
    } catch (error) {
      setCompileStatus('error');
      setEditorMeta({ label: 'Validation error', isError: true });
      setCompilerLog(error instanceof Error ? error.message : 'Validation failed.');
    }
  };

  const handleUploadVoiceover = async (file: File) => {
    const analyzed = await analyzeAudioFile(file);
    setVoiceover(analyzed);
    setVoiceoverFile(file);
    setCompileStatus('modified');
    setCompilerLog(`Attached ${file.name} · ready to compile.`);
    tryLiveSync(activeSceneSource, srtSource, scriptSource, compiler);
  };

  const handleClearVoiceover = () => {
    setIsPlaying(false);
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
    setVoiceover(null);
    setVoiceoverFile(null);
    setPreviewOutdated(true);
    setCompileStatus('modified');
  };

  const handleUploadSceneFile = async (file: File) => {
    const text = await file.text();
    const isJson = file.name.toLowerCase().endsWith('.json');
    const target: CompilerTarget = isJson ? 'neutrino' : 'positron';
    setCompiler(target);
    setSceneFilename(file.name);
    if (isJson) setSceneJson(text); else setSceneMjs(text);
    setActiveTab('scene');
    setCompileStatus('modified');
    setCompilerLog(`Loaded scene ${file.name}.`);
    tryLiveSync(text, srtSource, scriptSource, target);
  };

  const handleUploadSrtFile = async (file: File) => {
    const text = await file.text();
    setSrtSource(text);
    setActiveTab('srt');
    setCompileStatus('modified');
    setCompilerLog(`Loaded subtitles ${file.name}.`);
    tryLiveSync(activeSceneSource, text, scriptSource, compiler);
  };

  const handleUploadScriptFile = async (file: File) => {
    const text = await file.text();
    setScriptSource(text);
    setActiveTab('script');
    setCompileStatus('modified');
    setCompilerLog(`Loaded JSON script ${file.name}.`);
    tryLiveSync(activeSceneSource, srtSource, text, compiler);
  };

  const handleDropFiles = async (incoming: File[]) => {
    for (const file of incoming) {
      const name = file.name.toLowerCase();
      if (name.endsWith('.srt')) {
        await handleUploadSrtFile(file);
      } else if (name.endsWith('.mjs') || (name.endsWith('.json') && !name.includes('script'))) {
        await handleUploadSceneFile(file);
      } else if (name.endsWith('.json') && name.includes('script')) {
        await handleUploadScriptFile(file);
      } else if (file.type.startsWith('audio/') || name.startsWith('voiceover.') || AUDIO_EXTENSIONS.test(name)) {
        await handleUploadVoiceover(file);
      }
    }
  };

  const handleDrop = async (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    try { await handleDropFiles(await collectDroppedFiles(event)); }
    catch (error) { setCompilerLog(error instanceof Error ? error.message : 'Could not read dropped files.'); }
  };

  const handleCompile = async () => {
    setErrorDetailsOpen(false);
    if (!voiceoverFile) {
      setCompileStatus('error');
      setCompilerLog('Upload a voiceover audio file before compiling.');
      return;
    }
    const endpoint = `${cleanBaseUrl(apiUrl)}/api/compile`;
    let url: URL;
    try { url = new URL(endpoint); }
    catch { setCompileStatus('error'); setCompilerLog('Enter a valid backend URL.'); return; }
    const sceneName = sceneFilename || (compiler === 'neutrino' ? 'scene.json' : 'scene.mjs');
    const sceneSource = compiler === 'neutrino' ? sceneJson : sceneMjs;
    setCompileBusy(true);
    setCompileStatus('modified');
    setCompilerLog(`Sending ${sceneName}, subtitles, and ${voiceoverFile.name} to ${compiler}…`);
    try {
      const form = new FormData();
      form.append('compiler', compiler);
      form.append('scene', new File([sceneSource], sceneName, { type: compiler === 'neutrino' ? 'application/json' : 'text/javascript' }));
      form.append('subtitles', new File([srtSource], 'subtitles.srt', { type: 'text/plain' }));
      form.append('voiceover', voiceoverFile, voiceoverFile.name);
      const response = await fetch(url, { method: 'POST', body: form });
      const result = await response.json() as CompileResponse;
      if (!response.ok) throw new Error(result.error || `Compile failed (${response.status}).`);
      if (!result.jobId || !result.previewUrl || result.type !== 'html' || !['9:16', '16:9'].includes(result.aspectRatio)) {
        throw new Error('Compiler returned an incomplete preview response.');
      }
      const compiledPreview: RemotePreview = {
        jobId: result.jobId,
        duration: result.duration,
        url: resolvePreviewUrl(result.previewUrl, cleanBaseUrl(apiUrl)),
        htmlUrl: resolvePreviewUrl(result.previewUrl, cleanBaseUrl(apiUrl)),
        type: 'html',
        aspectRatio: result.aspectRatio,
      };
      setRemotePreview(compiledPreview);
      setPreviewOutdated(false);
      setGeneratedSnapshots([]);
      setPreviewMode('video');
      setCompileStatus('compiled');
      setEditorMeta({ label: 'Composition preview ready', isError: false });
      setCompilerLog(`${compiler === 'neutrino' ? 'Neutrino · 9:16' : 'Positron · 16:9'} composition compiled and ready to preview. ${result.log || ''}`.trim());
    } catch (error) {
      setCompileStatus('error');
      setEditorMeta({ label: 'Compile error', isError: true });
      setCompilerLog(error instanceof Error ? error.message : 'Could not reach the compiler backend.');
    } finally { setCompileBusy(false); }
  };

  const handleRenderVideo = async () => {
    const preview = remotePreview;
    if (previewOutdated) {
      setCompileStatus('error');
      setCompilerLog('Compile the latest source changes before rendering this preview.');
      return;
    }
    if (!preview?.jobId) {
      setCompileStatus('error');
      setCompilerLog('Compile a composition preview before rendering the MP4.');
      return;
    }
    setErrorDetailsOpen(false);
    setRenderBusy(true);
    setCompilerLog('Rendering MP4 with HyperFrames…');
    try {
      const response = await fetch(`${cleanBaseUrl(apiUrl)}/api/jobs/${encodeURIComponent(preview.jobId)}/render`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({quality: 'looks'}),
      });
      const rendered = await response.json() as RenderResponse;
      if (!response.ok) throw new Error(rendered.error || `HyperFrames render failed (${response.status}).`);
      if (!rendered.renderUrl) throw new Error('HyperFrames returned no MP4 URL.');
      const renderUrl = resolvePreviewUrl(rendered.renderUrl, cleanBaseUrl(apiUrl));
      setRemotePreview(current => {
        if (!current || current.jobId !== preview.jobId) return current;
        return {...current, url: renderUrl, renderUrl, type: 'mp4'};
      });
      setCompileStatus('compiled');
      setEditorMeta({label: 'HyperFrames MP4 ready', isError: false});
      setCompilerLog(`MP4 render complete. ${rendered.log || ''}`.trim());
    } catch (error) {
      setCompileStatus('error');
      setEditorMeta({label: 'Render error', isError: true});
      setCompilerLog(error instanceof Error ? error.message : 'HyperFrames could not render this composition.');
    } finally { setRenderBusy(false); }
  };

  const handleGenerateSnapshots = async (
    start = 0,
    end = remotePreview?.duration ?? Math.max(compiledProject.totalDuration, voiceover?.duration ?? 0),
    frames = 8,
  ) => {
    if (!remotePreview?.jobId) {
      setCompileStatus('error');
      setCompilerLog('Compile a project first to capture snapshots from its HyperFrames output.');
      return;
    }
    setSnapshotBusy(true);
    setCompilerLog(`Capturing ${frames} HyperFrames snapshots from ${start}s to ${end}s…`);
    try {
      const response = await fetch(`${cleanBaseUrl(apiUrl)}/api/jobs/${encodeURIComponent(remotePreview.jobId)}/snapshots`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({start, end, frames}),
      });
      const result = await response.json() as SnapshotsResponse;
      if (!response.ok) throw new Error(result.error || `HyperFrames snapshot failed (${response.status}).`);
      setGeneratedSnapshots(result.snapshots.map(snapshot => ({
        ...snapshot,
        url: resolvePreviewUrl(snapshot.url, cleanBaseUrl(apiUrl)),
      })));
      setCompilerLog(`Captured ${result.snapshots.length} compiled frames. ${result.log || ''}`.trim());
    } catch (error) {
      setCompileStatus('error');
      setCompilerLog(error instanceof Error ? error.message : 'Could not capture HyperFrames snapshots.');
    } finally { setSnapshotBusy(false); }
  };

  const handleSetPreviewMode = (mode: PreviewMode) => {
    setPreviewMode(mode);
    if (mode === 'snapshots' && remotePreview?.jobId && generatedSnapshots.length === 0 && !snapshotBusy) {
      void handleGenerateSnapshots(0, remotePreview.duration ?? Math.max(compiledProject.totalDuration, voiceover?.duration ?? 0), 8);
    }
  };

  const seek = (time: number) => {
    const playbackDuration = Math.max(compiledProject.totalDuration, voiceover?.duration ?? 0);
    const next = Math.max(0, Math.min(playbackDuration, Number(time.toFixed(1))));
    setCurrentTime(next);
    if (audioRef.current && voiceover?.objectUrl) audioRef.current.currentTime = Math.min(next, audioRef.current.duration || next);
  };
  const playbackDuration = Math.max(compiledProject.totalDuration, voiceover?.duration ?? 0);
  const playbackProgress = playbackDuration > 0 ? currentTime / playbackDuration : 0;

  return (
    <div
      className="min-h-screen flex flex-col bg-light-surface text-light-on-surface"
      onDragOver={event => event.preventDefault()}
      onDrop={handleDrop}
    >
      {voiceover?.objectUrl && <audio ref={audioRef} src={voiceover.objectUrl} preload="metadata" />}
      <StudioHeader
        compileStatus={compileBusy || renderBusy ? 'modified' : compileStatus}
      />
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-auto">
        <SourceEditorPane
          compiler={compiler}
          compileStatus={compileStatus}
          compileBusy={compileBusy}
          compileErrorMessage={compilerLog}
          onShowCompileError={() => setErrorDetailsOpen(true)}
          onSelectCompiler={handleSelectCompiler}
          onValidate={handleValidate}
          onCompile={() => void handleCompile()}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          sceneSource={activeSceneSource}
          srtSource={srtSource}
          scriptSource={scriptSource}
          onChangeSceneSource={handleChangeSceneSource}
          onChangeSrtSource={handleChangeSrtSource}
          onChangeScriptSource={handleChangeScriptSource}
          editorMetaLabel={editorMeta.label}
          editorMetaIsError={editorMeta.isError}
          onFormatActiveEditor={handleFormatActiveEditor}
          onUploadSceneFile={file => { void handleUploadSceneFile(file); }}
          onUploadSrtFile={file => { void handleUploadSrtFile(file); }}
          onUploadScriptFile={file => { void handleUploadScriptFile(file); }}
          voiceover={voiceover}
          playbackProgress={playbackProgress}
          onUploadVoiceover={file => { void handleUploadVoiceover(file); }}
          onClearVoiceover={handleClearVoiceover}
          onDropFiles={() => { /* The page-level handler also reads dropped folders. */ }}
        />
        <VideoPreviewPane
          project={compiledProject}
          currentTime={currentTime}
          isPlaying={isPlaying}
          isMuted={isMuted}
          captionsVisible={captionsVisible}
          previewMode={previewMode}
          voiceover={voiceover}
          compilerLog={compileBusy ? 'Compiling composition preview…' : renderBusy ? 'Rendering MP4 with HyperFrames…' : snapshotBusy ? 'Capturing snapshots…' : compilerLog}
          hasCompileError={compileStatus === 'error'}
          onShowCompileError={() => setErrorDetailsOpen(true)}
          onSetPreviewMode={handleSetPreviewMode}
          renderBusy={renderBusy}
          canRenderVideo={Boolean(remotePreview?.jobId && remotePreview.type === 'html' && !previewOutdated && !compileBusy)}
          onRenderVideo={() => void handleRenderVideo()}
          onViewComposition={() => setRemotePreview(current => current?.htmlUrl ? {...current, url: current.htmlUrl, type: 'html'} : current)}
          generatedSnapshots={generatedSnapshots}
          snapshotBusy={snapshotBusy}
          canGenerateSnapshots={Boolean(remotePreview?.jobId)}
          onGenerateSnapshots={handleGenerateSnapshots}
          onToggleCaptions={() => setCaptionsVisible(value => !value)}
          onTogglePlay={() => setIsPlaying(value => !value)}
          onRestart={() => seek(0)}
          onSeek={seek}
          onToggleMute={() => setIsMuted(value => !value)}
          remotePreview={remotePreview}
        />
      </main>
      {errorDetailsOpen && compileStatus === 'error' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-gutter-md" onMouseDown={event => { if (event.target === event.currentTarget) setErrorDetailsOpen(false); }}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="compile-error-title"
            className="w-full max-w-2xl overflow-hidden rounded-md border border-light-outline-variant bg-light-surface shadow-2xl"
          >
            <div className="flex items-center justify-between gap-gutter-md border-b border-light-outline-variant px-gutter-lg py-gutter-md">
              <div className="flex items-center gap-gutter-sm text-light-error">
                <span className="material-symbols-outlined" aria-hidden="true">error</span>
                <h2 id="compile-error-title" className="font-headline text-headline-sm">Compile error details</h2>
              </div>
              <button
                type="button"
                onClick={() => setErrorDetailsOpen(false)}
                aria-label="Close error details"
                className="inline-flex h-8 w-8 items-center justify-center rounded text-light-on-surface-variant hover:bg-light-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
              >
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>
            <div className="px-gutter-lg py-gutter-md">
              <p className="mb-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                The compiler or backend returned this message:
              </p>
              <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded bg-light-surface-container-low p-gutter-md font-code text-code-sm text-light-on-surface">{compilerLog}</pre>
            </div>
            <div className="flex justify-end border-t border-light-outline-variant px-gutter-lg py-gutter-sm">
              <button type="button" onClick={() => setErrorDetailsOpen(false)} className="rounded bg-light-primary px-gutter-md py-gutter-sm font-label text-label-lg text-light-on-primary hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary">Close</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
