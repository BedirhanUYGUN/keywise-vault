import { describe, expect, it } from "vitest";
import { visibleNavItemsFor } from "@core/layout/navItems";
import type { User } from "@core/types";

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    email: "test@test.com",
    name: "Test",
    role: "member",
    assignments: [],
    preferences: {},
    ...overrides,
  };
}

describe("visibleNavItemsFor", () => {
  it("bireysel hesapta sidebar Anahtarlar · Projeler · Ayarlar olur", () => {
    const items = visibleNavItemsFor(makeUser({ accountType: "personal" })).map((i) => i.to);
    expect(items).toEqual(["/", "/projects", "/settings"]);
  });

  it("accountType eksikse (eski oturum payload'i) bireysel sayilir", () => {
    const items = visibleNavItemsFor(makeUser()).map((i) => i.to);
    expect(items).not.toContain("/team-access");
    expect(items).not.toContain("/users");
    expect(items).not.toContain("/audit");
  });

  it("org sahibi + proje admin'i tum sayfalari gorur", () => {
    // Gating artik global role degil, org sahipligine ve proje uyeligine bakar.
    const items = visibleNavItemsFor(
      makeUser({
        accountType: "company",
        isOwner: true,
        assignments: [{ projectId: "p1", prodAccess: true, role: "admin" }],
      }),
    ).map((i) => i.to);
    expect(items).toEqual([
      "/",
      "/projects",
      "/team-access",
      "/activity",
      "/settings",
      "/users",
      "/audit",
    ]);
  });

  it("proje admin'i ekip sayfasini gorur ama org sayfalarini gormez", () => {
    const items = visibleNavItemsFor(
      makeUser({
        accountType: "company",
        isOwner: false,
        assignments: [{ projectId: "p1", prodAccess: false, role: "admin" }],
      }),
    ).map((i) => i.to);
    expect(items).toContain("/team-access");
    expect(items).not.toContain("/users");
    expect(items).not.toContain("/audit");
  });

  it("hicbir projede admin olmayan uye ekip sayfasini gormez", () => {
    const items = visibleNavItemsFor(
      makeUser({
        accountType: "company",
        isOwner: false,
        assignments: [{ projectId: "p1", prodAccess: false, role: "member" }],
      }),
    ).map((i) => i.to);
    expect(items).not.toContain("/team-access");
    expect(items).not.toContain("/users");
    expect(items).not.toContain("/audit");
  });
});
