"use client";
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { useT } from "@/lib/i18n";
import type { DocType, DocumentVersion } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Dropzone } from "@/components/ui/Dropzone";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Field";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { UPLOAD_ACCEPT } from "@/components/ui/upload";
import { UPLOAD_DOC_TYPES, UPLOAD_MAX_MB } from "./helpers";
import { errText } from "./useDeal";

type FileState =
  | { state: "idle" }
  | { state: "uploading" }
  | { state: "done" }
  | { state: "error"; message: string };

export interface UploadPanelProps {
  dealId: string;
  /** Initial doc type for new files ("auto" = let the server detect). */
  docType?: DocType | "auto";
  /** Hide the per-file type select (e.g. LC upload, new version of an existing document). */
  fixedType?: boolean;
  /** New version of an existing document. */
  replacesDocumentKey?: string;
  multiple?: boolean;
  /** Accessible name of the drop zone. */
  label: string;
  title?: ReactNode;
  /** Text of the submit button. */
  submitLabel?: string;
  onUploaded?: (docs: DocumentVersion[]) => void;
  className?: string;
}

/**
 * Drop zone + per-file document type + upload button. Files are sent one by one to
 * POST /api/deals/:id/documents; processing continues in the background (the deal page polls).
 */
export function UploadPanel({
  dealId,
  docType = "auto",
  fixedType,
  replacesDocumentKey,
  multiple = true,
  label,
  title,
  submitLabel,
  onUploaded,
  className,
}: UploadPanelProps) {
  const t = useT();
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [types, setTypes] = useState<Array<DocType | "auto">>([]);
  const [status, setStatus] = useState<FileState[]>([]);
  const [busy, setBusy] = useState(false);

  // a new preset (e.g. «Загрузить» next to a missing document) applies to the listed files too
  const [prevPreset, setPrevPreset] = useState(docType);
  if (prevPreset !== docType) {
    setPrevPreset(docType);
    setTypes((ts) => ts.map(() => docType));
  }

  const change = (next: File[]) => {
    // keep the chosen type for files that stay in the list
    const prev = new Map(files.map((f, i) => [f, types[i] ?? docType]));
    setFiles(next);
    setTypes(next.map((f) => prev.get(f) ?? docType));
    setStatus(next.map(() => ({ state: "idle" })));
  };

  const upload = async () => {
    if (!files.length || busy) return;
    setBusy(true);
    const done: DocumentVersion[] = [];
    const st: FileState[] = files.map(() => ({ state: "idle" }));
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      st[i] = { state: "uploading" };
      setStatus([...st]);
      const fd = new FormData();
      fd.append("file", files[i]);
      const ty = fixedType ? docType : (types[i] ?? docType);
      if (ty && ty !== "auto") fd.append("docType", ty);
      if (replacesDocumentKey)
        fd.append("replacesDocumentKey", replacesDocumentKey);
      try {
        const r = await api<{ document: DocumentVersion }>(
          `/api/deals/${encodeURIComponent(dealId)}/documents`,
          { method: "POST", body: fd },
        );
        done.push(r.document);
        st[i] = { state: "done" };
      } catch (e) {
        failed++;
        st[i] = { state: "error", message: errText(e, t("common.error")) };
      }
      setStatus([...st]);
    }
    setBusy(false);
    if (done.length) {
      toast.success(
        t("deal.upload.sent", { n: done.length }),
        t("deal.upload.sentHint"),
      );
      onUploaded?.(done);
    }
    if (failed) {
      // keep only the failed files so the user can retry
      const keepIdx = st
        .map((s, i) => (s.state === "error" ? i : -1))
        .filter((i) => i >= 0);
      setFiles(keepIdx.map((i) => files[i]));
      setTypes(keepIdx.map((i) => types[i] ?? docType));
      setStatus(keepIdx.map((i) => st[i]));
    } else {
      setFiles([]);
      setTypes([]);
      setStatus([]);
    }
  };

  return (
    <div className={className}>
      <Dropzone
        label={label}
        title={title}
        files={files}
        onChange={change}
        accept={UPLOAD_ACCEPT}
        multiple={multiple}
        maxMb={UPLOAD_MAX_MB}
        locked={busy}
        disabled={busy}
        onReject={(msgs) => toast.error(msgs[0], msgs.slice(1).join(" "))}
        renderFileExtra={
          fixedType
            ? undefined
            : (f, i) => (
                <Select
                  size="s"
                  aria-label={`${t("deal.upload.docType")}: ${f.name}`}
                  value={types[i] ?? docType}
                  disabled={busy}
                  onChange={(e) =>
                    setTypes((ts) =>
                      ts.map((x, j) =>
                        j === i ? (e.target.value as DocType | "auto") : x,
                      ),
                    )
                  }
                  className="w-auto max-w-[12rem] sm:max-w-[15rem]"
                >
                  <option value="auto">{t("doctype.auto")}</option>
                  {UPLOAD_DOC_TYPES.map((d) => (
                    <option key={d} value={d}>
                      {t(`doctype.${d}`)}
                    </option>
                  ))}
                </Select>
              )
        }
        renderFileStatus={(_, i) => {
          const s = status[i];
          if (!s || s.state === "idle") return null;
          if (s.state === "uploading")
            return <Spinner size={18} label={t("deal.upload.uploading")} />;
          if (s.state === "done")
            return (
              <Icon
                name="check"
                size={18}
                label={t("deal.upload.done")}
                className="text-mint"
              />
            );
          return (
            <span className="text-xs font-semibold text-red-ink" role="alert">
              {s.message}
            </span>
          );
        }}
      />
      {files.length > 0 && (
        <div className="btn-row mt-3">
          <Button
            variant="dark"
            icon="upload"
            loading={busy}
            onClick={() => void upload()}
          >
            {submitLabel ?? t("deal.upload.submit", { n: files.length })}
          </Button>
        </div>
      )}
    </div>
  );
}
