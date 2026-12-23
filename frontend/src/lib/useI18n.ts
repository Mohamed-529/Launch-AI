import { useCallback } from "react";
import {
  localizeBusinessName,
  localizeBusinessShortName,
  translate,
  type Locale,
  type MessageKey,
} from "./i18n";

export function useI18n() {
  const locale: Locale = "en";

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [],
  );

  const bizName = useCallback(
    (businessId: string, fallback: string) => localizeBusinessName(businessId, fallback),
    [],
  );

  const bizShort = useCallback(
    (businessId: string, fallback: string) => localizeBusinessShortName(businessId, fallback),
    [],
  );

  return { locale, t, bizName, bizShort };
}

export type { Locale, MessageKey };
