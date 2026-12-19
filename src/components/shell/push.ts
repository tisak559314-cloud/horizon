"use client";
/**
 * Web Push in the browser: service worker /sw.js + PushManager subscription posted to the backend.
 */
import { api, ApiClientError } from "@/lib/api-client";

export type PushState = "unsupported" | "denied" | "default" | "granted";

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function pushPermission(): PushState {
  if (!pushSupported()) return "unsupported";
  return Notification.permission as PushState;
}

/** VAPID public key (base64url) → Uint8Array for applicationServerKey. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Is this browser already subscribed? */
export async function hasPushSubscription(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration("/");
  if (!reg) return false;
  return !!(await reg.pushManager.getSubscription());
}

/**
 * Registers /sw.js, asks for permission, subscribes with the server key and POSTs the subscription.
 * Throws Error("denied") when the user blocks notifications, Error("no_key") when the server has no VAPID key.
 */
export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw new Error("unsupported");
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("denied");
  const { key } = await api<{ key: string | null }>("/api/push/public-key");
  if (!key) throw new Error("no_key");
  const subscribe = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
  let sub = (await reg.pushManager.getSubscription()) ?? (await subscribe());
  try {
    await api("/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } });
  } catch (e) {
    // shared browser: this endpoint is registered to another account → drop it and register a fresh one, once
    if (!(e instanceof ApiClientError && e.code === "push_endpoint_taken")) throw e;
    await sub.unsubscribe();
    sub = await subscribe();
    await api("/api/push/subscribe", { method: "POST", body: { subscription: sub.toJSON() } });
  }
}

/**
 * Forgets this browser's push subscription on the server and in the browser (call while the session still exists, e.g. right before logout),
 * so the next account on a shared browser does not receive this account's reminders. Never throws.
 */
export async function forgetPushOnServer(): Promise<void> {
  try {
    if (!pushSupported()) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (!sub) return;
    await api("/api/push/subscribe", { method: "DELETE", body: { endpoint: sub.endpoint } });
    // and in the browser: the next account here starts with push off instead of «on» without a server row
    await sub.unsubscribe();
  } catch {
    // best effort: logout must not fail because of push
  }
}
