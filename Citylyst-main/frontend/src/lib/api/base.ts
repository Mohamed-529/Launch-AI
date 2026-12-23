/**
 * Which LaunchGrid API the browser talks to, decided by where the page itself is served from:
 *
 *   page on localhost, 127.x.x.x, [::1] or *.localhost  → the local backend
 *   page anywhere else (production and preview hosts)   → NEXT_PUBLIC_API_BASE_URL (the hosted API)
 *
 * Local testing never spends the hosted backend, and an online page never reaches for a laptop.
 *
 * The local backend is NEXT_PUBLIC_LOCAL_API_BASE_URL when set; otherwise NEXT_PUBLIC_API_BASE_URL when that
 * already points at a local host (e.g. a backend on another port); otherwise http://localhost:8000.
 */
export const DEFAULT_LOCAL_API_BASE = "http://localhost:8000";

export interface ApiBaseEnv {
  /** NEXT_PUBLIC_API_BASE_URL: the hosted API. */
  online?: string;
  /** NEXT_PUBLIC_LOCAL_API_BASE_URL: the backend used while the page runs locally. */
  local?: string;
}

function trimUrl(url: string | undefined): string {
  return (url ?? "").trim().replace(/\/+$/, "");
}

export function isLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    /^127(\.\d{1,3}){3}$/.test(host)
  );
}

function isLocalUrl(url: string): boolean {
  try {
    return isLocalHostname(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * The API base for a page served from `pageHostname`. Pass `null` when there is no page (server rendering);
 * `localPage` then decides, normally from NODE_ENV.
 */
export function pickApiBase(pageHostname: string | null, env: ApiBaseEnv, localPage = false): string {
  const online = trimUrl(env.online);
  const isLocal = pageHostname === null ? localPage : isLocalHostname(pageHostname);
  if (!isLocal) return online;
  return trimUrl(env.local) || (isLocalUrl(online) ? online : DEFAULT_LOCAL_API_BASE);
}
