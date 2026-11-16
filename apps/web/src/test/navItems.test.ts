import { describe, expect, it } from "vitest";
import { visibleNavItemsFor } from "@core/layout/navItems";
import type { User } from "@core/types";

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    email: "test@test.com",
    name: "Test",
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

  it("şirket yöneticisi proje ataması olmadan şirket ekranlarını görür", () => {
    const items = visibleNavItemsFor(
      makeUser({
        accountType: "company",
        companyRole: "admin",
      }),
    ).map((i) => i.to);
    expect(items).toEqual([
      "/",
      "/projects",
      "/team-access",
      "/trash",
      "/activity",
      "/settings",
      "/users",
      "/audit",
    ]);
  });

  it("eski proje yöneticisi şirket üyesiyse yalnız kendi silme taleplerini görür", () => {
    const items = visibleNavItemsFor(
      makeUser({
        accountType: "company",
        companyRole: "member",
        assignments: [{ projectId: "p1", prodAccess: false, role: "admin" }],
      }),
    );
    expect(items.find((item) => item.to === "/trash")?.label).toBe("Silme taleplerim");
    expect(items.map((item) => item.to)).not.toContain("/team-access");
    expect(items.map((item) => item.to)).not.toContain("/users");
    expect(items.map((item) => item.to)).not.toContain("/audit");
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
