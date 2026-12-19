"use client";
import { useState } from "react";
import { api, ApiClientError } from "@/lib/api-client";
import { fmtDate, useI18n, useT } from "@/lib/i18n";
import type { Lang, Responsible, RoadmapTask, TaskStatus } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Countdown } from "@/components/ui/Countdown";
import { DocTypeIcon } from "@/components/ui/DocTypeIcon";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Field, Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { cx } from "@/components/ui/utils";
import { DateInput } from "@/components/tools/DateInput";
import { FIXED_TITLE_KINDS, keepNumbers, localizeBasis, sortTasks } from "./helpers";
import { errText, useFocusFirstField } from "./useDeal";

const RESPONSIBLE: Responsible[] = [
  "manager",
  "warehouse",
  "accountant",
  "logistics",
  "bank",
  "specialist",
  "issuer",
];

/**
 * Vertical roadmap timeline ordered by date. Hard deadlines (from the LC / UCP) are black and bolder.
 * Each task: done checkbox, title, due date + countdown, responsible, linked doc type, date basis, «ИИ» badge.
 */
export function Roadmap({
  dealId,
  tasks,
  today,
  hasLc,
  dealLang,
  onChanged,
  onTaskUpdated,
}: {
  dealId: string;
  tasks: RoadmapTask[];
  today: string;
  hasLc: boolean;
  /** Language the engine wrote the tasks in (the deal's report language). */
  dealLang?: Lang;
  onChanged: () => void;
  onTaskUpdated: (task: RoadmapTask) => void;
}) {
  const { t, lang } = useI18n();
  const from = dealLang ?? lang;
  // the engine's own deadlines have fixed titles — shown in the interface language; the rest stays as written
  const titleOf = (task: RoadmapTask) =>
    from !== lang && task.source === "rules" && FIXED_TITLE_KINDS.has(task.kind) ? t(`deal.task.title.${task.kind}`) : task.title;
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [regen, setRegen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const sorted = sortTasks(tasks);
  const done = tasks.filter((x) => x.status === "done").length;
  const openTasks = sorted.filter((x) => x.status !== "done");
  const doneTasks = sorted.filter((x) => x.status === "done");
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /**
   * One control for both states and the row's only marker: an empty ring (a hard deadline: a thick ink ring),
   * a lime check when done — click to reopen. 40 px hit area.
   */
  const checkbox = (task: RoadmapTask) => {
    const isDone = task.status === "done";
    return (
      <label className="-m-2 grid h-10 w-10 flex-none cursor-pointer place-items-center rounded-full hover:bg-bg-2">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={isDone}
          disabled={pending === task.id}
          onChange={() => void toggle(task)}
          aria-label={t(isDone ? "deal.roadmap.markTodo" : "deal.roadmap.markDone", { title: titleOf(task) })}
        />
        <span
          className={cx(
            "grid h-[22px] w-[22px] place-items-center rounded-full text-ink transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue peer-focus-visible:ring-offset-2",
            isDone
              ? "border-[1.5px] border-ink bg-lime"
              : task.hard
                ? "border-[2.5px] border-ink bg-paper"
                : "border-[1.5px] border-ink-3 bg-paper",
          )}
          aria-hidden="true"
        >
          {isDone ? <Icon name="check" size={12} /> : null}
        </span>
      </label>
    );
  };

  const toggle = async (task: RoadmapTask) => {
    const status: TaskStatus = task.status === "done" ? "todo" : "done";
    setPending(task.id);
    onTaskUpdated({ ...task, status });
    try {
      const r = await api<{ task: RoadmapTask }>(
        `/api/tasks/${encodeURIComponent(task.id)}`,
        { method: "PATCH", body: { status } },
      );
      onTaskUpdated(r.task);
    } catch (e) {
      onTaskUpdated(task);
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setPending(null);
    }
  };

  const regenerate = async () => {
    setRegen(true);
    try {
      await api(`/api/deals/${encodeURIComponent(dealId)}/roadmap`, {
        method: "POST",
      });
      toast.success(t("deal.roadmap.regenerated"));
      onChanged();
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "no_lc")
        toast.error(t("deal.roadmap.noLc"));
      else toast.error(t("common.error"), errText(e, ""));
    } finally {
      setRegen(false);
    }
  };

  return (
    <Card as="section" aria-labelledby="roadmap-h" className="@container">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 id="roadmap-h" className="h3">
            {t("deal.roadmap.title")}
          </h2>
          {tasks.length > 0 && (
            <Badge tone={done === tasks.length ? "ok" : "neutral"}>
              {t("common.of", { a: done, b: tasks.length })}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="s"
            icon="plus"
            onClick={() => setAdding(true)}
            aria-label={t("deal.roadmap.add")}
          >
            {/* the short label until the card itself is wide enough — the header stays one row */}
            <span className="@xl:hidden">{t("deal.roadmap.addShort")}</span>
            <span className="hidden @xl:inline">{t("deal.roadmap.add")}</span>
          </Button>
          {tasks.some((x) => x.dueDate) ? (
            <a
              className="btn btn-white btn-s btn-icon"
              href={`/api/deals/${encodeURIComponent(dealId)}/calendar.ics`}
              download
              aria-label={t("deal.action.ics")}
              title={t("deal.action.ics")}
            >
              <Icon name="calendar" size={18} />
            </a>
          ) : null}
          {hasLc && (
            <Button
              size="s"
              iconOnly
              icon="refresh"
              loading={regen}
              onClick={() => void regenerate()}
              aria-label={t("deal.roadmap.regenerate")}
              title={t("deal.roadmap.regenerate")}
            />
          )}
        </div>
      </div>
      {tasks.length > 0 && (
        <div className="progress is-lime mb-5 h-2" aria-hidden="true">
          <span
            style={{ width: `${Math.round((done / tasks.length) * 100)}%` }}
          />
        </div>
      )}

      {sorted.length === 0 ? (
        <EmptyState
          sticker="calendar"
          title={t("deal.roadmap.empty")}
          text={hasLc ? t("deal.roadmap.emptyText") : t("deal.roadmap.noLc")}
        />
      ) : (
        <>
          {openTasks.length === 0 ? (
            <p className="m-0 mb-3 flex items-center gap-2 rounded-field border-[1.5px] border-ink bg-lime px-4 py-2.5 text-[0.9rem] font-semibold">
              <Icon name="check" size={16} className="flex-none" />
              {t("deal.roadmap.allDone")}
            </p>
          ) : (
            // rows divided by hairlines; the check ring is the only marker of a row
            <ol className="m-0 grid p-0" style={{ listStyle: "none" }}>
              {openTasks.map((task, i) => {
                // collapsed: 3 tasks on phones, 8 on wider screens — the rest behind «Показать все»
                const hiddenCls = showAll ? "" : i >= 8 ? "hidden" : i >= 3 ? "max-md:hidden" : "";
                const long = (task.description?.length ?? 0) > 150;
                const open = expanded.has(task.id);
                const basis = task.dateBasis ? localizeBasis(task.dateBasis, from, lang) : null;
                return (
                  <li
                    key={task.id}
                    className={cx(
                      "grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 border-b border-line py-3.5 first:pt-1 last:border-b-0 sm:gap-x-3.5",
                      hiddenCls,
                    )}
                  >
                    <span className="pt-px">{checkbox(task)}</span>
                    <div className="min-w-0">
                      <span className="flex min-w-0 items-start gap-2">
                        <span
                          className={cx(
                            "min-w-0 text-[1rem] leading-snug break-words text-ink",
                            task.hard ? "font-bold" : "font-semibold",
                          )}
                        >
                          {titleOf(task)}
                        </span>
                        {task.docType ? (
                          <DocTypeIcon
                            docType={task.docType}
                            size={16}
                            label={t(`doctype.${task.docType}`)}
                            className="mt-[3px] flex-none text-ink-3"
                          />
                        ) : null}
                      </span>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {task.dueDate ? (
                          <Countdown
                            date={task.dueDate}
                            today={today}
                            showDate
                            className="h-auto max-w-full flex-wrap gap-y-0 whitespace-normal"
                          />
                        ) : (
                          <Badge>{t("deal.roadmap.noDate")}</Badge>
                        )}
                        {task.hard ? <Badge tone="dark">{t("deal.roadmap.hard")}</Badge> : null}
                        {task.responsible ? <Badge>{t(`role.${task.responsible}`)}</Badge> : null}
                        {task.status === "in_progress" || task.status === "blocked" ? (
                          <Badge tone={task.status === "blocked" ? "bad" : "info"}>
                            {t(`task.status.${task.status}`)}
                          </Badge>
                        ) : null}
                        {task.source === "ai" ? <Badge tone="lime">{t("deal.roadmap.ai")}</Badge> : null}
                        {task.source === "user" ? <Badge tone="info">{t("deal.roadmap.mine")}</Badge> : null}
                      </div>
                      {task.description ? (
                        <p
                          className={cx(
                            "mt-2 mb-0 text-[0.9rem] leading-snug text-ink-2",
                            long && !open && "line-clamp-2",
                          )}
                        >
                          {keepNumbers(task.description)}
                        </p>
                      ) : null}
                      {long ? (
                        <button
                          type="button"
                          className="-ml-1 inline-flex min-h-10 items-center rounded-pill px-1 text-[0.85rem] font-semibold text-blue hover:underline"
                          aria-expanded={open}
                          onClick={() => toggleExpanded(task.id)}
                        >
                          {open ? t("deal.roadmap.less") : t("deal.roadmap.more")}
                        </button>
                      ) : null}
                      {basis && !task.description?.includes(task.dateBasis!) ? (
                        <p className="mt-1.5 mb-0 flex items-center gap-1.5 text-[0.8rem] text-ink-3 tabular-nums">
                          <Icon name="clock" size={13} className="flex-none" />
                          {basis}
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {!showAll && openTasks.length > 3 ? (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className={cx(
                "my-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-pill border border-line bg-bg-2 px-4 text-[0.85rem] font-semibold hover:border-ink",
                openTasks.length <= 8 && "md:hidden",
              )}
            >
              <Icon name="chevron-down" size={16} />
              {t("deal.roadmap.showAll", { n: openTasks.length })}
            </button>
          ) : null}
          {doneTasks.length > 0 ? (
            <details className="group mt-2 rounded-card border border-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 px-3.5 text-[0.9rem] font-semibold [&::-webkit-details-marker]:hidden">
                <span className="grid h-6 w-6 flex-none place-items-center rounded-full border-[1.5px] border-ink bg-lime" aria-hidden="true">
                  <Icon name="check" size={12} />
                </span>
                <span className="min-w-0 flex-1">{t("deal.roadmap.doneCount", { n: doneTasks.length })}</span>
                <span className="text-[0.8rem] text-ink-3 group-open:hidden">{t("deal.roadmap.show")}</span>
                <Icon name="chevron-down" size={16} className="flex-none transition-transform group-open:rotate-180" />
              </summary>
              <ul className="m-0 grid border-t border-line p-1.5" style={{ listStyle: "none" }}>
                {doneTasks.map((task) => (
                  <li key={task.id} className="flex min-w-0 items-center gap-2.5 rounded-field px-2 py-0.5">
                    {checkbox(task)}
                    <span className="min-w-0 flex-1 text-[0.88rem] leading-snug text-ink-3">{titleOf(task)}</span>
                    {task.dueDate ? (
                      <span className="flex-none text-[0.8rem] text-ink-3 tabular-nums">{fmtDate(task.dueDate)}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}

      <AddTaskModal
        open={adding}
        onClose={() => setAdding(false)}
        dealId={dealId}
        onAdded={onChanged}
      />
    </Card>
  );
}

function AddTaskModal({
  open,
  onClose,
  dealId,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  dealId: string;
  onAdded: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [resp, setResp] = useState<Responsible | "">("");
  const [busy, setBusy] = useState(false);
  useFocusFirstField(open);
  const badDue = due !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(due);

  const add = async () => {
    if (!title.trim() || badDue) return;
    setBusy(true);
    try {
      await api(`/api/deals/${encodeURIComponent(dealId)}/tasks`, {
        method: "POST",
        body: {
          title: title.trim(),
          dueDate: due || null,
          responsible: resp || null,
        },
      });
      toast.success(t("deal.roadmap.added"));
      setTitle("");
      setDue("");
      setResp("");
      onClose();
      onAdded();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("deal.roadmap.addTitle")}
      footer={
        <>
          {!title.trim() ? (
            <span className="mr-auto self-center text-[0.8rem] text-ink-3">{t("deal.roadmap.needTitle")}</span>
          ) : null}
          <Button onClick={onClose}>{t("btn.cancel")}</Button>
          <Button
            variant="dark"
            icon="plus"
            loading={busy}
            disabled={!title.trim() || badDue}
            onClick={() => void add()}
          >
            {t("btn.add")}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Field label={t("deal.roadmap.taskTitle")}>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            autoFocus
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("deal.roadmap.taskDue")} aside={t("common.optional")} error={badDue ? t("deal.form.badDate") : undefined}>
            <DateInput
              placeholder={t("tools.b.datePh")}
              pickLabel={t("tools.b.datePick")}
              value={due}
              onChange={setDue}
            />
          </Field>
          <Field
            label={t("deal.roadmap.taskResponsible")}
            aside={t("common.optional")}
          >
            <Select
              value={resp}
              onChange={(e) => setResp(e.target.value as Responsible | "")}
            >
              <option value="">—</option>
              {RESPONSIBLE.map((r) => (
                <option key={r} value={r}>
                  {t(`role.${r}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}
