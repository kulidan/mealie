/**
 * Resume support for Mealie shown inside a Home Assistant View Assist display.
 *
 * View Assist shows Mealie in an iframe whose address is fixed. Each time the display comes back
 * to that view (after a camera pop-up, the timers screen or any other view), the iframe loads the
 * fixed address again, and the cook loses the recipe and the position on the page.
 *
 * When Mealie is opened with `?va_resume=1`, it remembers the current page and scroll position in
 * the browser of that display, and goes back to them on the next load with the same parameter.
 * Without the parameter Mealie works as before.
 */

/** Query parameter that turns resume on for one page load. */
export const RESUME_PARAM = "va_resume";

/** Key in localStorage that holds the saved position. */
export const RESUME_STORAGE_KEY = "mealie-view-assist-resume";

/** A saved position that is older than this is not used (same limit as a cooking session). */
export const RESUME_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** Pages that are never saved: going back to them would not help the cook. */
const SKIPPED_PREFIXES = ["/login", "/logout", "/register", "/forgot-password", "/reset-password"];

export interface ResumeState {
  /** Full path of the page, with its query and hash, without the resume parameter. */
  path: string;
  /** Vertical scroll position of the page, in pixels. */
  scrollY: number;
  /** Time of the last change, in milliseconds since the epoch. */
  savedAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** True when the query of the current page asks for resume. */
export function isResumeRequest(query: Record<string, unknown>): boolean {
  const value = query[RESUME_PARAM];
  const first = Array.isArray(value) ? value[0] : value;
  return first !== undefined && first !== null && first !== "0" && first !== "false";
}

/** Removes the resume parameter from a full path and keeps the rest of the query and the hash. */
export function stripResumeParam(fullPath: string): string {
  const hashIndex = fullPath.indexOf("#");
  const hash = hashIndex >= 0 ? fullPath.slice(hashIndex) : "";
  const beforeHash = hashIndex >= 0 ? fullPath.slice(0, hashIndex) : fullPath;

  const queryIndex = beforeHash.indexOf("?");
  if (queryIndex < 0) {
    return fullPath;
  }

  const path = beforeHash.slice(0, queryIndex);
  const params = new URLSearchParams(beforeHash.slice(queryIndex + 1));
  params.delete(RESUME_PARAM);
  const query = params.toString();

  return `${path}${query ? `?${query}` : ""}${hash}`;
}

/**
 * True for a page that is worth going back to. The start page `/` is skipped: it only redirects to
 * the default page.
 */
export function isTrackablePath(path: string): boolean {
  const bare = path.split(/[?#]/)[0];
  if (!path.startsWith("/") || bare === "/") {
    return false;
  }
  return !SKIPPED_PREFIXES.some(prefix => bare === prefix || bare.startsWith(`${prefix}/`));
}

/** Reads the saved position. Returns null when there is none, it is damaged or it is too old. */
export function readResumeState(storage: StorageLike, now: number = Date.now()): ResumeState | null {
  let raw: string | null;
  try {
    raw = storage.getItem(RESUME_STORAGE_KEY);
  }
  catch {
    return null;
  }
  if (!raw) {
    return null;
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  }
  catch {
    return null;
  }

  if (typeof data !== "object" || data === null) {
    return null;
  }
  const { path, scrollY, savedAt } = data as Record<string, unknown>;
  if (typeof path !== "string" || !isTrackablePath(path) || typeof savedAt !== "number") {
    return null;
  }
  if (now - savedAt > RESUME_MAX_AGE_MS || savedAt > now + 60_000) {
    return null;
  }

  return { path, scrollY: typeof scrollY === "number" && scrollY > 0 ? Math.round(scrollY) : 0, savedAt };
}

function write(storage: StorageLike, state: ResumeState): void {
  try {
    storage.setItem(RESUME_STORAGE_KEY, JSON.stringify(state));
  }
  catch {
    // Storage can be full or blocked. Resume is a convenience, so nothing else happens.
  }
}

/**
 * Saves the page the cook opened. The scroll position is kept when it is the same page (a reload),
 * and starts at the top for a new page.
 */
export function saveResumePath(storage: StorageLike, fullPath: string, now: number = Date.now()): void {
  const path = stripResumeParam(fullPath);
  if (!isTrackablePath(path)) {
    return;
  }

  const current = readResumeState(storage, now);
  write(storage, { path, scrollY: current?.path === path ? current.scrollY : 0, savedAt: now });
}

/** Saves the scroll position of the page that is open. */
export function saveResumeScroll(storage: StorageLike, fullPath: string, scrollY: number, now: number = Date.now()): void {
  const path = stripResumeParam(fullPath);
  if (!isTrackablePath(path)) {
    return;
  }

  write(storage, { path, scrollY: Math.max(0, Math.round(scrollY)), savedAt: now });
}

/** The page to open instead of the requested one, or null to stay on the requested page. */
export function resumeTarget(state: ResumeState | null, requestedFullPath: string): string | null {
  if (!state) {
    return null;
  }

  return state.path === stripResumeParam(requestedFullPath) ? null : state.path;
}
