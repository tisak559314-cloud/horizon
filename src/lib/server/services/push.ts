import fs from "node:fs";
import path from "node:path";
import webpush from "web-push";
import type { AppNotification } from "@/lib/types";
import { deletePushSub, listPushSubs } from "../repos/notifications";
import { dataDir } from "../util";

interface Vapid {
  publicKey: string;
  privateKey: string;
  subject: string;
}

declare global {
  var __aniqVapid: Vapid | undefined;
}

/** VAPID keys from env, else generated once into <dataDir>/vapid.json (never logged). */
export function getVapid(): Vapid {
  if (globalThis.__aniqVapid) return globalThis.__aniqVapid;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@aniq.local";
  let keys: { publicKey: string; privateKey: string } | null = null;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  } else {
    const file = path.join(dataDir(), "vapid.json");
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed?.publicKey && parsed?.privateKey) keys = { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
    } catch {
      /* not created yet */
    }
    if (!keys) {
      keys = webpush.generateVAPIDKeys();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
    }
  }
  globalThis.__aniqVapid = { ...keys, subject };
  return globalThis.__aniqVapid;
}

export function vapidPublicKey(): string {
  return getVapid().publicKey;
}

/** Sends a Web Push to every subscription of the user. Removes 404/410 subscriptions. Never throws. */
export async function sendPushToUser(userId: string, payload: { title: string; body: string; url?: string | null; tag?: string | null }): Promise<number> {
  const subs = listPushSubs(userId);
  if (!subs.length) return 0;
  let v: Vapid;
  try {
    v = getVapid();
  } catch {
    return 0;
  }
  const body = JSON.stringify({ title: payload.title, body: payload.body, url: payload.url ?? "/notifications", tag: payload.tag ?? undefined });
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
          vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey },
          TTL: 24 * 3600,
          timeout: 10_000,
        });
        sent++;
      } catch (err) {
        const code = (err as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) deletePushSub(s.id);
      }
    }),
  );
  return sent;
}

export function notificationPushPayload(n: AppNotification) {
  return { title: n.title, body: n.body, url: n.url, tag: n.dedupeKey };
}
