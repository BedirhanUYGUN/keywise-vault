import type { FormEvent } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useProjectCreate } from "@features/projects/hooks/useProjectCreate";

const mockCreateProject = vi.fn();

vi.mock("@core/api/client", () => ({
  createProject: (...args: unknown[]) => mockCreateProject(...args),
}));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

function setup(overrides: {
  canCreateProject?: boolean;
  refreshUser?: () => Promise<void>;
  refreshProjects?: () => Promise<boolean | void> | boolean | void;
} = {}) {
  const params = {
    canCreateProject: true,
    refreshUser: vi.fn().mockResolvedValue(undefined),
    refreshProjects: vi.fn().mockResolvedValue(undefined),
    showToast: vi.fn(),
    onCreated: vi.fn(),
    ...overrides,
  };
  const hook = renderHook(() => useProjectCreate(params));
  act(() => {
    hook.result.current.openModal();
    hook.result.current.changeForm({ name: " Yeni API ", description: "Test", tags: "web, api" });
  });
  return { ...hook, params };
}

function submitEvent() {
  return { preventDefault: vi.fn() } as unknown as FormEvent;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateProject.mockResolvedValue({
    id: "new-project-id",
    slug: "yeni-api",
    name: "Yeni API",
    description: "Test",
    tags: ["web", "api"],
    members: [],
  });
});

describe("useProjectCreate", () => {
  it.each(["profile", "projects"] as const)(
    "yeni projeyi seçmeden önce hem profil hem liste yenilemesini bekler (%s önce biter)",
    async (firstFinished) => {
      const profile = deferred();
      const projects = deferred();
      const refreshUser = vi.fn(() => profile.promise);
      const refreshProjects = vi.fn(() => projects.promise);
      const { result, params } = setup({ refreshUser, refreshProjects });
      let submission!: Promise<void>;

      act(() => { submission = result.current.submit(submitEvent()); });

      await waitFor(() => {
        expect(refreshUser).toHaveBeenCalledTimes(1);
        expect(refreshProjects).toHaveBeenCalledTimes(1);
      });
      expect(result.current.submitting).toBe(true);
      expect(params.onCreated).not.toHaveBeenCalled();

      await act(async () => {
        (firstFinished === "profile" ? profile : projects).resolve();
        await Promise.resolve();
      });
      expect(params.onCreated).not.toHaveBeenCalled();

      await act(async () => {
        (firstFinished === "profile" ? projects : profile).resolve();
        await submission;
      });
      expect(params.onCreated).toHaveBeenCalledExactlyOnceWith("yeni-api");
      expect(result.current.open).toBe(false);
      expect(result.current.submitting).toBe(false);
      expect(result.current.form.name).toBe("");
      expect(mockCreateProject).toHaveBeenCalledExactlyOnceWith({
        name: "Yeni API", slug: "yeni-api", description: "Test", tags: ["web", "api"],
      });
    },
  );

  it.each(["profile", "projects"] as const)(
    "%s yenilemesi başarısız olsa da oluşturulan projeyi tekrar göndermeye yönlendirmez",
    async (failedRefresh) => {
      const failed = vi.fn().mockRejectedValue(new Error("Geçici bağlantı hatası"));
      const { result, params } = setup(
        failedRefresh === "profile" ? { refreshUser: failed } : { refreshProjects: failed },
      );

      await act(async () => { await result.current.submit(submitEvent()); });

      expect(params.refreshUser).toHaveBeenCalledTimes(1);
      expect(params.refreshProjects).toHaveBeenCalledTimes(1);
      expect(params.showToast).toHaveBeenCalledWith(expect.stringMatching(/Proje oluşturuldu.*yenilenemedi/), "warning");
      expect(params.onCreated).not.toHaveBeenCalled();
      expect(result.current.open).toBe(false);
      expect(result.current.form.name).toBe("");
      expect(result.current.error).toBe("");
      expect(result.current.submitting).toBe(false);

      await act(async () => { await result.current.submit(submitEvent()); });
      expect(mockCreateProject).toHaveBeenCalledTimes(1);
    },
  );

  it("oluşturma reddedilirse formu ve hatayı gösterir, profili veya listeyi yenilemez", async () => {
    mockCreateProject.mockRejectedValue(new Error("Bu slug zaten kullanılıyor."));
    const { result, params } = setup();

    await act(async () => { await result.current.submit(submitEvent()); });

    expect(result.current.open).toBe(true);
    expect(result.current.form.name).toBe(" Yeni API ");
    expect(result.current.error).toBe("Bu slug zaten kullanılıyor.");
    expect(result.current.submitting).toBe(false);
    expect(params.refreshUser).not.toHaveBeenCalled();
    expect(params.refreshProjects).not.toHaveBeenCalled();
    expect(params.onCreated).not.toHaveBeenCalled();
    expect(params.showToast).not.toHaveBeenCalled();
  });

  it("liste yenilemesi false döndürürse oluşturulan projeye geçmeden uyarır", async () => {
    const { result, params } = setup({ refreshProjects: vi.fn().mockResolvedValue(false) });

    await act(async () => { await result.current.submit(submitEvent()); });

    expect(params.showToast).toHaveBeenCalledWith(expect.stringMatching(/Proje oluşturuldu.*yenilenemedi/), "warning");
    expect(params.onCreated).not.toHaveBeenCalled();
    expect(params.showToast).not.toHaveBeenCalledWith("Proje oluşturuldu", "success");
    expect(result.current.open).toBe(false);
    expect(result.current.form.name).toBe("");
    expect(result.current.error).toBe("");
    expect(result.current.submitting).toBe(false);
    expect(mockCreateProject).toHaveBeenCalledTimes(1);
  });

  it("proje oluşturma izni olmadan istekte bulunmaz", async () => {
    const { result, params } = setup({ canCreateProject: false });

    await act(async () => { await result.current.submit(submitEvent()); });

    expect(result.current.open).toBe(false);
    expect(mockCreateProject).not.toHaveBeenCalled();
    expect(params.refreshUser).not.toHaveBeenCalled();
    expect(params.refreshProjects).not.toHaveBeenCalled();
  });
});
