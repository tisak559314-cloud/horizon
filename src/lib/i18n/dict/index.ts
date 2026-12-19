import type { Lang } from "@/lib/types";
import type { Dict } from "./types";
import { common } from "./common";
import { shell } from "./shell";
import { deal } from "./deal";
import { tools } from "./tools";

const areas = [common, shell, deal, tools];

export const dictionaries: Record<Lang, Dict> = {
  ru: Object.assign({}, ...areas.map((a) => a.ru)),
  uz: Object.assign({}, ...areas.map((a) => a.uz)),
  en: Object.assign({}, ...areas.map((a) => a.en)),
};
