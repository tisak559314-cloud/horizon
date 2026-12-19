/**
 * Boots the reminder scheduler once per Node.js server instance (not in the Edge runtime, not in tests).
 * Interval: ANIQ_SCHEDULER_MINUTES (default 10). Disable with ANIQ_DISABLE_SCHEDULER=1.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && !process.env.ANIQ_DISABLE_SCHEDULER) {
    const { startScheduler } = await import("./lib/server/services/notifications");
    startScheduler();
  }
}
