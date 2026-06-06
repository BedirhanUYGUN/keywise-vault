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
  it("bireysel hesapta company sayfalarini gizler, Gecmisim'i gosterir", () => {
    const items = visibleNavItemsFor(makeUser({ accountType: "personal" })).map((i) => i.to);
    expect(items).toEqual(["/", "/search", "/activity", "/settings"]);
  });

  it("accountType eksikse (eski oturum payload'i) bireysel sayilir", () => {
    const items = visibleNavItemsFor(makeUser()).map((i) => i.to);
    expect(items).not.toContain("/team-access");
    expect(items).not.toContain("/users");
    expect(items).not.toContain("/audit");
  });

  it("company admin tum sayfalari gorur", () => {
    const items = visibleNavItemsFor(
      makeUser({ role: "admin", accountType: "company" }),
    ).map((i) => i.to);
    expect(items).toEqual([
      "/",
      "/team-access",
      "/search",
      "/activity",
      "/settings",
      "/users",
      "/audit",
    ]);
  });

  it("company member ekip sayfasini gorur ama admin sayfalarini gormez", () => {
    const items = visibleNavItemsFor(makeUser({ accountType: "company" })).map((i) => i.to);
    expect(items).toContain("/team-access");
    expect(items).not.toContain("/users");
    expect(items).not.toContain("/audit");
  });
});
