/** @vitest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePolling } from "@core/hooks/usePolling";

describe("usePolling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("mount sonrasi tick'i immediate calistirir", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    renderHook(() => usePolling(tick, { intervalMs: 1000 }));
    // Microtasks flush
    await act(async () => {
      await Promise.resolve();
    });
    expect(tick).toHaveBeenCalledTimes(1);
    expect(tick.mock.calls[0][0]).toMatchObject({ initial: true });
  });

  it("interval gectikten sonra ardisik tick atilir", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    renderHook(() => usePolling(tick, { intervalMs: 1000 }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(tick).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick.mock.calls[1][0]).toMatchObject({ initial: false });
  });

  it("unmount sonrasi yeni tick atilmaz", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    const { unmount } = renderHook(() => usePolling(tick, { intervalMs: 1000 }));
    await act(async () => {
      await Promise.resolve();
    });
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("disabled iken tick atilmaz", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    renderHook(() => usePolling(tick, { intervalMs: 1000, disabled: true }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(tick).not.toHaveBeenCalled();
  });
});
