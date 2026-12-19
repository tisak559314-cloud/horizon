"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { Icon } from "@/components/ui/Icon";
import { initials } from "@/components/ui/utils";
import { useAuth } from "./AuthProvider";

/** Avatar button → menu with org, «Настройки», «Выйти». */
export function UserMenu() {
  const t = useT();
  const router = useRouter();
  const { user, org, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;
  return (
    <div className="dropdown" ref={ref}>
      <button
        ref={btnRef}
        type="button"
        className="avatar"
        aria-label={`${t("nav.userMenu")}: ${user.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
      >
        {initials(user.name)}
      </button>
      {open && (
        <div id={menuId} role="menu" className="dropdown-menu" style={{ minWidth: 240 }}>
          <div className="dropdown-head">
            <div className="font-bold leading-tight">{user.name}</div>
            <div className="truncate text-sm text-ink-3">{org?.name ?? user.email}</div>
          </div>
          <Link role="menuitem" href="/settings" className="dropdown-item" onClick={() => setOpen(false)}>
            <Icon name="settings" size={18} />
            {t("nav.settings")}
          </Link>
          <button
            role="menuitem"
            type="button"
            className="dropdown-item"
            onClick={async () => {
              setOpen(false);
              await logout();
              router.push("/");
            }}
          >
            <Icon name="logout" size={18} />
            {t("nav.logout")}
          </button>
        </div>
      )}
    </div>
  );
}
