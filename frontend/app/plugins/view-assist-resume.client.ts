import {
  isResumeRequest,
  readResumeState,
  resumeTarget,
  saveResumePath,
  saveResumeScroll,
  stripResumeParam,
} from "~/composables/use-view-assist-resume";

/** How long to try to restore the scroll position while the page is still loading. */
const SCROLL_RESTORE_MS = 5000;

/**
 * Goes back to the last page and scroll position when Mealie is opened with `?va_resume=1`
 * (a Home Assistant View Assist display), and keeps them up to date while the cook uses Mealie.
 * See `use-view-assist-resume.ts`.
 */
export default defineNuxtPlugin(() => {
  // Read the address the browser opened: the router may not have resolved its first page yet.
  if (!isResumeRequest(Object.fromEntries(new URLSearchParams(window.location.search)))) {
    return;
  }
  const router = useRouter();

  let storage: Storage;
  try {
    storage = window.localStorage;
  }
  catch {
    return;
  }

  let restoring = false;

  function restoreScroll(scrollY: number) {
    if (scrollY <= 0) {
      return;
    }
    restoring = true;
    const started = Date.now();
    const tick = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll >= scrollY || Date.now() - started > SCROLL_RESTORE_MS) {
        window.scrollTo(0, Math.min(scrollY, Math.max(0, maxScroll)));
        restoring = false;
        return;
      }
      window.setTimeout(tick, 100);
    };
    tick();
  }

  router.isReady().then(async () => {
    const state = readResumeState(storage);
    const requested = router.currentRoute.value.fullPath;
    const target = resumeTarget(state, requested);

    // Open the saved page, or drop the parameter from the address of the requested one.
    await router.replace(target ?? stripResumeParam(requested));
    if (state && (target || state.path === stripResumeParam(requested))) {
      restoreScroll(state.scrollY);
    }

    router.afterEach((to) => {
      saveResumePath(storage, to.fullPath);
    });
    saveResumePath(storage, router.currentRoute.value.fullPath);

    let pending: number | undefined;
    window.addEventListener("scroll", () => {
      if (restoring) {
        return;
      }
      window.clearTimeout(pending);
      pending = window.setTimeout(() => {
        saveResumeScroll(storage, router.currentRoute.value.fullPath, window.scrollY);
      }, 300);
    }, { passive: true });
  });
});
