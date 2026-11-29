import { describe, expect, test } from "vitest";
import {
  RESUME_MAX_AGE_MS,
  RESUME_STORAGE_KEY,
  isResumeRequest,
  isTrackablePath,
  readResumeState,
  resumeTarget,
  saveResumePath,
  saveResumeScroll,
  stripResumeParam,
  type StorageLike,
} from "./use-view-assist-resume";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: key => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

const NOW = Date.parse("2026-11-29T12:00:00Z");

describe("isResumeRequest", () => {
  test("is true for va_resume=1 and false without it", () => {
    expect(isResumeRequest({ va_resume: "1" })).toBe(true);
    expect(isResumeRequest({ va_resume: ["1"] })).toBe(true);
    expect(isResumeRequest({})).toBe(false);
    expect(isResumeRequest({ va_resume: "0" })).toBe(false);
    expect(isResumeRequest({ va_resume: "false" })).toBe(false);
  });
});

describe("stripResumeParam", () => {
  test("removes only the resume parameter", () => {
    expect(stripResumeParam("/?va_resume=1")).toBe("/");
    expect(stripResumeParam("/g/home/r/apple-cake?va_resume=1&tab=steps#step-3")).toBe("/g/home/r/apple-cake?tab=steps#step-3");
    expect(stripResumeParam("/g/home/r/apple-cake")).toBe("/g/home/r/apple-cake");
  });
});

describe("isTrackablePath", () => {
  test("skips the start page, which only redirects", () => {
    expect(isTrackablePath("/")).toBe(false);
    expect(isTrackablePath("/?va_resume=1")).toBe(false);
    expect(isTrackablePath("/g/home")).toBe(true);
  });

  test("skips the sign-in pages", () => {
    expect(isTrackablePath("/g/home/r/apple-cake")).toBe(true);
    expect(isTrackablePath("/login")).toBe(false);
    expect(isTrackablePath("/login?redirect=/g/home")).toBe(false);
    expect(isTrackablePath("https://example.com/")).toBe(false);
  });
});

describe("saved position", () => {
  test("saves the page and the scroll position, and reads them back", () => {
    const storage = memoryStorage();
    saveResumePath(storage, "/g/home/r/apple-cake?va_resume=1", NOW);
    saveResumeScroll(storage, "/g/home/r/apple-cake", 1234.6, NOW + 1000);

    expect(readResumeState(storage, NOW + 2000)).toEqual({ path: "/g/home/r/apple-cake", scrollY: 1235, savedAt: NOW + 1000 });
  });

  test("keeps the scroll position when the same page loads again, and resets it for a new page", () => {
    const storage = memoryStorage();
    saveResumeScroll(storage, "/g/home/r/apple-cake", 800, NOW);

    saveResumePath(storage, "/g/home/r/apple-cake", NOW + 1000);
    expect(readResumeState(storage, NOW + 1000)?.scrollY).toBe(800);

    saveResumePath(storage, "/g/home/r/banana-bread", NOW + 2000);
    expect(readResumeState(storage, NOW + 2000)).toEqual({ path: "/g/home/r/banana-bread", scrollY: 0, savedAt: NOW + 2000 });
  });

  test("does not save the sign-in page", () => {
    const storage = memoryStorage();
    saveResumePath(storage, "/g/home/r/apple-cake", NOW);
    saveResumePath(storage, "/login?redirect=%2F", NOW + 1000);

    expect(readResumeState(storage, NOW + 1000)?.path).toBe("/g/home/r/apple-cake");
  });

  test("ignores a position that is too old, damaged or from the future", () => {
    expect(readResumeState(memoryStorage(), NOW)).toBeNull();

    const old = memoryStorage({ [RESUME_STORAGE_KEY]: JSON.stringify({ path: "/g/home", scrollY: 0, savedAt: NOW - RESUME_MAX_AGE_MS - 1 }) });
    expect(readResumeState(old, NOW)).toBeNull();

    expect(readResumeState(memoryStorage({ [RESUME_STORAGE_KEY]: "{not json" }), NOW)).toBeNull();
    expect(readResumeState(memoryStorage({ [RESUME_STORAGE_KEY]: JSON.stringify({ path: 5, savedAt: NOW }) }), NOW)).toBeNull();

    const future = memoryStorage({ [RESUME_STORAGE_KEY]: JSON.stringify({ path: "/g/home", scrollY: 0, savedAt: NOW + 3_600_000 }) });
    expect(readResumeState(future, NOW)).toBeNull();
  });

  test("works when storage is blocked", () => {
    const blocked: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => saveResumePath(blocked, "/g/home", NOW)).not.toThrow();
    expect(readResumeState(blocked, NOW)).toBeNull();
  });
});

describe("resumeTarget", () => {
  const state = { path: "/g/home/r/apple-cake", scrollY: 500, savedAt: NOW };

  test("opens the saved page instead of the requested one", () => {
    expect(resumeTarget(state, "/?va_resume=1")).toBe("/g/home/r/apple-cake");
    expect(resumeTarget(state, "/g/home?va_resume=1")).toBe("/g/home/r/apple-cake");
  });

  test("stays when the saved page is the requested one, or when nothing is saved", () => {
    expect(resumeTarget(state, "/g/home/r/apple-cake?va_resume=1")).toBeNull();
    expect(resumeTarget(null, "/?va_resume=1")).toBeNull();
  });
});
