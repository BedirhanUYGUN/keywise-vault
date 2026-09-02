import { describe, expect, it } from "vitest";
import {
  isNormalizedKeyName,
  isNormalizedProvider,
  needsMetadataFix,
  normalizeKeyName,
  normalizeProvider,
  normalizeSecretMetadata,
} from "@core/secrets/normalize";

describe("normalizeKeyName", () => {
  const cases: Array<[string, string]> = [
    ["personel ac token", "PERSONEL_AC_TOKEN"],
    ["stripe-secret-key", "STRIPE_SECRET_KEY"],
    ["  openai api key  ", "OPENAI_API_KEY"],
    ["ŞİFRE_ÇÖZ", "SIFRE_COZ"],
    ["güncelleme anahtarı", "GUNCELLEME_ANAHTARI"],
    ["API__KEY", "API_KEY"],
    ["_leading_and_trailing_", "LEADING_AND_TRAILING"],
    ["db.url", "DB_URL"],
    ["ALREADY_FINE", "ALREADY_FINE"],
    ["v2 token", "V2_TOKEN"],
  ];

  it.each(cases)("%s -> %s", (input, expected) => {
    expect(normalizeKeyName(input)).toBe(expected);
  });

  it("bos girdide bos doner", () => {
    expect(normalizeKeyName("")).toBe("");
    expect(normalizeKeyName("   ")).toBe("");
    expect(normalizeKeyName("___")).toBe("");
  });

  it("isNormalizedKeyName standarda uymayanlari isaretler", () => {
    expect(isNormalizedKeyName("STRIPE_SECRET_KEY")).toBe(true);
    expect(isNormalizedKeyName("stripe secret key")).toBe(false);
    expect(isNormalizedKeyName("")).toBe(false);
  });
});

describe("normalizeProvider", () => {
  const cases: Array<[string, string]> = [
    ["OPENAI", "OpenAI"],
    ["openai", "OpenAI"],
    ["Open AI", "OpenAI"],
    ["FİGMA", "Figma"],
    ["Github Action", "GitHub"],
    ["github", "GitHub"],
    ["aws", "AWS"],
    ["postgres", "PostgreSQL"],
    ["hugging face", "Hugging Face"],
    ["  stripe  ", "Stripe"],
    ["Open   AI", "OpenAI"],
  ];

  it.each(cases)("%s -> %s", (input, expected) => {
    expect(normalizeProvider(input)).toBe(expected);
  });

  it("katalogda olmayan saglayiciyi uydurmadan birakir", () => {
    expect(normalizeProvider("AcmeHub")).toBe("AcmeHub");
    expect(normalizeProvider("  Ic Sistem  ")).toBe("Ic Sistem");
    expect(normalizeProvider("")).toBe("");
  });

  it("isNormalizedProvider bos degeri uyumlu sayar", () => {
    expect(isNormalizedProvider("")).toBe(true);
    expect(isNormalizedProvider("OpenAI")).toBe(true);
    expect(isNormalizedProvider("openai")).toBe(false);
  });
});

describe("normalizeSecretMetadata", () => {
  it("ad bossa keyName'den turetilir", () => {
    expect(normalizeSecretMetadata({ keyName: "stripe secret key", name: "", provider: "stripe" })).toEqual({
      keyName: "STRIPE_SECRET_KEY",
      name: "Stripe Secret Key",
      provider: "Stripe",
    });
  });

  it("kullanicinin yazdigi ad korunur", () => {
    expect(normalizeSecretMetadata({ keyName: "OPENAI_API_KEY", name: "Prod anahtari", provider: "OPENAI" })).toEqual({
      keyName: "OPENAI_API_KEY",
      name: "Prod anahtari",
      provider: "OpenAI",
    });
  });

  it("keyName bossa ad da bos kalir", () => {
    expect(normalizeSecretMetadata({ keyName: "", name: "", provider: "" })).toEqual({
      keyName: "",
      name: "",
      provider: "",
    });
  });
});

describe("needsMetadataFix", () => {
  it("standarda uyan kayit icin false", () => {
    expect(
      needsMetadataFix({ keyName: "STRIPE_SECRET_KEY", name: "Stripe Secret Key", provider: "Stripe" }),
    ).toBe(false);
  });

  it("duzensiz ad, bos ad veya karisik saglayici icin true", () => {
    expect(needsMetadataFix({ keyName: "stripe secret", name: "Stripe", provider: "Stripe" })).toBe(true);
    expect(needsMetadataFix({ keyName: "OPENAI_API_KEY", name: "", provider: "OpenAI" })).toBe(true);
    expect(needsMetadataFix({ keyName: "OPENAI_API_KEY", name: "OpenAI Api Key", provider: "openai" })).toBe(true);
  });

  it("katalog disi saglayici tek basina duzeltme gerektirmez", () => {
    expect(
      needsMetadataFix({ keyName: "ACMEHUB_TOKEN", name: "AcmeHub Token", provider: "AcmeHub" }),
    ).toBe(false);
  });
});
