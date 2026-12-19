"use client";
/**
 * «ИИ-чат по сделке»: one-line header, chat window fills the screen (input visible without scrolling),
 * streaming answer read from POST /api/deals/:id/chat (text/plain) with response.body.getReader() + TextDecoder.
 * History is kept in sessionStorage per deal. Must be mounted client-side only (it is, under RequireAuth).
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import type { DealDetail } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/utils";
import { ChatMarkdown } from "./ChatMarkdown";
import { DealToolFrame } from "./DealToolFrame";
import { chatPayload, fmtIsoDate, money, parseStoredChat, shippingDocCount, type ChatMessage } from "./format";
import { useDeal } from "./useDeal";

/**
 * The chat window is exactly one screen: top bar + window (+ the phone tab bar, which has its own room as body
 * padding). The site footer is not rendered under it, so only the message list scrolls — never the page around it.
 * Typing dots and the streaming caret (scoped to the chat; off with reduced motion).
 */
const CHAT_CSS = `
.chat-shell{height:calc(100dvh - var(--nav-h))}
html:has(.chat-shell) .app-footer{display:none}
@media (max-width:640px){html:has(.bottom-bar) .chat-shell{height:calc(100dvh - var(--nav-h) - var(--bottom-bar-h) - env(safe-area-inset-bottom))}
html:has(textarea:focus) .chat-shell{height:calc(100dvh - var(--nav-h) - 8px - env(safe-area-inset-bottom))}
html:has(textarea:focus) body:has(.chat-shell){padding-bottom:calc(8px + env(safe-area-inset-bottom))}}
.chat-dots{display:inline-flex;gap:4px}
.chat-dots span{width:6px;height:6px;border-radius:50%;background:currentColor;animation:chat-dot 1.1s ease-in-out infinite}
.chat-dots span:nth-child(2){animation-delay:.15s}.chat-dots span:nth-child(3){animation-delay:.3s}
@keyframes chat-dot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
.chat-live > div > :last-child::after{content:"";display:inline-block;width:.5em;height:1.05em;margin-left:2px;vertical-align:-.15em;border-radius:2px;background:var(--ink);animation:chat-caret 1s steps(1) infinite}
@keyframes chat-caret{50%{opacity:0}}
@media (prefers-reduced-motion:reduce){.chat-dots span,.chat-live > div > :last-child::after{animation:none}}
`;

const storageKey = (dealId: string) => `aniq_chat_${dealId}`;

function loadHistory(dealId: string): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    return parseStoredChat(window.sessionStorage.getItem(storageKey(dealId)));
  } catch {
    return [];
  }
}

/** An error answer from our own server: its message is already in the user's language. */
class ChatHttpError extends Error {}

/**
 * Text for a failed request. Only our server's own messages are shown as they are; the browser's network errors
 * («Failed to fetch», «Load failed», «NetworkError…») are English and technical — they become the localized line.
 */
export function chatErrorText(e: unknown, t: (k: string) => string, online = typeof navigator === "undefined" ? true : navigator.onLine): string {
  if (e instanceof ChatHttpError && e.message) return e.message;
  if (!online || e instanceof TypeError) return t("tools.chat.offline");
  return t("tools.chat.error");
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const ct = res.headers.get("content-type") ?? "";
    if (ct.includes("application/json")) {
      const j = (await res.json()) as { error?: { message?: string } };
      if (j?.error?.message) return j.error.message;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

/**
 * Starter questions fit the deal: «Объясни расхождения» only when the last check found some — otherwise it leads to
 * an empty (and billed) answer; a deal without open discrepancies gets «Что сделать на этой неделе?».
 */
export function starterQuestions(data: Pick<DealDetail, "latestRun"> | null, t: (k: string) => string): string[] {
  const open = data?.latestRun?.result?.summary.discrepancy ?? 0;
  return [t("tools.chat.q1"), t("tools.chat.q2"), open > 0 ? t("tools.chat.q3") : t("tools.chat.qWeek")];
}

export function DealChat({ dealId }: { dealId: string }) {
  const { t, lang } = useI18n();
  const { data } = useDeal(dealId);
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadHistory(dealId));
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The conversation just cleared — kept until the next question so «Вернуть» can bring it back. */
  const [undo, setUndo] = useState<ChatMessage[] | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  /** Index of the question just sent: the list moves up with the growing answer until that question reaches the top. */
  const pinRef = useRef<number | null>(null);
  const openedRef = useRef(false);

  // persist (not on every streamed token)
  useEffect(() => {
    if (streaming) return;
    try {
      window.sessionStorage.setItem(storageKey(dealId), JSON.stringify(messages.filter((m) => m.content.trim())));
    } catch {
      /* storage full / disabled — history just won't survive a reload */
    }
  }, [messages, streaming, dealId]);

  // The answer is read from its start: while it streams the list moves up with it only until the question reaches the
  // top, then stops (a long answer does not drag the reader to its end). Touching the list hands scrolling back to
  // the reader. A conversation restored from history opens at its end.
  useEffect(() => {
    const el = listRef.current;
    if (!el || !messages.length) return;
    if (pinRef.current !== null) {
      const q = el.querySelector<HTMLElement>(`[data-msg="${pinRef.current}"]`);
      if (q) {
        const target = Math.max(0, q.offsetTop - 16);
        if (el.scrollTop < target - 1) el.scrollTop = target;
      }
      if (!streaming) pinRef.current = null;
      openedRef.current = true;
      return;
    }
    if (!openedRef.current) {
      el.scrollTop = el.scrollHeight;
      openedRef.current = true;
    }
  }, [messages, streaming]);
  const release = () => {
    pinRef.current = null;
  };

  // stop streaming when leaving the page
  useEffect(() => () => abortRef.current?.abort(), []);

  // auto-grow the input up to ~6 lines
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input]);

  const send = useCallback(
    async (text: string, base?: ChatMessage[]) => {
      const q = text.trim();
      if (!q || streaming) return;
      const history: ChatMessage[] = [...(base ?? messages), { role: "user", content: q }];
      setMessages([...history, { role: "assistant", content: "" }]);
      setInput("");
      setError(null);
      setUndo(null);
      setStreaming(true);
      pinRef.current = history.length - 1;
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      let acc = "";
      const putLast = (content: string) =>
        setMessages((ms) => {
          const copy = ms.slice();
          const last = copy[copy.length - 1];
          if (last && last.role === "assistant") copy[copy.length - 1] = { role: "assistant", content };
          return copy;
        });
      try {
        const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: chatPayload(history) }),
          credentials: "same-origin",
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new ChatHttpError(await errorMessage(res, t("tools.chat.error")));
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          acc += decoder.decode(value, { stream: true });
          putLast(acc);
        }
        acc += decoder.decode();
        putLast(acc);
      } catch (e) {
        const aborted = ctrl.signal.aborted || (e instanceof DOMException && e.name === "AbortError");
        if (!aborted) setError(chatErrorText(e, t));
      } finally {
        // drop an empty assistant bubble (error before the first token, or stopped immediately)
        if (!acc.trim()) setMessages((ms) => (ms.length && ms[ms.length - 1].role === "assistant" && !ms[ms.length - 1].content.trim() ? ms.slice(0, -1) : ms));
        setStreaming(false);
        abortRef.current = null;
        inputRef.current?.focus({ preventScroll: true });
      }
    },
    [dealId, messages, streaming, t],
  );

  const stop = () => abortRef.current?.abort();

  const retry = () => {
    // resend the last user question
    const idx = [...messages].map((m) => m.role).lastIndexOf("user");
    if (idx < 0) return;
    const q = messages[idx].content;
    void send(q, messages.slice(0, idx));
  };

  const clear = () => {
    abortRef.current?.abort();
    const kept = messages.filter((m) => m.content.trim());
    setUndo(kept.length ? kept : null);
    setMessages([]);
    setError(null);
  };

  const restore = () => {
    if (!undo) return;
    openedRef.current = false;
    setMessages(undo);
    setUndo(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  const suggestions = starterQuestions(data, t);
  /** Under a conversation: only the questions not asked yet. */
  const asked = new Set(messages.filter((m) => m.role === "user").map((m) => m.content.trim()));
  const nextQuestions = suggestions.filter((q) => !asked.has(q));
  const terms = data?.effectiveTerms ?? null;
  const facts = [
    terms?.amount != null ? money(terms.amount, terms.currency, lang) : null,
    terms?.latestShipmentDate ? t("tools.chat.ctxShip", { d: fmtIsoDate(terms.latestShipmentDate) }) : null,
    // shipping documents only — the LC is the deal's basis, not one of «its documents» (same count as the tab and /deals)
    data ? t("tools.chat.ctxDocs", { n: shippingDocCount(data.documents) }) : null,
  ].filter((x): x is string => !!x);

  return (
    <DealToolFrame dealId={dealId} detail={data} active="chat" compact className="chat-shell flex min-h-[440px] flex-col pb-3 md:min-h-[560px]">
      <style>{CHAT_CSS}</style>
      {/* one-line section header: what this is, demo mode, clear */}
      {/* phones: the active tab already says «ИИ-чат» — the row goes, «Очистить» moves under the input */}
      <h1 className="sr-only">{t("tools.chat.title")}</h1>
      <header className="flex min-h-10 min-w-0 items-center gap-3 pb-2 max-sm:hidden">
        <span className="m-0 min-w-0 truncate font-display text-[1.15rem] font-extrabold tracking-[-0.03em] md:text-[1.3rem]" aria-hidden="true">
          {t("tools.chat.title")}
        </span>
        {data && !data.ai.enabled ? <Badge tone="warn">{t("tools.chat.demo")}</Badge> : null}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {messages.length ? (
            <Button size="s" variant="ghost" icon="trash" onClick={clear} aria-label={t("tools.chat.clear")} title={t("tools.chat.clear")} className="max-sm:w-10 max-sm:px-0">
              <span className="hide-phone">{t("tools.chat.clear")}</span>
            </Button>
          ) : null}
        </span>
      </header>

      <section className="card flex min-h-0 flex-1 flex-col overflow-hidden" style={{ padding: 0 }} aria-label={t("tools.chat.title")}>
        <div ref={listRef} onWheel={release} onTouchStart={release} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 md:px-8 md:py-8" aria-live="polite" aria-busy={streaming}>
          <div className={cx("mx-auto grid min-h-full w-full max-w-[780px]", messages.length ? "content-start" : "content-stretch")}>
            {messages.length === 0 ? (
              <div className="grid justify-items-center gap-4 py-2 text-center [align-content:safe_center] sm:gap-6 sm:py-4">
                {undo ? (
                  <p className="m-0 flex min-h-12 items-center gap-2 rounded-pill bg-bg-2 py-1 pl-4 pr-1 text-sm font-semibold text-ink-2" role="status">
                    {t("tools.chat.cleared")}
                    <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-pill bg-white px-3 font-semibold text-ink ring-1 ring-line hover:ring-ink" onClick={restore}>
                      <Icon name="refresh" size={14} />
                      {t("tools.chat.restore")}
                    </button>
                  </p>
                ) : null}
                <AiMark size={56} className="[@media(max-height:760px)]:max-sm:hidden" />
                {data && !data.ai.enabled ? (
                  <Badge tone="warn" className="sm:hidden">
                    {t("tools.chat.demo")}
                  </Badge>
                ) : null}
                <div className="grid w-full justify-items-center gap-3">
                  <p className="m-0 max-w-[26em] text-balance font-display text-[clamp(1.05rem,2.4vw,1.4rem)] font-bold leading-tight tracking-[-0.02em] max-sm:text-[1rem]">{t("tools.chat.welcome")}</p>
                  {facts.length ? (
                    <ul className="m-0 flex max-w-full list-none flex-wrap justify-center gap-1.5 p-0 sm:gap-2" aria-label={data?.deal.title}>
                      {facts.map((f) => (
                        <li key={f} className="badge tabular-nums">
                          {f}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {/* three short questions wrap onto two lines on a phone — nothing hides past the edge */}
                <div role="group" aria-label={t("tools.chat.quick")} className="flex w-full max-w-[560px] flex-wrap justify-center gap-2">
                  {suggestions.map((q, i) => (
                    <button key={i} type="button" className="chip min-h-11 max-w-full whitespace-normal text-center text-[0.92rem]" onClick={() => void send(q)} disabled={streaming}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ol className="m-0 grid list-none gap-6 p-0">
                {messages.map((m, i) => {
                  const last = i === messages.length - 1;
                  const live = streaming && last && m.role === "assistant";
                  return (
                    <li key={i} data-msg={i} className={cx("flex min-w-0 gap-3", m.role === "user" ? "justify-end" : "justify-start")}>
                      {m.role === "user" ? (
                        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[1.25rem] rounded-br-md bg-ink px-4 py-3 text-white">
                          <span className="sr-only">{t("tools.chat.you")}: </span>
                          {m.content}
                        </div>
                      ) : (
                        <>
                          <AiMark size={32} className="mt-0.5 hidden sm:grid" />
                          <div className="min-w-0 max-w-full flex-1 rounded-[1.25rem] rounded-tl-md bg-bg-2 px-4 py-3 text-ink sm:max-w-[92%] sm:flex-none">
                            <span className="sr-only">{t("tools.chat.ai")}: </span>
                            {m.content ? (
                              <div className={cx(live && "chat-live")}>
                                <ChatMarkdown text={m.content} />
                              </div>
                            ) : live ? (
                              <span className="inline-flex min-h-6 items-center gap-2 text-sm font-semibold text-ink-3" role="status">
                                <span className="chat-dots" aria-hidden="true">
                                  <span />
                                  <span />
                                  <span />
                                </span>
                                {t("tools.chat.thinking")}
                              </span>
                            ) : null}
                          </div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            {error ? (
              <div className="notice notice-bad mt-5 flex-wrap items-center justify-between" role="alert">
                <span>{error}</span>
                <Button size="s" icon="refresh" onClick={retry}>
                  {t("btn.retry")}
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="border-t border-line px-3 pb-3 pt-3 md:px-8 md:pb-5">
          <div className="mx-auto grid w-full max-w-[780px] gap-3">
            {messages.length && nextQuestions.length ? (
              <FadeRow label={t("tools.chat.quick")} className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 md:mx-0 md:px-0">
                {nextQuestions.map((q, i) => (
                  <button key={i} type="button" className="chip shrink-0 gap-1.5 text-sm" onClick={() => void send(q)} disabled={streaming}>
                    <Icon name="sparkle" size={14} className="text-ink-3" />
                    {q}
                  </button>
                ))}
              </FadeRow>
            ) : null}
            <form
              className="flex items-end gap-2 rounded-[1.4rem] border-[1.5px] border-transparent bg-bg-2 p-1.5 pl-2 transition-colors focus-within:border-ink focus-within:bg-white"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <label htmlFor="chat-input" className="sr-only">
                {t("tools.chat.inputLabel")}
              </label>
              <textarea
                id="chat-input"
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t("tools.chat.placeholder")}
                maxLength={8000}
                className="min-h-11 flex-1 resize-none border-0 bg-transparent px-2 py-[10px] text-base leading-6 text-ink outline-none placeholder:text-[#8a8fa0]"
                aria-describedby="chat-hint"
              />
              {streaming ? (
                <Button variant="white" iconOnly icon="x" aria-label={t("tools.chat.stop")} title={t("tools.chat.stop")} onClick={stop} />
              ) : (
                <Button type="submit" variant={input.trim() ? "dark" : "white"} iconOnly icon="send" aria-label={t("tools.chat.send")} title={t("tools.chat.send")} disabled={!input.trim()} />
              )}
            </form>
          </div>
        </div>
      </section>
      <div className="flex min-h-8 items-center justify-center gap-2 pt-1.5 max-sm:justify-between">
        <p id="chat-hint" className="m-0 text-center text-xs text-ink-3 max-sm:text-left">
          {t("tools.chat.note")} <span className="hide-phone">· {t("tools.chat.keys")}</span>
        </p>
        {messages.length ? (
          <Button size="s" variant="ghost" icon="trash" onClick={clear} aria-label={t("tools.chat.clear")} title={t("tools.chat.clear")} className="-mr-2 shrink-0 sm:hidden">
            {t("tools.chat.clear")}
          </Button>
        ) : null}
      </div>
    </DealToolFrame>
  );
}

/** A sideways-scrolling row of chips; the cut edge fades out (like the tabs), so a cut chip does not look broken. */
function FadeRow({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ s: false, e: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const s = el.scrollLeft > 2;
    const e = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges((p) => (p.s === s && p.e === e ? p : { s, e }));
  }, []);
  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, children]);
  const mask =
    edges.s && edges.e
      ? "linear-gradient(90deg,transparent,#000 56px,#000 calc(100% - 56px),transparent)"
      : edges.e
        ? "linear-gradient(90deg,#000 calc(100% - 72px),transparent)"
        : edges.s
          ? "linear-gradient(90deg,transparent,#000 72px)"
          : undefined;
  return (
    <div ref={ref} role="group" aria-label={label} onScroll={measure} className={className} style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}>
      {children}
    </div>
  );
}

/** Aniq's mark in the chat: lime circle with a black outline and a spark (no glow). */
function AiMark({ size, className }: { size: number; className?: string }) {
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-lime text-ink", className)} style={{ width: size, height: size }} aria-hidden="true">
      <Icon name="sparkle" size={Math.round(size * 0.48)} />
    </span>
  );
}
