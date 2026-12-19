import { requireUser } from "@/lib/server/auth";
import { handle, json, readJson } from "@/lib/server/http";
import { getSettings, updateSettings } from "@/lib/server/repos/users";
import { SettingsPatchZ } from "@/lib/server/schemas";
import type { UserSettings } from "@/lib/types";

export const GET = handle(async (req) => {
  const user = requireUser(req);
  return json({ settings: getSettings(user.id) });
});

export const PATCH = handle(async (req) => {
  const user = requireUser(req);
  const body = await readJson(req, SettingsPatchZ);
  const patch: Partial<Omit<UserSettings, "userId">> = {};
  if (body.lang) patch.lang = body.lang;
  if (body.reminderDays) patch.reminderDays = body.reminderDays;
  if (body.channels) patch.channels = { ...getSettings(user.id).channels, ...body.channels } as UserSettings["channels"];
  if (body.telegramChatId !== undefined) patch.telegramChatId = body.telegramChatId || null;
  return json({ settings: updateSettings(user.id, patch) });
});
