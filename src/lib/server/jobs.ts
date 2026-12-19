/**
 * In-process job queue (concurrency 2). Jobs never crash the queue: errors are caught and passed to onError.
 * Used for document extraction; `waitForIdle()` lets tests await background processing.
 */
type Job = { name: string; run: () => Promise<void>; onError?: (err: unknown) => void | Promise<void> };

interface QueueState {
  pending: Job[];
  running: number;
  idleWaiters: Array<() => void>;
}

declare global {
  var __aniqJobs: QueueState | undefined;
}

const CONCURRENCY = 2;

function state(): QueueState {
  if (!globalThis.__aniqJobs) globalThis.__aniqJobs = { pending: [], running: 0, idleWaiters: [] };
  return globalThis.__aniqJobs;
}

export function enqueue(name: string, run: () => Promise<void>, onError?: (err: unknown) => void | Promise<void>): void {
  state().pending.push({ name, run, onError });
  // start on the next tick so the HTTP response is not delayed by sync work inside the job
  setImmediate(pump);
}

function pump(): void {
  const s = state();
  while (s.running < CONCURRENCY && s.pending.length) {
    const job = s.pending.shift()!;
    s.running++;
    void (async () => {
      try {
        await job.run();
      } catch (err) {
        try {
          await job.onError?.(err);
        } catch {
          /* ignore */
        }
        if (!job.onError) console.error(`[aniq] job ${job.name} failed: ${err instanceof Error ? err.message.slice(0, 200) : "error"}`);
      } finally {
        s.running--;
        pump();
        checkIdle();
      }
    })();
  }
  checkIdle();
}

function checkIdle(): void {
  const s = state();
  if (s.running === 0 && s.pending.length === 0 && s.idleWaiters.length) {
    const w = s.idleWaiters.splice(0);
    w.forEach((fn) => fn());
  }
}

export function queueSize(): { pending: number; running: number } {
  const s = state();
  return { pending: s.pending.length, running: s.running };
}

/** Resolves when no job is pending or running. */
export function waitForIdle(timeoutMs = 60_000): Promise<void> {
  const s = state();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("waitForIdle timeout")), timeoutMs);
    const done = () => {
      clearTimeout(t);
      resolve();
    };
    // let a just-enqueued job (setImmediate) start first
    setImmediate(() => {
      if (s.running === 0 && s.pending.length === 0) done();
      else s.idleWaiters.push(done);
    });
  });
}
