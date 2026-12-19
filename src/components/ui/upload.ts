/**
 * Upload with byte progress. fetch() cannot report upload progress, so this uses XMLHttpRequest
 * and keeps the same error contract as `api()` (server errors `{ error: { code, message } }` → ApiClientError).
 */
import { ApiClientError, isSessionExpiry, notifySessionExpired } from "@/lib/api-client";

/**
 * Files the server accepts (sniffMime in lib/server/services/documents.ts: PDF, DOCX, TXT, JPG, PNG, WEBP).
 * One list for every upload in the app, so /deals/new and the deal's own uploads promise the same formats.
 * @example <Dropzone accept={UPLOAD_ACCEPT} … />  acceptLabel(UPLOAD_ACCEPT) → "PDF, DOCX, TXT, JPG, PNG, WEBP"
 */
export const UPLOAD_ACCEPT = ".pdf,.docx,.txt,.jpg,.jpeg,.png,.webp";

export interface UploadProgress {
  loaded: number;
  total: number;
}

/**
 * @example await uploadForm<{ document: DocumentVersion }>(`/api/deals/${id}/documents`, fd, (p) => setPct(p.loaded / p.total));
 * Network failure → ApiClientError(0, "network", "").
 */
export function uploadForm<T>(url: string, body: FormData, onProgress?: (p: UploadProgress) => void, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    xhr.responseType = "text";
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress({ loaded: e.loaded, total: e.total });
      };
    }
    xhr.onload = () => {
      let data: unknown = xhr.responseText;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        /* plain text */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as T);
        return;
      }
      const err =
        data && typeof data === "object" && "error" in data
          ? (data as { error: { code: string; message: string } }).error
          : { code: `http_${xhr.status}`, message: typeof data === "string" ? data : xhr.statusText };
      if (isSessionExpiry(xhr.status, err.code, url)) notifySessionExpired();
      reject(new ApiClientError(xhr.status, err.code, err.message));
    };
    xhr.onerror = () => reject(new ApiClientError(0, "network", ""));
    xhr.onabort = () => reject(new ApiClientError(0, "aborted", ""));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(body);
  });
}
