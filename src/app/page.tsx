"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { Sticker, type StickerName } from "@/components/ui/Sticker";
import { PageSkeleton } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/utils";
import { useAuth } from "@/components/shell/AuthProvider";
import { useStartDemo } from "@/components/shell/useStartDemo";
import { ReportPreview } from "@/components/shell/ReportPreview";

/** Where a logged-out visitor goes for an action that needs an account. */
function gated(path: string, loggedIn: boolean) {
  return loggedIn ? path : `/login?next=${encodeURIComponent(path)}`;
}

export default function Landing() {
  const t = useT();
  const router = useRouter();
  const { status } = useAuth();
  const { start, busy } = useStartDemo();

  useEffect(() => {
    if (status === "user") router.replace("/deals");
  }, [status, router]);

  if (status === "user") return <PageSkeleton label={t("common.loading")} />;
  const user = false; // logged-in visitors are redirected to /deals above; login page forwards to `next`

  return (
    <>
      {/* ---------------- hero */}
      <section className="relative overflow-hidden pb-14 pt-8 md:pb-20 md:pt-14" aria-labelledby="hero-title">
        <Sticker name="document" size="clamp(90px, 11vw, 160px)" float="a" absolute className="hide-phone" style={{ left: "4%", top: "16%" }} />
        <Sticker name="stamp" size="clamp(80px, 9vw, 130px)" float="b" absolute flip className="hide-phone" style={{ right: "5%", top: "12%" }} />
        <Sticker name="calendar" size="clamp(80px, 9vw, 130px)" float="b" absolute className="hide-phone" style={{ left: "9%", bottom: "8%" }} />
        <Sticker name="coin" size="clamp(70px, 8vw, 116px)" float="a" absolute className="hide-phone" style={{ right: "10%", bottom: "12%" }} />

        <div className="page relative z-[1] grid justify-items-center text-center">
          <Logo size="xl" asHeading label="aniq" />
          <p id="hero-title" className="mx-auto mt-[clamp(1.1rem,2.6vw,2.4rem)] max-w-[24em] font-display text-[clamp(1.45rem,3.4vw,2.6rem)] font-bold leading-[1.08] tracking-[-0.03em] text-balance">
            <span className="block">{t("landing.title.pre")}</span>
            <span className="hl mt-[0.14em]">{t("landing.title.hl")}</span>
          </p>
          <div className="btn-row hero-actions mt-8 justify-center">
            <Button href={gated("/deals/new?mode=roadmap", user)} variant="dark" size="l" arrow>
              {t("landing.start")}
            </Button>
            <Button href={gated("/deals/new?mode=check", user)} variant="white" size="l">
              {t("landing.check")}
            </Button>
          </div>
          {/* the icon sits in the text flow, so a two-line Uzbek label keeps it at the start of the first line */}
          <button
            type="button"
            className="hero-demo mt-5 min-h-11 max-w-[22em] rounded-full px-4 py-2.5 font-semibold text-blue underline-offset-4 hover:underline disabled:opacity-60"
            onClick={() => void start("check")}
            disabled={busy !== null}
          >
            <Icon name="sparkle" size={18} className="mr-2 inline-block align-[-0.2em]" />
            {busy ? t("landing.demoBusy") : t("landing.demo")}
          </button>
        </div>
      </section>

      {/* ---------------- how it works: three steps, each with a sticker */}
      <section className="page pb-12 md:pb-16" aria-labelledby="how-h">
        <h2 id="how-h" className="h3 mb-5">
          {t("landing.how.title")}
        </h2>
        <ol className="m-0 grid list-none gap-3.5 p-0 md:grid-cols-3">
          {HOW_STEPS.map((s, i) => (
            <li key={s.key} className="card card-s how-step">
              <div className="how-head">
                <span className="grid size-11 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-lime font-display text-[1.05rem] font-extrabold tabular-nums">
                  {i + 1}
                </span>
                <Sticker name={s.sticker} size={58} rotate={s.rotate} />
              </div>
              <div className="how-text grid gap-1.5">
                <h3 className="h4 text-[1.08rem] leading-snug">{t(`landing.how.${s.key}.title`)}</h3>
                <p className="m-0 text-[0.95rem] text-ink-3">{t(`landing.how.${s.key}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------------- bento of features, sized by importance */}
      <section className="page" aria-label={t("landing.features")}>
        <div className="bento">
          <Tile
            className="b-4x2 t-blue t-big"
            tag={`01 · ${t("mode.check")}`}
            title={t("landing.tile.check.title")}
            text={t("landing.tile.check.text")}
            go={t("landing.tile.check.go")}
            href={gated("/deals/new?mode=check", user)}
            art="shield"
          >
            <ReportPreview />
          </Tile>
          <Tile
            className="b-2 t-lime"
            tag={`02 · ${t("mode.roadmap")}`}
            title={t("landing.tile.roadmap.title")}
            text={t("landing.tile.roadmap.text")}
            go={t("landing.tile.roadmap.go")}
            href={gated("/deals/new?mode=roadmap", user)}
            art="bell"
          />
          <Tile
            className="b-2 t-dark"
            tag={`03 · ${t("landing.tile.builder.tag")}`}
            title={t("landing.tile.builder.title")}
            text={t("landing.tile.builder.text")}
            go={t("landing.tile.builder.go")}
            href={gated("/deals", user)}
            art="document"
          />
          <Tile className="b-2" tag="04" title={t("landing.tile.calc.title")} text={t("landing.tile.calc.text")} go={t("landing.tile.calc.go")} href="/calculator" art="coin" />
          <Tile className="b-2 t-pink" tag="05" title={t("landing.tile.rules.title")} text={t("landing.tile.rules.text")} go={t("landing.tile.rules.go")} href="/rules" art="check" />
        </div>
      </section>

      {/* ---------------- one honest number (the footer's own margin closes the page: no extra gap after the panel) */}
      <section className="page section !pb-4">
        <div className="panel grid gap-6 bg-dark p-7 text-white md:grid-cols-[auto_1fr] md:items-center md:gap-12 md:p-12">
          <div className="num text-[clamp(3.4rem,10vw,7.5rem)] text-lime">{t("landing.stat.value")}</div>
          <div className="grid gap-4">
            <p className="m-0 font-display text-[clamp(1.2rem,2.4vw,1.8rem)] font-bold leading-tight tracking-[-0.02em]">{t("landing.stat.text")}</p>
            <p className="m-0 text-sm text-white/70">{t("landing.stat.source")}</p>
            <div className="btn-row">
              {/* closing call to action — the demo already sits in the hero (the top bar does not repeat it here) */}
              <Button variant="lime" arrow href={gated("/deals/new?mode=roadmap", user)}>
                {t("landing.stat.cta")}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

const HOW_STEPS: Array<{ key: "1" | "2" | "3"; sticker: StickerName; rotate: number }> = [
  { key: "1", sticker: "document", rotate: -8 },
  { key: "2", sticker: "calendar", rotate: 6 },
  { key: "3", sticker: "stamp", rotate: -6 },
];

function Tile({
  className, tag, title, text, go, href, onClick, art, noArt, children,
}: {
  className?: string; tag: string; title: string; text: string; go: string; href?: string; onClick?: () => void;
  art: StickerName; noArt?: boolean; children?: ReactNode;
}) {
  const body = (
    <>
      <span className="tile-tag">{tag}</span>
      <h2 className="tile-title">{title}</h2>
      <p className="tile-text">{text}</p>
      {children}
      <span className="tile-go">
        <span className="circ" aria-hidden="true">
          <Icon name="arrow-right" size={18} />
        </span>
        {go}
      </span>
      {noArt ? null : <Sticker name={art} size="30%" className="tile-art" />}
    </>
  );
  if (href)
    return (
      <Link href={href} className={cx("tile", className)}>
        {body}
      </Link>
    );
  return (
    <button type="button" onClick={onClick} className={cx("tile text-left", className)}>
      {body}
    </button>
  );
}
