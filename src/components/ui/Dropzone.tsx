"use client";
import { useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { acceptLabel, cx, fileMatchesAccept, fileSize } from "./utils";

/** Upload state of one chosen file, drawn inside its row (status, progress line, error with retry). */
export interface FileUploadState {
  status: "waiting" | "uploading" | "processing" | "done" | "error";
  /** 0–100 while uploading. */
  percent?: number;
  /** Localized error text for status "error". */
  message?: string;
  /** Shows «Повторить» next to the error. */
  onRetry?: () => void;
}

interface Rejected {
  key: string;
  name: string;
  size: number;
  reason: string;
}

export interface DropzoneProps {
  /** Selected files (controlled). */
  files: File[];
  /** Called with the new full list (added files appended; single mode replaces). */
  onChange: (files: File[]) => void;
  /** Accept string, e.g. ".pdf,.docx,.jpg,.jpeg,.png". */
  accept?: string;
  multiple?: boolean;
  /** Max file size in MB (default 20 — the server's upload limit). */
  maxMb?: number;
  /** Title inside the zone; defaults to «Перетащите файл сюда или нажмите» (on touch screens «Выберите файл или сфотографируйте»). */
  title?: ReactNode;
  /** Gray line under the title; defaults to formats + size. */
  hint?: ReactNode;
  disabled?: boolean;
  /** Marks the zone as invalid (red dashed border), e.g. required file missing. */
  invalid?: boolean;
  /** Accessible name (also used as aria-label of the zone). */
  label: string;
  /** Extra controls per file row (e.g. a doc-type select). */
  renderFileExtra?: (file: File, index: number) => ReactNode;
  /** Status slot per file row (e.g. upload progress). */
  renderFileStatus?: (file: File, index: number) => ReactNode;
  /** Hide the remove buttons (e.g. while uploading). */
  locked?: boolean;
  /** Reports rejected files (wrong type / too big) as localized messages. */
  onReject?: (messages: string[]) => void;
  /** List rejected files inline under the zone (name + why + dismiss) instead of relying on a toast. */
  showRejected?: boolean;
  /** Upload state per file: status badge, a progress line along the row's bottom edge, error + retry. */
  fileState?: (file: File, index: number) => FileUploadState | undefined;
  className?: string;
}

/** "LC-2026-001.pdf" → "PDF" (max 4 letters), for the file badge. */
function fileExt(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1].slice(0, 4).toUpperCase() : "FILE";
}

/**
 * Drag & drop + click file picker, keyboard accessible (Enter/Space), shows chosen files with size.
 * @example <Dropzone label="Аккредитив" files={lc} onChange={setLc} accept=".pdf,.docx" />
 */
export function Dropzone({
  files, onChange, accept, multiple = false, maxMb = 20, title, hint, disabled, invalid, label,
  renderFileExtra, renderFileStatus, locked, onReject, showRejected, fileState, className,
}: DropzoneProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [rejectedFiles, setRejectedFiles] = useState<Rejected[]>([]);
  const formats = acceptLabel(accept) || "PDF, DOCX, JPG, PNG";
  const hintId = useId();
  // with a file chosen the big target shrinks to one row («Заменить файл» / «Добавить ещё»): the files are the content now
  const compact = files.length > 0;

  const add = (list: FileList | File[] | null) => {
    if (!list || disabled) return;
    const incoming = Array.from(list);
    const ok: File[] = [];
    const rejected: string[] = [];
    const inline: Rejected[] = [];
    for (const f of incoming) {
      const key = `${f.name}:${f.size}:${f.lastModified}`;
      if (!fileMatchesAccept(f, accept)) {
        rejected.push(t("common.fileRejected", { name: f.name }));
        inline.push({ key, name: f.name, size: f.size, reason: t("common.reject.type", { f: formats }) });
      } else if (f.size > maxMb * 1024 * 1024) {
        rejected.push(t("common.fileTooBig", { n: maxMb, name: f.name }));
        inline.push({ key, name: f.name, size: f.size, reason: t("common.reject.big", { n: maxMb }) });
      } else ok.push(f);
    }
    // a new pick replaces the old rejection list: it describes the last attempt only
    setRejectedFiles(inline);
    if (rejected.length) onReject?.(rejected);
    if (!ok.length) return;
    if (!multiple) onChange([ok[0]]);
    else {
      const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
      const seen = new Set(files.map(key));
      onChange([...files, ...ok.filter((f) => !seen.has(key(f)))]);
    }
  };

  const open = () => {
    if (!disabled) inputRef.current?.click();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    add(e.dataTransfer.files);
  };

  return (
    <div className={cx("grid gap-3", className)}>
      {/* while the chosen files upload (locked) the one-row «add more» zone would only be a disabled ghost — hide it */}
      <div
        hidden={locked && compact}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-describedby={hintId}
        aria-disabled={disabled || undefined}
        className={cx("dropzone", compact && "is-compact", over && "is-over", disabled && "is-disabled", invalid && "is-invalid")}
        onClick={open}
        onKeyDown={onKey}
        onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
        onDrop={onDrop}
      >
        <span className="dropzone-ico" aria-hidden="true">
          <Icon name={compact ? "plus" : "upload"} size={compact ? 20 : 24} />
        </span>
        <span className="dropzone-text">
          <span className="dropzone-title">
            {over ? (
              t("common.dropRelease")
            ) : compact ? (
              multiple ? t("common.dropMore") : t("common.dropReplace")
            ) : (
              title ?? (
                // nothing to drag on a phone: touch screens get «Выберите файл или сфотографируйте» (CSS picks one, no hydration flip)
                <>
                  <span className="dz-mouse">{multiple ? t("common.dropHereMany") : t("common.dropHere")}</span>
                  <span className="dz-touch">{multiple ? t("common.pickFiles") : t("common.pickFile")}</span>
                </>
              )
            )}
          </span>
          <span id={hintId} className="dropzone-hint">
            {hint ?? t("common.dropFormats", { f: formats, n: maxMb })}
          </span>
        </span>
        <input
          ref={inputRef}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {files.length > 0 && (
        <ul className="file-list" aria-label={t("common.files")}>
          {files.map((f, i) => {
            const s = fileSize(f.size);
            const st = fileState?.(f, i);
            return (
              <li key={`${f.name}-${f.size}-${i}`} className={cx("file-row", st && `is-${st.status}`)}>
                <span className="file-ext" aria-hidden="true">{fileExt(f.name)}</span>
                <span className="file-meta">
                  <span className="file-name" title={f.name}>{f.name}</span>
                  <span className="file-size">{t(`common.size.${s.unit}`, { n: s.n })}</span>
                </span>
                {renderFileExtra ? <span className="file-extra">{renderFileExtra(f, i)}</span> : null}
                {st ? <FileStatus state={st} /> : renderFileStatus ? <span className="file-status">{renderFileStatus(f, i)}</span> : null}
                {!locked && (
                  <button
                    type="button"
                    className="round-btn file-x"
                    style={{ width: 40, height: 40 }}
                    aria-label={`${t("btn.remove")}: ${f.name}`}
                    onClick={() => onChange(files.filter((_, j) => j !== i))}
                  >
                    <Icon name="x" size={16} />
                  </button>
                )}
                {st?.status === "error" ? (
                  <span className="file-err" role="alert">
                    <Icon name="alert" size={16} />
                    <span className="min-w-0 flex-1">{st.message || t("common.upload.error")}</span>
                    {st.onRetry ? (
                      <button type="button" className="file-retry" onClick={st.onRetry}>
                        <Icon name="refresh" size={15} />
                        {t("btn.retry")}
                      </button>
                    ) : null}
                  </span>
                ) : null}
                {st && (st.status === "uploading" || st.status === "processing") ? (
                  <span
                    className={cx("file-progress", st.status === "processing" && "is-indeterminate")}
                    role="progressbar"
                    aria-label={f.name}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={st.status === "uploading" ? (st.percent ?? 0) : undefined}
                  >
                    <span style={st.status === "uploading" ? { width: `${st.percent ?? 0}%` } : undefined} />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {showRejected && rejectedFiles.length > 0 && (
        <ul className="file-list file-list-rejected" aria-label={t("common.upload.error")}>
          {rejectedFiles.map((r) => (
            <li key={r.key} className="file-row is-rejected" role="alert">
              <span className="file-ext" aria-hidden="true">{fileExt(r.name)}</span>
              <span className="file-meta">
                <span className="file-name" title={r.name}>{r.name}</span>
                <span className="file-size file-reason">{r.reason}</span>
              </span>
              <button
                type="button"
                className="round-btn file-x"
                style={{ width: 40, height: 40 }}
                aria-label={`${t("btn.close")}: ${r.name}`}
                onClick={() => setRejectedFiles((xs) => xs.filter((x) => x.key !== r.key))}
              >
                <Icon name="x" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Right-hand status of a file row: queued / uploading N% / reading / uploaded / not uploaded. */
function FileStatus({ state }: { state: FileUploadState }) {
  const t = useT();
  const { status } = state;
  const cls =
    status === "done" ? "badge badge-ok" : status === "error" ? "badge badge-bad" : status === "waiting" ? "badge" : "badge badge-info";
  return (
    <span className="file-status" aria-live="polite">
      <span className={cx(cls, "tabular-nums")}>
        {status === "uploading" || status === "processing" ? <Spinner size={12} /> : null}
        {status === "done" ? <Icon name="check" size={13} stroke={2.6} /> : null}
        {status === "error" ? <Icon name="alert" size={13} stroke={2.4} /> : null}
        {status === "uploading"
          ? t("common.upload.sending", { p: state.percent ?? 0 })
          : status === "processing"
            ? t("common.upload.processing")
            : status === "done"
              ? t("common.upload.done")
              : status === "error"
                ? t("common.upload.error")
                : t("common.upload.waiting")}
      </span>
    </span>
  );
}
