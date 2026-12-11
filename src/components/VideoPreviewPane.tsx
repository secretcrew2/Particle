import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  CompiledProject,
  PreviewMode,
  VoiceoverTrack,
} from '../types/studio';
import { formatResolutionDisplay, formatTimecode } from '../utils/compiler';

interface RemotePreview {
  jobId?: string;
  duration?: number;
  url: string;
  htmlUrl?: string;
  renderUrl?: string;
  type: 'mp4' | 'html';
  aspectRatio: '9:16' | '16:9';
}

interface GeneratedSnapshot {
  url: string;
  time: number;
}

interface VideoPreviewPaneProps {
  project: CompiledProject;
  currentTime: number;
  isPlaying: boolean;
  isMuted: boolean;
  captionsVisible: boolean;
  previewMode: PreviewMode;
  voiceover: VoiceoverTrack | null;
  compilerLog: string;
  hasCompileError: boolean;
  onShowCompileError: () => void;
  onSetPreviewMode: (mode: PreviewMode) => void;
  onToggleCaptions: () => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  remotePreview?: RemotePreview | null;
  generatedSnapshots: GeneratedSnapshot[];
  snapshotBusy: boolean;
  canGenerateSnapshots: boolean;
  onGenerateSnapshots: (start: number, end: number, frames: number) => void;
  renderBusy: boolean;
  canRenderVideo: boolean;
  onRenderVideo: () => void;
  onViewComposition: () => void;
}

function CompiledArtifact({ preview, currentTime }: { preview: RemotePreview; currentTime: number }) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 1, height: 1 });
  const [frameStatus, setFrameStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [frameMessage, setFrameMessage] = useState('Loading the compiled composition…');
  const [frameAttempt, setFrameAttempt] = useState(0);
  const vertical = preview.aspectRatio === '9:16';
  const base = vertical ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
  const scale = Math.max(0.001, Math.min(canvasSize.width / base.width, canvasSize.height / base.height));
  const sendPlayhead = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage({
      channel: 'framescript-preview',
      type: 'seek',
      seconds: currentTime,
    }, '*');
  }, [currentTime]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => setCanvasSize({ width: canvas.clientWidth, height: canvas.clientHeight }));
    observer.observe(canvas);
    setCanvasSize({ width: canvas.clientWidth, height: canvas.clientHeight });
    return () => observer.disconnect();
  }, [preview.aspectRatio]);

  useLayoutEffect(() => {
    if (preview.type !== 'html') return;
    setFrameStatus('loading');
    setFrameMessage('Loading the compiled composition…');
    const timeout = window.setTimeout(() => {
      setFrameStatus('error');
      setFrameMessage('The HTML loaded, but its animation timeline did not become ready.');
    }, 20000);
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (event.data?.channel !== 'framescript-preview') return;
      if (event.data.type === 'ready') {
        window.clearTimeout(timeout);
        setFrameStatus('ready');
      } else if (event.data.type === 'error') {
        window.clearTimeout(timeout);
        setFrameStatus('error');
        setFrameMessage(String(event.data.message || 'The composition failed while starting.'));
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('message', handleMessage);
    };
  }, [preview.url, preview.type, frameAttempt]);

  useEffect(sendPlayhead, [sendPlayhead, preview.url]);

  return (
    <div
      ref={canvasRef}
      className="compiled-artifact-canvas"
      style={{ aspectRatio: vertical ? '9 / 16' : '16 / 9', width: vertical ? 'min(100%, 258.75px)' : '100%' }}
    >
      {preview.type === 'mp4' ? (
        <video className="compiled-artifact-video" src={preview.url} controls autoPlay loop playsInline />
      ) : (
        <iframe
          key={frameAttempt}
          ref={iframeRef}
          className="compiled-artifact-frame"
          title="Compiled HyperFrames output"
          src={preview.url}
          allow="autoplay; fullscreen"
          onLoad={sendPlayhead}
          style={{ width: base.width, height: base.height, transform: `scale(${scale})` }}
        />
      )}
      {preview.type === 'html' && frameStatus !== 'ready' && (
        <div className="compiled-preview-state" role={frameStatus === 'error' ? 'alert' : 'status'}>
          {frameStatus === 'loading' ? (
            <span className="compiled-preview-spinner" aria-hidden="true" />
          ) : (
            <span className="material-symbols-outlined text-[24px] text-light-error" aria-hidden="true">error</span>
          )}
          <span className="font-label text-label-lg text-center">{frameMessage}</span>
          {frameStatus === 'error' && (
            <button
              type="button"
              onClick={() => { setFrameStatus('loading'); setFrameAttempt(value => value + 1); }}
              className="rounded border border-light-outline-variant bg-light-surface px-gutter-md py-gutter-sm font-label text-label-sm text-light-on-surface hover:bg-light-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
            >
              Retry preview
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45;
}

export function VideoPreviewPane({
  project,
  currentTime,
  isPlaying,
  isMuted,
  captionsVisible,
  previewMode,
  voiceover,
  compilerLog,
  hasCompileError,
  onShowCompileError,
  onSetPreviewMode,
  onToggleCaptions,
  onTogglePlay,
  onRestart,
  onSeek,
  onToggleMute,
  remotePreview = null,
  generatedSnapshots,
  snapshotBusy,
  canGenerateSnapshots,
  onGenerateSnapshots,
  renderBusy,
  canRenderVideo,
  onRenderVideo,
  onViewComposition,
}: VideoPreviewPaneProps) {
  const { config, cues, script, totalDuration, totalFrames, snapshots } = project;
  const previewDuration = Math.max(totalDuration, voiceover?.duration ?? 0);
  const isVertical = config.aspect === '9:16';
  const [snapshotStart, setSnapshotStart] = useState('0');
  const [snapshotEnd, setSnapshotEnd] = useState(String(Number(previewDuration.toFixed(1))));
  const [snapshotFrameCount, setSnapshotFrameCount] = useState('8');

  useEffect(() => {
    const duration = remotePreview?.duration ?? previewDuration;
    setSnapshotEnd(String(Number(duration.toFixed(1))));
  }, [previewDuration, remotePreview?.duration, remotePreview?.jobId]);

  const currentFrame = Math.min(totalFrames, Math.max(0, Math.round(currentTime * config.fps)));

  let activeScene = config.scenes[0];
  for (const scene of config.scenes) {
    if (currentTime >= scene.start) {
      activeScene = scene;
    }
  }

  const activeCue = cues.find((c) => currentTime >= c.start && currentTime <= c.end) ?? null;

  const activeBeat = activeScene
    ? script.beats.find((b) => b.sceneId === activeScene.id)
    : undefined;

  const sceneElapsed = activeScene ? Math.max(0, currentTime - activeScene.start) : 0;
  const sceneProgress = activeScene
    ? Math.min(1, sceneElapsed / Math.max(0.1, activeScene.duration))
    : 0;

  // Compute subtle camera transform from JSON script beat
  const targetZoom = activeBeat?.camera?.zoom ?? 1.0;
  const zoomScale = 1 + (targetZoom - 1) * sceneProgress;
  let panX = 0;
  if (activeBeat?.camera?.pan === 'left-to-center') {
    panX = -8 + 8 * sceneProgress;
  } else if (activeBeat?.camera?.pan === 'right-to-center') {
    panX = 8 - 8 * sceneProgress;
  }
  const transitionOpacity =
    activeBeat?.transition?.startsWith('crossfade') && sceneElapsed < 0.18
      ? Math.max(0.35, sceneElapsed / 0.18)
      : 1;

  const canvasIsDark = isDarkHex(config.background);

  return (
    <section className="lg:col-span-6 flex flex-col bg-light-surface" aria-label="Video Preview">
      {/* Preview Header */}
      <div className="px-gutter-lg py-gutter-sm border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <h1 className="font-title text-title-md text-light-on-surface whitespace-nowrap">
            Video Preview
          </h1>
          <span className="font-code text-code-sm text-light-outline tabular-nums whitespace-nowrap">
            {formatResolutionDisplay(config.resolution)} · {config.fps} fps
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          {canRenderVideo && (
            <button
              type="button"
              onClick={onRenderVideo}
              disabled={renderBusy}
              className="inline-flex items-center justify-center gap-gutter-xs rounded bg-light-primary px-gutter-md py-gutter-sm font-label text-label-lg text-light-on-primary hover:bg-light-primary-container disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{renderBusy ? 'progress_activity' : 'movie'}</span>
              {renderBusy ? 'Rendering MP4…' : 'Render MP4'}
            </button>
          )}
          {remotePreview?.type === 'mp4' && remotePreview.htmlUrl && (
            <button
              type="button"
              onClick={onViewComposition}
              className="inline-flex items-center justify-center gap-gutter-xs rounded border border-light-outline-variant bg-light-surface px-gutter-md py-gutter-sm font-label text-label-lg text-light-on-surface hover:bg-light-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">web_asset</span>
              Composition preview
            </button>
          )}
          <div
            role="group"
            aria-label="Preview mode"
            className="inline-flex items-center gap-gutter-xs p-gutter-xs rounded bg-light-surface-container"
          >
            <button
              type="button"
              aria-pressed={previewMode === 'video'}
              onClick={() => onSetPreviewMode('video')}
              className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm font-label text-label-sm whitespace-nowrap shrink-0 transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
                previewMode === 'video'
                  ? 'bg-light-surface text-light-on-surface border border-light-outline-variant'
                  : 'text-light-on-surface-variant hover:text-light-on-surface border border-transparent'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[15px] ${
                  previewMode === 'video' ? 'text-light-secondary' : ''
                }`}
                aria-hidden="true"
              >
                smart_display
              </span>
              <span>Preview Video</span>
            </button>

            <button
              type="button"
              aria-pressed={previewMode === 'snapshots'}
              onClick={() => onSetPreviewMode('snapshots')}
              className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm font-label text-label-sm whitespace-nowrap shrink-0 transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
                previewMode === 'snapshots'
                  ? 'bg-light-surface text-light-on-surface border border-light-outline-variant'
                  : 'text-light-on-surface-variant hover:text-light-on-surface border border-transparent'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[15px] ${
                  previewMode === 'snapshots' ? 'text-light-secondary' : ''
                }`}
                aria-hidden="true"
              >
                photo_library
              </span>
              <span>Snapshots</span>
            </button>
          </div>

          <button
            type="button"
            aria-pressed={captionsVisible}
            onClick={onToggleCaptions}
            className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded border border-light-outline-variant font-label text-label-sm whitespace-nowrap shrink-0 transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
              captionsVisible
                ? 'bg-light-surface text-light-on-surface hover:bg-light-surface-container-low'
                : 'bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            <span
              className={`material-symbols-outlined text-[15px] ${
                captionsVisible ? 'text-light-secondary' : ''
              }`}
              aria-hidden="true"
            >
              closed_caption
            </span>
            <span>{captionsVisible ? 'Captions On' : 'Captions Off'}</span>
          </button>
        </div>
      </div>

      {/* Video Canvas Mat */}
      <div className="flex-1 p-gutter-lg bg-light-surface-container-low flex flex-col justify-center gap-gutter-md">
        {previewMode === 'video' ? (
          <div className="flex flex-col gap-gutter-md">
            {/* Aspect-Ratio Preview Canvas */}
            {remotePreview ? (
              <CompiledArtifact preview={remotePreview} currentTime={currentTime} />
            ) : <div
              style={{ backgroundColor: config.background }}
              className={`rounded-md border border-light-outline-variant flex flex-col justify-between relative overflow-hidden ${
                isVertical
                  ? 'aspect-[9/16] max-h-[460px] w-auto mx-auto p-gutter-lg min-w-[260px]'
                  : 'w-full aspect-video p-gutter-xl'
              }`}
            >
              {/* Top Frame Metadata */}
              <div className="flex items-center justify-between gap-gutter-sm z-10">
                <span className="font-code text-code-sm text-light-secondary bg-light-secondary-container px-gutter-sm py-gutter-xs rounded-sm whitespace-nowrap">
                  scene: {activeScene?.id ?? 'main'}
                </span>
                <span
                  className={`font-code text-code-sm tabular-nums whitespace-nowrap ${
                    canvasIsDark ? 'text-white/70' : 'text-light-outline'
                  }`}
                >
                  frame {String(currentFrame).padStart(4, '0')} /{' '}
                  {String(totalFrames).padStart(4, '0')}
                </span>
              </div>

              {/* Rendered Scene Content */}
              <div
                style={{
                  transform: `scale(${zoomScale.toFixed(4)}) translateX(${panX.toFixed(2)}px)`,
                  opacity: transitionOpacity,
                }}
                className="my-auto flex flex-col items-center text-center gap-gutter-sm max-w-md mx-auto transition-opacity duration-150"
              >
                <h2
                  className={`font-headline text-balance ${
                    isVertical ? 'text-headline-sm' : 'text-headline-lg'
                  } ${canvasIsDark ? 'text-white' : 'text-light-on-surface'}`}
                >
                  {activeScene?.title || 'Untitled Scene'}
                </h2>
                {activeScene?.subtitle ? (
                  <p
                    className={`font-body text-body-md text-pretty ${
                      canvasIsDark ? 'text-white/80' : 'text-light-on-surface-variant'
                    }`}
                  >
                    {activeScene.subtitle}
                  </p>
                ) : null}
              </div>

              {/* Live SRT Caption Overlay */}
              <div className="min-h-[38px] flex items-end justify-center z-10">
                {captionsVisible && activeCue ? (
                  <div className="mx-auto max-w-lg text-center px-gutter-md py-gutter-sm rounded bg-light-inverse-surface text-light-inverse-on-surface">
                    <p className="font-body text-body-md">{activeCue.text}</p>
                  </div>
                ) : null}
              </div>
            </div>}

            {/* Transport Controls & Scrubber */}
            <div className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-md">
              <div className="flex items-center gap-gutter-md">
                <div className="flex items-center gap-gutter-xs shrink-0">
                  <button
                    type="button"
                    aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                    onClick={onTogglePlay}
                    className="inline-flex items-center justify-center w-8 h-8 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary transition-colors duration-100 ease-state-change"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {isPlaying ? 'pause' : 'play_arrow'}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label="Restart preview"
                    onClick={onRestart}
                    className="inline-flex items-center justify-center w-8 h-8 rounded bg-light-surface text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary transition-colors duration-100 ease-state-change"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      replay
                    </span>
                  </button>
                </div>

                <span className="font-code text-code-sm text-light-on-surface tabular-nums shrink-0">
                  {formatTimecode(currentTime)} / {formatTimecode(previewDuration)}
                </span>

                <label htmlFor="timeline-scrubber" className="sr-only">
                  Seek timeline
                </label>
                <input
                  id="timeline-scrubber"
                  type="range"
                  min={0}
                  max={previewDuration}
                  step={0.1}
                  value={Math.min(previewDuration, currentTime)}
                  onChange={(e) => onSeek(parseFloat(e.target.value))}
                  className="flex-1 accent-light-secondary cursor-pointer min-w-0"
                />

                <button
                  type="button"
                  aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                  aria-pressed={isMuted}
                  onClick={onToggleMute}
                  className="inline-flex items-center justify-center w-8 h-8 rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary transition-colors duration-100 ease-state-change shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {isMuted ? 'volume_off' : 'volume_up'}
                  </span>
                </button>
              </div>

              {/* Minimalist Multi-Track Timeline Strip */}
              <div className="flex flex-col gap-gutter-xs pt-gutter-xs border-t border-light-outline-variant">
                <div className="grid grid-cols-12 items-center gap-gutter-xs">
                  <span className="col-span-2 font-code text-code-sm text-light-outline">
                    Scenes
                  </span>
                  <div className="col-span-10 flex items-center gap-gutter-xs min-w-0">
                    {config.scenes.map((scene) => {
                      const isActive = activeScene?.id === scene.id;
                      return (
                        <button
                          key={`${scene.id}-${scene.start}`}
                          type="button"
                          onClick={() => onSeek(scene.start)}
                          style={{ flexGrow: Math.max(1, scene.duration) }}
                          title={`Jump to ${scene.id} (${formatTimecode(scene.start)})`}
                          className={`text-left px-gutter-sm py-gutter-xs rounded-sm border font-code text-code-sm truncate min-w-0 transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
                            isActive
                              ? 'bg-light-secondary-container border-light-secondary text-light-on-secondary-container'
                              : 'bg-light-surface-container border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-high'
                          }`}
                        >
                          {scene.id}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-gutter-xs">
                  <span className="col-span-2 font-code text-code-sm text-light-outline">
                    Audio
                  </span>
                  <div className="col-span-10 px-gutter-sm py-gutter-xs rounded-sm bg-light-surface-container-low border border-light-outline-variant font-code text-code-sm text-light-on-surface-variant truncate tabular-nums">
                    {voiceover
                      ? `${voiceover.name} (00:00.0 – ${formatTimecode(voiceover.duration)})`
                      : 'No audio track'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Snapshots View */
          <div className="flex flex-col gap-gutter-md">
            <div className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between">
                <span className="font-title text-title-md text-light-on-surface">
                  {remotePreview?.jobId ? 'Compiled HyperFrames Snapshots' : 'Rendered Frame Snapshots'}
                </span>
                <span className="font-code text-code-sm text-light-outline tabular-nums">
                  {remotePreview?.jobId ? generatedSnapshots.length : snapshots.length} frames
                </span>
              </div>
              {remotePreview?.jobId ? (
                <div className="flex flex-wrap items-end gap-gutter-sm rounded bg-light-surface-container-low p-gutter-sm">
                  <label className="flex flex-col gap-gutter-xs font-label text-label-sm text-light-on-surface-variant">
                    From (seconds)
                    <input type="number" min="0" step="0.1" value={snapshotStart} onChange={event => setSnapshotStart(event.target.value)} className="w-28 rounded border border-light-outline-variant bg-light-surface px-gutter-sm py-gutter-xs font-code text-code-sm text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary" />
                  </label>
                  <label className="flex flex-col gap-gutter-xs font-label text-label-sm text-light-on-surface-variant">
                    To (seconds)
                    <input type="number" min="0.1" step="0.1" value={snapshotEnd} onChange={event => setSnapshotEnd(event.target.value)} className="w-28 rounded border border-light-outline-variant bg-light-surface px-gutter-sm py-gutter-xs font-code text-code-sm text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary" />
                  </label>
                  <label className="flex flex-col gap-gutter-xs font-label text-label-sm text-light-on-surface-variant">
                    Frames
                    <select value={snapshotFrameCount} onChange={event => setSnapshotFrameCount(event.target.value)} className="w-24 rounded border border-light-outline-variant bg-light-surface px-gutter-sm py-gutter-xs font-code text-code-sm text-light-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-secondary">
                      {[4, 8, 12, 16, 24].map(count => <option key={count} value={count}>{count}</option>)}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => onGenerateSnapshots(Number(snapshotStart), Number(snapshotEnd), Number(snapshotFrameCount))}
                    disabled={snapshotBusy || !canGenerateSnapshots}
                    className="inline-flex items-center justify-center gap-gutter-xs rounded bg-light-primary px-gutter-md py-gutter-sm font-label text-label-lg text-light-on-primary hover:bg-light-primary-container disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{snapshotBusy ? 'progress_activity' : 'photo_camera'}</span>
                    {snapshotBusy ? 'Capturing…' : 'Capture range'}
                  </button>
                </div>
              ) : (
                <p className="font-body text-body-sm text-light-on-surface-variant">Compile a project first to capture snapshots from the HyperFrames output.</p>
              )}
            </div>

            {remotePreview?.jobId && generatedSnapshots.length === 0 ? (
              <div className="rounded border border-dashed border-light-outline-variant bg-light-surface-container-low px-gutter-lg py-gutter-xl text-center font-body text-body-sm text-light-on-surface-variant">
                {snapshotBusy ? 'HyperFrames is capturing frames from the selected range…' : 'Choose a time range and capture frames from the compiled composition.'}
              </div>
            ) : remotePreview?.jobId ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                {generatedSnapshots.map((snap, index) => (
                  <button
                    key={`${snap.url}-${index}`}
                    type="button"
                    onClick={() => { onSeek(snap.time); onSetPreviewMode('video'); }}
                    className="text-left rounded-md border border-light-outline-variant bg-light-surface p-gutter-sm hover:border-light-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
                  >
                    <img src={snap.url} alt={`Compiled frame at ${formatTimecode(snap.time)}`} className={`mx-auto rounded-sm border border-light-outline-variant bg-black object-contain ${isVertical ? 'max-h-[360px] max-w-[202px]' : 'max-h-[220px] w-full'}`} />
                    <span className="mt-gutter-sm flex justify-between gap-gutter-sm font-code text-code-sm text-light-on-surface-variant">
                      <span>Frame {String(index + 1).padStart(2, '0')}</span><span>{formatTimecode(snap.time)}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
              {snapshots.map((snap) => {
                const snapDark = isDarkHex(snap.background);
                return (
                  <button
                    key={snap.id}
                    type="button"
                    onClick={() => {
                      onSeek(snap.time);
                      onSetPreviewMode('video');
                    }}
                    className="text-left bg-light-surface border border-light-outline-variant hover:border-light-secondary rounded-md p-gutter-md flex flex-col gap-gutter-sm transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
                  >
                    <div
                      style={{ backgroundColor: snap.background }}
                      className={`rounded-sm border border-light-outline-variant p-gutter-sm flex flex-col justify-between ${
                        isVertical
                          ? 'aspect-[9/16] max-h-[180px] w-auto mx-auto min-w-[105px]'
                          : 'aspect-video w-full'
                      }`}
                    >
                      <span className="font-code text-code-sm text-light-secondary">
                        scene: {snap.sceneId}
                      </span>
                      <span
                        className={`font-headline text-headline-sm text-center text-balance line-clamp-2 ${
                          snapDark ? 'text-white' : 'text-light-on-surface'
                        }`}
                      >
                        {snap.title}
                      </span>
                      <span
                        className={`font-code text-code-sm text-right tabular-nums ${
                          snapDark ? 'text-white/70' : 'text-light-outline'
                        }`}
                      >
                        {formatTimecode(snap.time)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-label text-label-sm text-light-on-surface tabular-nums">
                        Frame {String(snap.frame).padStart(4, '0')}
                      </span>
                      <span className="font-code text-code-sm text-light-outline tabular-nums">
                        {formatTimecode(snap.time)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            )}
          </div>
        )}
      </div>

      {/* Compiler & Renderer Output Footer */}
      <footer className="border-t border-light-outline-variant bg-light-surface px-gutter-lg py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <span
            className={`font-code text-code-sm shrink-0 ${
              hasCompileError ? 'text-light-error' : 'text-success'
            }`}
          >
            [renderer]
          </span>
          {hasCompileError ? (
            <button
              type="button"
              onClick={onShowCompileError}
              className="font-code text-code-sm text-light-error underline decoration-dotted underline-offset-2 truncate tabular-nums hover:text-light-on-error-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-error"
              title="Open full compile error details"
            >
              {compilerLog} · click for details
            </button>
          ) : (
            <span className="font-code text-code-sm text-light-on-surface-variant truncate tabular-nums">
              {compilerLog}
            </span>
          )}
        </div>
        <span className="font-code text-code-sm text-light-outline tabular-nums whitespace-nowrap">
          H.264 · MP4
        </span>
      </footer>
    </section>
  );
}
