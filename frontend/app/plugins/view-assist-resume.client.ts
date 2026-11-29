import {
  RESUME_PARAM,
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
 *
 * The jump happens in a route middleware on the first navigation. If it waited until the first
 * page was shown, the start page (`pages/index.vue`) would redirect to the default page afterwards,
 * and that redirect would replace the saved page.
 */
export default defineNuxtPlugin((nuxtApp) => {
  // Read the address the browser opened: the router may not have resolved its first page yet.
  if (!isResumeRequest(Object.fromEntries(new URLSearchParams(window.location.search)))) {
    return;
  }

  let storage: Storage;
  try {
    storage = window.localStorage;
  }
  catch {
    return;
  }

  const router = useRouter();
  const initialState = readResumeState(storage);
  let firstNavigation = true;
  let tracking = false;
  let restoring = false;

  addRouteMiddleware("view-assist-resume", (to) => {
    if (!firstNavigation) {
      return;
    }
    firstNavigation = false;

    const target = resumeTarget(initialState, to.fullPath);
    if (target) {
      return navigateTo(target, { replace: true });
    }
    if (to.query[RESUME_PARAM] !== undefined) {
      return navigateTo(stripResumeParam(to.fullPath), { replace: true });
    }
  }, { global: true });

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

  function startTracking() {
    tracking = true;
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
  }

  // Start saving only when the first real page is on screen, so neither the start page nor its
  // redirect replaces the saved position.
  nuxtApp.hook("page:finish", () => {
    if (tracking) {
      return;
    }
    const current = stripResumeParam(router.currentRoute.value.fullPath);
    if (current === "/") {
      return;
    }
    if (initialState && initialState.path === current) {
      restoreScroll(initialState.scrollY);
    }
    startTracking();
  });
});
