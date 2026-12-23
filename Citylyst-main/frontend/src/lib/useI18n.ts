import { useCallback } from "react";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import {
  localizeBusinessName,
  localizeBusinessShortName,
  pick,
  translate,
  type Locale,
  type MessageKey,
} from "./i18n";

export function useI18n() {
  const locale = useWorkspaceStore((s) => s.locale);
  const setLocale = useWorkspaceStore((s) => s.setLocale);

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  const bi = useCallback(<T,>(en: T, id: T): T => pick(locale, en, id), [locale]);

  const bizName = useCallback(
    (businessId: string, fallback: string) => localizeBusinessName(businessId, fallback, locale),
    [locale],
  );

  const bizShort = useCallback(
    (businessId: string, fallback: string) => localizeBusinessShortName(businessId, fallback, locale),
    [locale],
  );

  return { locale, setLocale, t, bi, bizName, bizShort };
}

export type { Locale, MessageKey };
