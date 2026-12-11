import type { CompileStatus } from '../types/studio';

interface StudioHeaderProps {
  compileStatus: CompileStatus;
}

export function StudioHeader({
  compileStatus,
}: StudioHeaderProps) {
  const statusLabel =
    compileStatus === 'compiled'
      ? 'Compiled'
      : compileStatus === 'modified'
        ? 'Modified'
        : 'Error';

  const statusTextColor =
    compileStatus === 'compiled'
      ? 'text-success'
      : compileStatus === 'modified'
        ? 'text-warning'
        : 'text-light-error';

  const statusIcon =
    compileStatus === 'compiled'
      ? 'check_circle'
      : compileStatus === 'modified'
        ? 'edit_note'
        : 'error';

  return (
    <header className="border-b border-light-outline-variant bg-light-surface px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md">
      <div className="flex items-center gap-gutter-md min-w-0">
        <div className="flex items-center gap-gutter-sm shrink-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded bg-light-primary text-light-on-primary">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              movie_edit
            </span>
          </span>
          <div className="flex flex-col">
            <span className="font-headline text-headline-sm text-light-on-surface whitespace-nowrap">
              FrameScript
            </span>
            <span className="font-code text-code-sm text-light-outline whitespace-nowrap">
              product-walkthrough.fscript
            </span>
          </div>
        </div>

        <span
          className="h-5 w-px bg-light-outline-variant hidden sm:inline-block shrink-0"
          aria-hidden="true"
        />

        <span
          role="status"
          className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded bg-light-surface-container-low border border-light-outline-variant whitespace-nowrap shrink-0 ${statusTextColor}`}
        >
          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
            {statusIcon}
          </span>
          <span className="font-label text-label-sm">{statusLabel}</span>
        </span>
      </div>

    </header>
  );
}
