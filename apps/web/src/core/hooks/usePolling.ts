import { useEffect, useRef } from "react";

export type UsePollingOptions = {
  /** Polling araligi (ms). Default: 8000. */
  intervalMs?: number;
  /** Sekme arka planda iken polling'i duraklat. Default: true. */
  pauseWhenHidden?: boolean;
  /** Hook aktif degil (mount sirasinda calistirma). Default: false. */
  disabled?: boolean;
  /**
   * `tick` reject ederse cagrilir. Verilmezse hata sessizce yutulur (ama
   * unhandled rejection olusmaz). Polling her durumda devam eder.
   */
  onError?: (error: unknown) => void;
};

/**
 * Visibility-aware periyodik polling hook'u.
 *
 * `tick` her firing'de bir kere cagrilir; ilk firing immediate (mount sonrasi)
 * yapilir. Sekme background'a dustugunde polling duraklatilir (default).
 *
 * `tick` async olabilir; hook bir sonraki firing'i tick promise'i settle olunca
 * planlar (overlapping calls'i onlemek icin).
 */
export function usePolling(
  tick: (signal: { initial: boolean; cancelled: () => boolean }) => void | Promise<void>,
  options: UsePollingOptions = {},
) {
  const {
    intervalMs = 8000,
    pauseWhenHidden = true,
    disabled = false,
    onError,
  } = options;

  // tick fonksiyonu sik degisebilir; ref ile en gunceli yakala (effect'i
  // restart etmemek icin).
  const tickRef = useRef(tick);
  tickRef.current = tick;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (disabled) return;

    let cancelled = false;
    let timer: number | null = null;
    let isFirstRun = true;

    const isCancelled = () => cancelled;

    async function runOnce() {
      if (cancelled) return;
      const initial = isFirstRun;
      isFirstRun = false;
      try {
        await tickRef.current({ initial, cancelled: isCancelled });
      } catch (error) {
        // tick reject ederse unhandled rejection olusmasin; hatayi onError'a
        // ilet (varsa) ama polling'i durdurma -> finally yeniden planlar.
        if (!cancelled) {
          onErrorRef.current?.(error);
        }
      } finally {
        if (!cancelled) {
          schedule();
        }
      }
    }

    function schedule() {
      if (cancelled) return;
      if (pauseWhenHidden && typeof document !== "undefined" && document.hidden) {
        // Visibility geri donunce calisacak; timer kurmuyoruz.
        return;
      }
      timer = window.setTimeout(runOnce, intervalMs);
    }

    function handleVisibilityChange() {
      if (cancelled) return;
      if (document.hidden) {
        if (timer !== null) {
          window.clearTimeout(timer);
          timer = null;
        }
      } else if (timer === null) {
        // Foreground'a donduk ve scheduled tick yok; hemen tetikle.
        void runOnce();
      }
    }

    if (pauseWhenHidden && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    void runOnce();

    return () => {
      cancelled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      if (pauseWhenHidden && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [intervalMs, pauseWhenHidden, disabled]);
}
