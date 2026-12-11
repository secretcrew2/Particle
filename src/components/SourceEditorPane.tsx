import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, KeyboardEvent } from 'react';
import type { CompileStatus, CompilerTarget, EditorTab, VoiceoverTrack } from '../types/studio';

interface SourceEditorPaneProps {
  compiler: CompilerTarget;
  compileStatus: CompileStatus;
  compileBusy: boolean;
  compileErrorMessage: string;
  onShowCompileError: () => void;
  onSelectCompiler: (target: CompilerTarget) => void;
  onValidate: () => void;
  onCompile: () => void;
  activeTab: EditorTab;
  onSelectTab: (tab: EditorTab) => void;
  sceneSource: string;
  srtSource: string;
  scriptSource: string;
  onChangeSceneSource: (value: string) => void;
  onChangeSrtSource: (value: string) => void;
  onChangeScriptSource: (value: string) => void;
  editorMetaLabel: string;
  editorMetaIsError: boolean;
  onFormatActiveEditor: () => void;
  onUploadSceneFile: (file: File) => void;
  onUploadSrtFile: (file: File) => void;
  onUploadScriptFile: (file: File) => void;
  voiceover: VoiceoverTrack | null;
  playbackProgress: number;
  onUploadVoiceover: (file: File) => void;
  onClearVoiceover: () => void;
  onDropFiles: (files: FileList) => void;
}

export function SourceEditorPane({
  compiler,
  compileStatus,
  compileBusy,
  compileErrorMessage,
  onShowCompileError,
  onSelectCompiler,
  onValidate,
  onCompile,
  activeTab,
  onSelectTab,
  sceneSource,
  srtSource,
  scriptSource,
  onChangeSceneSource,
  onChangeSrtSource,
  onChangeScriptSource,
  editorMetaLabel,
  editorMetaIsError,
  onFormatActiveEditor,
  onUploadSceneFile,
  onUploadSrtFile,
  onUploadScriptFile,
  voiceover,
  playbackProgress,
  onUploadVoiceover,
  onClearVoiceover,
  onDropFiles,
}: SourceEditorPaneProps) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sceneInputRef = useRef<HTMLInputElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const scriptInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const activeValue =
    activeTab === 'scene' ? sceneSource : activeTab === 'srt' ? srtSource : scriptSource;

  const lineCount = Math.max(20, activeValue.split('\n').length);
  const lineNumbers = Array.from({ length: lineCount }, (_, i) => i + 1);

  const handleEditorChange = (value: string) => {
    if (activeTab === 'scene') onChangeSceneSource(value);
    else if (activeTab === 'srt') onChangeSrtSource(value);
    else onChangeScriptSource(value);
  };

  const handleScroll = () => {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = activeValue.slice(0, start) + '  ' + activeValue.slice(end);
      handleEditorChange(next);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 2;
          textareaRef.current.selectionEnd = start + 2;
        }
      });
    }
  };

  const handleVoiceoverFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadVoiceover(file);
    }
    e.target.value = '';
  };

  const handleSourceFileChange = (e: ChangeEvent<HTMLInputElement>, onUpload: (file: File) => void) => {
    const file = e.target.files?.[0];
    if (file) onUpload(file);
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDraggingOver(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  const sceneTabLabel = compiler === 'neutrino' ? 'scene.json' : 'scene.mjs';

  return (
    <section
      className={`lg:col-span-6 flex flex-col border-b lg:border-b-0 lg:border-r border-light-outline-variant bg-light-surface relative ${
        isDraggingOver ? 'ring-2 ring-inset ring-light-secondary' : ''
      }`}
      aria-label="Source Editors and Voiceover"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="px-gutter-lg py-gutter-md border-b border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-title text-title-md text-light-on-surface">Editor workspace</span>
          <span className="font-body text-body-sm text-light-on-surface-variant">
            Pick a format, add your files, then validate and render.
          </span>
          <div className="flex flex-col gap-gutter-xs mt-gutter-xs">
            <span className="font-label text-label-sm text-light-on-surface-variant">Compiler format</span>
            <div role="group" aria-label="Compiler target" className="inline-flex w-fit items-center gap-gutter-xs p-gutter-xs rounded bg-light-surface-container">
              {(['neutrino', 'positron'] as const).map(target => {
                const selected = compiler === target;
                const label = target === 'neutrino' ? 'Neutrino · 9:16' : 'Positron · 16:9';
                return (
                  <button
                    key={target}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectCompiler(target)}
                    className={`px-gutter-sm py-gutter-xs rounded-sm font-code text-code-sm tabular-nums whitespace-nowrap transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${selected ? 'bg-light-surface text-light-on-surface border border-light-outline-variant' : 'text-light-on-surface-variant hover:text-light-on-surface border border-transparent'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          {compileStatus === 'error' && (
            <button
              type="button"
              onClick={onShowCompileError}
              aria-label="Open error details"
              title={compileErrorMessage}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-sm py-gutter-sm rounded bg-light-error-container text-light-on-error-container border border-light-error/30 hover:bg-light-error-container/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-error transition-colors duration-100 ease-state-change"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">error</span>
              <span className="font-label text-label-lg">Error · View details</span>
            </button>
          )}
          <button
            type="button"
            onClick={onValidate}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary transition-colors duration-100 ease-state-change whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">fact_check</span>
            <span className="font-label text-label-lg">Validate</span>
          </button>
          <button
            type="button"
            onClick={onCompile}
            disabled={compileBusy}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-60 disabled:cursor-wait focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary transition-colors duration-100 ease-state-change whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {compileBusy ? 'progress_activity' : compileStatus === 'compiled' ? 'play_circle' : 'movie' }
            </span>
            <span className="font-label text-label-lg">{compileBusy ? 'Compiling preview…' : 'Compile Preview'}</span>
          </button>
        </div>
      </div>
      {/* Editor Tab Bar */}
      <div className="px-gutter-lg py-gutter-sm border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm bg-light-surface">
        <div
          role="tablist"
          aria-label="Source editors"
          className="inline-flex items-center gap-gutter-xs p-gutter-xs rounded bg-light-surface-container"
        >
          <button
            role="tab"
            id="tab-scene"
            type="button"
            aria-selected={activeTab === 'scene'}
            aria-controls="panel-editor"
            onClick={() => onSelectTab('scene')}
            className={`inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-sm whitespace-nowrap shrink-0 transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
              activeTab === 'scene'
                ? 'bg-light-surface text-light-on-surface border border-light-outline-variant'
                : 'text-light-on-surface-variant hover:text-light-on-surface border border-transparent'
            }`}
          >
            <span
              className={`material-symbols-outlined text-[16px] ${
                activeTab === 'scene' ? 'text-light-secondary' : ''
              }`}
              aria-hidden="true"
            >
              data_object
            </span>
            <span className="font-label text-label-lg">{sceneTabLabel}</span>
          </button>

          <button
            role="tab"
            id="tab-srt"
            type="button"
            aria-selected={activeTab === 'srt'}
            aria-controls="panel-editor"
            onClick={() => onSelectTab('srt')}
            className={`inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-sm whitespace-nowrap shrink-0 transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
              activeTab === 'srt'
                ? 'bg-light-surface text-light-on-surface border border-light-outline-variant'
                : 'text-light-on-surface-variant hover:text-light-on-surface border border-transparent'
            }`}
          >
            <span
              className={`material-symbols-outlined text-[16px] ${
                activeTab === 'srt' ? 'text-light-secondary' : ''
              }`}
              aria-hidden="true"
            >
              subtitles
            </span>
            <span className="font-label text-label-lg">SRT Editor</span>
          </button>

          <button
            role="tab"
            id="tab-script"
            type="button"
            aria-selected={activeTab === 'script'}
            aria-controls="panel-editor"
            onClick={() => onSelectTab('script')}
            className={`inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-sm whitespace-nowrap shrink-0 transition-colors duration-100 ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary ${
              activeTab === 'script'
                ? 'bg-light-surface text-light-on-surface border border-light-outline-variant'
                : 'text-light-on-surface-variant hover:text-light-on-surface border border-transparent'
            }`}
          >
            <span
              className={`material-symbols-outlined text-[16px] ${
                activeTab === 'script' ? 'text-light-secondary' : ''
              }`}
              aria-hidden="true"
            >
              code
            </span>
            <span className="font-label text-label-lg">JSON Script Editor</span>
          </button>
        </div>

        <div className="flex items-center gap-gutter-sm shrink-0">
          <span
            role="status"
            className={`font-label text-label-sm tabular-nums whitespace-nowrap ${
              editorMetaIsError ? 'text-light-error' : 'text-light-on-surface-variant'
            }`}
          >
            {editorMetaLabel}
          </span>
          <span className="h-3.5 w-px bg-light-outline-variant" aria-hidden="true" />
          {activeTab === 'scene' ? (
            <>
              <input ref={sceneInputRef} type="file" accept=".mjs,.json" className="sr-only" onChange={e => handleSourceFileChange(e, onUploadSceneFile)} />
              <button type="button" onClick={() => sceneInputRef.current?.click()} className="px-gutter-sm py-gutter-xs rounded text-light-secondary hover:bg-light-secondary-container font-label text-label-sm whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary">Upload Scene</button>
            </>
          ) : activeTab === 'srt' ? (
            <>
              <input ref={srtInputRef} type="file" accept=".srt" className="sr-only" onChange={e => handleSourceFileChange(e, onUploadSrtFile)} />
              <button type="button" onClick={() => srtInputRef.current?.click()} className="px-gutter-sm py-gutter-xs rounded text-light-secondary hover:bg-light-secondary-container font-label text-label-sm whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary">Upload SRT</button>
            </>
          ) : (
            <>
              <input ref={scriptInputRef} type="file" accept=".json" className="sr-only" onChange={e => handleSourceFileChange(e, onUploadScriptFile)} />
              <button type="button" onClick={() => scriptInputRef.current?.click()} className="px-gutter-sm py-gutter-xs rounded text-light-secondary hover:bg-light-secondary-container font-label text-label-sm whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary">Upload JSON</button>
            </>
          )}
          <span className="h-3.5 w-px bg-light-outline-variant" aria-hidden="true" />
          <button
            type="button"
            onClick={onFormatActiveEditor}
            className="px-gutter-sm py-gutter-xs rounded text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm transition-colors duration-100 ease-state-change whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
          >
            Format
          </button>
        </div>
      </div>

      {/* Active Code Editor Panel */}
      <div
        id="panel-editor"
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        className="flex-1 flex min-h-[420px] max-h-[560px] bg-light-surface overflow-hidden"
      >
        <div
          ref={gutterRef}
          className="w-12 py-gutter-md bg-light-surface-container-low border-r border-light-outline-variant text-right pr-gutter-sm select-none font-code text-code-md text-light-outline tabular-nums overflow-hidden shrink-0"
          aria-hidden="true"
        >
          {lineNumbers.map((num) => (
            <div key={num} className="leading-[21px]">
              {num}
            </div>
          ))}
        </div>

        <label htmlFor="active-source-editor" className="sr-only">
          {activeTab === 'scene'
            ? 'Scene Configuration Editor'
            : activeTab === 'srt'
              ? 'SRT Subtitle Editor'
              : 'JSON Script Editor'}
        </label>
        <textarea
          ref={textareaRef}
          id="active-source-editor"
          spellCheck={false}
          value={activeValue}
          onChange={(e) => handleEditorChange(e.target.value)}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          className="flex-1 w-full p-gutter-md bg-light-surface text-light-on-surface font-code text-code-md leading-[21px] border-0 focus:outline-none focus:ring-0 resize-none overflow-auto"
        />
      </div>

      {/* Persistent Voiceover Upload Strip */}
      <div className="border-t border-light-outline-variant bg-light-surface-container-low px-gutter-lg py-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex flex-wrap items-center gap-gutter-sm min-w-0">
            <span className="font-title text-title-md text-light-on-surface whitespace-nowrap">
              Voiceover Audio
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              WAV, M4A, MP3, OGG, FLAC, or any audio type
            </span>
          </div>

          <div className="shrink-0">
            <input
              ref={fileInputRef}
              id="voiceover-file"
              type="file"
              accept="audio/*"
              onChange={handleVoiceoverFileChange}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline-variant hover:bg-light-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary transition-colors duration-100 ease-state-change whitespace-nowrap shrink-0"
            >
              <span
                className="material-symbols-outlined text-[18px] text-light-secondary"
                aria-hidden="true"
              >
                upload_file
              </span>
              <span className="font-label text-label-lg">Upload Voiceover</span>
            </button>
          </div>
        </div>

        {/* Attached Audio Track Card */}
        <div className="flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm rounded-md bg-light-surface border border-light-outline-variant">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded bg-light-secondary-container text-light-on-secondary-container shrink-0">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                graphic_eq
              </span>
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-code text-code-sm text-light-on-surface truncate">
                {voiceover ? voiceover.name : 'No voiceover attached'}
              </span>
              <span className="font-body text-body-sm text-light-outline tabular-nums truncate">
                {voiceover
                  ? voiceover.metaLabel
                  : 'Upload or drop .wav, .m4a, .mp3, or any audio file'}
              </span>
            </div>
          </div>

          {/* Minimalist Waveform Preview */}
          <div className="hidden sm:flex items-center gap-gutter-xs h-6 px-gutter-sm shrink-0" aria-hidden="true">
            {(voiceover?.waveform ?? Array.from({ length: 14 }, () => 0.2)).map((bar, idx, arr) => {
              const threshold = (idx + 1) / arr.length;
              const isActive = Boolean(voiceover) && (playbackProgress >= threshold || bar > 0.45);
              const heightPx = Math.max(6, Math.round(bar * 24));
              return (
                <span
                  key={idx}
                  style={{ height: `${heightPx}px` }}
                  className={`w-1 rounded-full transition-colors duration-100 ${
                    !voiceover
                      ? 'bg-light-outline-variant/60'
                      : isActive
                        ? 'bg-light-secondary'
                        : 'bg-light-outline-variant'
                  }`}
                />
              );
            })}
          </div>

          {voiceover ? (
            <button
              type="button"
              onClick={onClearVoiceover}
              aria-label="Remove voiceover file"
              className="inline-flex items-center justify-center w-7 h-7 rounded text-light-outline hover:text-light-on-surface hover:bg-light-surface-container-low transition-colors duration-100 ease-state-change shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-secondary"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                close
              </span>
            </button>
          ) : (
            <span className="w-7 h-7 shrink-0" aria-hidden="true" />
          )}
        </div>
      </div>
    </section>
  );
}
