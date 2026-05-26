import { describe, expect, it } from "vitest";

import {
  ENVIRONMENTS,
  ROLES,
  isAuditAction,
  isEnvironment,
  isRole,
  parseEnvironment,
  parseRole,
} from "@core/typeGuards";

describe("isRole", () => {
  it("bilinen role degerlerini kabul eder", () => {
    for (const role of ROLES) {
      expect(isRole(role)).toBe(true);
    }
  });

  it("yabanci string degerleri reddeder", () => {
    expect(isRole("owner")).toBe(false);
    expect(isRole("")).toBe(false);
  });

  it("string olmayan degerleri reddeder", () => {
    expect(isRole(null)).toBe(false);
    expect(isRole(undefined)).toBe(false);
    expect(isRole(42)).toBe(false);
    expect(isRole({})).toBe(false);
  });
});

describe("isEnvironment", () => {
  it("bilinen environment degerlerini kabul eder", () => {
    for (const env of ENVIRONMENTS) {
      expect(isEnvironment(env)).toBe(true);
    }
  });

  it("yabanci string degerleri reddeder", () => {
    expect(isEnvironment("staging")).toBe(false);
    expect(isEnvironment("prod ")).toBe(false);
  });
});

describe("isAuditAction", () => {
  it("bilinen audit action'larini kabul eder", () => {
    expect(isAuditAction("secret_created")).toBe(true);
    expect(isAuditAction("member_added")).toBe(true);
    expect(isAuditAction("env_access_changed")).toBe(true);
  });

  it("bilinmeyen action'lari reddeder", () => {
    expect(isAuditAction("foo")).toBe(false);
    expect(isAuditAction("secret_archived")).toBe(false);
  });
});

describe("parseEnvironment / parseRole", () => {
  it("gecerli degerleri donderir", () => {
    expect(parseEnvironment("dev")).toBe("dev");
    expect(parseRole("admin")).toBe("admin");
  });

  it("gecersiz degerlerde null doner", () => {
    expect(parseEnvironment("staging")).toBeNull();
    expect(parseRole("owner")).toBeNull();
    expect(parseRole(undefined)).toBeNull();
  });
});
