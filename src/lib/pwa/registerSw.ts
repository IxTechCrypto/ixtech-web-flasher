/// <reference types="vite/client" />

export type PwaStatus = {
  offlineReady: boolean;
  updateAvailable: boolean;
  isInstalledPwa: boolean;
};

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

function detectInstalledPwa(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const standaloneDisplay = window.matchMedia?.("(display-mode: standalone)").matches ?? false;
  const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return standaloneDisplay || iosStandalone;
}

/**
 * Registers the offline bench-flashing Service Worker in production secure contexts.
 * Skips registration in Vite dev mode so HMR on :5179 is never polluted by stale caches.
 */
export function registerPwaServiceWorker(onStatus?: (status: PwaStatus) => void): void {
  const status: PwaStatus = {
    offlineReady: false,
    updateAvailable: false,
    isInstalledPwa: detectInstalledPwa(),
  };

  const emit = () => {
    onStatus?.({ ...status });
  };

  emit();

  if (typeof window === "undefined") {
    return;
  }

  window.addEventListener("appinstalled", () => {
    status.isInstalledPwa = true;
    emit();
  });

  if (!import.meta.env.PROD || !("serviceWorker" in navigator) || !window.isSecureContext) {
    return;
  }

  const register = async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js", {
        scope: "./",
      });

      if (registration.waiting) {
        status.updateAvailable = true;
      }
      if (registration.active && !registration.waiting) {
        status.offlineReady = true;
      }
      emit();

      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) {
          return;
        }
        installing.addEventListener("statechange", () => {
          if (installing.state !== "installed") {
            return;
          }
          if (navigator.serviceWorker.controller) {
            status.updateAvailable = true;
          } else {
            status.offlineReady = true;
          }
          emit();
        });
      });

      navigator.serviceWorker.addEventListener("controllerchange", () => {
        status.offlineReady = true;
        status.updateAvailable = false;
        emit();
      });
    } catch {
      // Service worker registration failure should never block flashing tools
    }
  };

  if (document.readyState === "complete") {
    void register();
  } else {
    window.addEventListener("load", () => {
      void register();
    }, { once: true });
  }
}

/**
 * Captures the browser's `beforeinstallprompt` event and returns a 1-click trigger
 * function that prompts installation and resolves with whether the user accepted.
 */
export function subscribeInstallPrompt(
  cb: (canInstall: boolean) => void,
): () => Promise<boolean> {
  let deferredPrompt: BeforeInstallPromptEvent | null = null;

  if (typeof window !== "undefined") {
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredPrompt = event as BeforeInstallPromptEvent;
      cb(true);
    });

    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      cb(false);
    });
  }

  return async () => {
    if (!deferredPrompt) {
      return false;
    }
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    cb(false);

    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    return choice.outcome === "accepted";
  };
}
