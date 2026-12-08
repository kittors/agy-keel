import { existsSync, readFileSync } from 'node:fs';
import { CUSTOM_I18N_PATH } from '../../../core/paths.ts';
import { CORE_ZH_DICT } from '../i18n-zh.ts';
import { ZH_EXT_1 } from './zh-ext-1.ts';
import { ZH_EXT_2 } from './zh-ext-2.ts';
import { ZH_EXT_3 } from './zh-ext-3.ts';
import { ZH_EXT_4 } from './zh-ext-4.ts';
import { ZH_EXT_5 } from './zh-ext-5.ts';
import { ZH_EXT_6 } from './zh-ext-6.ts';
import { ZH_EXT_7 } from './zh-ext-7.ts';
import { ZH_PART_1 } from './zh-part-1.ts';
import { ZH_PART_2 } from './zh-part-2.ts';
import { ZH_PART_3 } from './zh-part-3.ts';
import { ZH_PART_4 } from './zh-part-4.ts';
import { ZH_PART_5 } from './zh-part-5.ts';
import { ZH_PART_6 } from './zh-part-6.ts';
import { ZH_PART_7 } from './zh-part-7.ts';
import { ZH_PART_8 } from './zh-part-8.ts';
import { ZH_TPL_1 } from './zh-tpl-1.ts';
import { ZH_TPL_2 } from './zh-tpl-2.ts';
import { ZH_TPL_3 } from './zh-tpl-3.ts';
import { ZH_TPL_4 } from './zh-tpl-4.ts';

export const FULL_ZH_PARTS: readonly Readonly<Record<string, string>>[] = [
  ZH_PART_1,
  ZH_PART_2,
  ZH_PART_3,
  ZH_PART_4,
  ZH_PART_5,
  ZH_PART_6,
  ZH_PART_7,
  ZH_PART_8,
  ZH_EXT_1,
  ZH_EXT_2,
  ZH_EXT_3,
  ZH_EXT_4,
  ZH_EXT_5,
  ZH_EXT_6,
  ZH_EXT_7
];

export const FULL_ZH_TEMPLATE_PARTS: readonly ReadonlyArray<readonly [string, string]>[] = [
  ZH_TPL_1,
  ZH_TPL_2,
  ZH_TPL_3,
  ZH_TPL_4
];

const SLOT_ENUM_ZH: Readonly<Record<string, string>> = Object.freeze({
  remote: '远程',
  cloud: '云端',
  local: '本地',
  locally: '本地',
  remotely: '远程',
  'in the cloud': '云端',
  'on this computer': '本机',
  desktop: '桌面端',
  web: '网页端'
});

let cachedDict: Record<string, string> | null = null;
let cachedTemplates: Array<readonly [string, string]> | null = null;
let cachedPath = '';
let evictTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleEvict(): void {
  if (evictTimer) clearTimeout(evictTimer);
  evictTimer = setTimeout(() => {
    evictTimer = null;
    cachedDict = null;
    cachedTemplates = null;
    cachedPath = '';
  }, 90_000);
  evictTimer.unref?.();
}

export function clearFullZhDictCache(): void {
  if (evictTimer) {
    clearTimeout(evictTimer);
    evictTimer = null;
  }
  cachedDict = null;
  cachedTemplates = null;
  cachedPath = '';
}

export function loadFullZhDict(customPath = CUSTOM_I18N_PATH): Record<string, string> {
  if (cachedDict && cachedPath === customPath) {
    scheduleEvict();
    return cachedDict;
  }
  const merged: Record<string, string> = {};
  for (const part of FULL_ZH_PARTS) Object.assign(merged, part);
  Object.assign(merged, SLOT_ENUM_ZH, CORE_ZH_DICT);
  try {
    if (existsSync(customPath)) {
      const parsed = JSON.parse(readFileSync(customPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        let count = 0;
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (count++ >= 1200) break;
          if (typeof k === 'string' && typeof v === 'string' && k.length <= 360 && v.length <= 480) {
            merged[k] = v;
          }
        }
      }
    }
  } catch {}
  cachedDict = merged;
  cachedPath = customPath;
  scheduleEvict();
  return merged;
}

export function loadFullZhTemplates(): ReadonlyArray<readonly [string, string]> {
  if (cachedTemplates) {
    scheduleEvict();
    return cachedTemplates;
  }
  const list: Array<readonly [string, string]> = [];
  const seen = new Set<string>();
  for (const part of FULL_ZH_TEMPLATE_PARTS) {
    for (const pair of part) {
      const low = pair[0].toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      list.push(pair);
    }
  }
  cachedTemplates = list;
  scheduleEvict();
  return list;
}
