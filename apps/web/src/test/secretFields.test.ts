import { describe, expect, it } from "vitest";

import {
  decodeSecretValue,
  encodeFileSecret,
  emptyStructuredFields,
  encodeStructuredSecret,
  getStructuredSecretSchema,
  isStructuredSecretType,
  listStructuredSecretFields,
  publicStructuredFields,
  secretFieldKeys,
  structuredSecretPrimaryValue,
  validateStructuredSecret,
} from "@core/secrets/secretFields";
import { formatSecretSnippet } from "@features/projects/secretShared";

describe("secretFields", () => {
  it("SSH kaydini zarfa yazip geri okur", () => {
    const encoded = encodeStructuredSecret("ssh", {
      host: "1.2.3.4",
      port: "22",
      user: "root",
      password: "gizli",
      privateKey: "",
      knownHosts: "",
    });
    const decoded = decodeSecretValue(encoded);
    expect(decoded).toEqual({
      kind: "fields",
      type: "ssh",
      fields: { host: "1.2.3.4", port: "22", user: "root", password: "gizli" },
    });
  });

  it("eski tek degerli kayitlari duz dize olarak birakir", () => {
    expect(decodeSecretValue("sk-live-123")).toEqual({ kind: "single", value: "sk-live-123" });
  });

  it("isaretsiz JSON degerini duz dize sayar", () => {
    const raw = '{"apiKey":"abc"}';
    expect(decodeSecretValue(raw)).toEqual({ kind: "single", value: raw });
  });

  it("bozuk JSON degerini duz dize sayar", () => {
    expect(decodeSecretValue("{yarim")).toEqual({ kind: "single", value: "{yarim" });
  });

  it("bos alanlari zarfa yazmaz", () => {
    const decoded = decodeSecretValue(
      encodeStructuredSecret("login", { url: "https://a.b", username: "u", password: "p", totp: "  " }),
    );
    expect(decoded.kind === "fields" && decoded.fields.totp).toBeUndefined();
  });

  it("birincil deger olarak parolayi verir", () => {
    const decoded = decodeSecretValue(
      encodeStructuredSecret("database", {
        host: "db",
        port: "5432",
        user: "u",
        password: "p",
        database: "d",
        sslmode: "",
      }),
    );
    expect(structuredSecretPrimaryValue(decoded)).toBe("p");
  });

  it("zorunlu alan eksikse mesaj doner", () => {
    expect(validateStructuredSecret("database", { host: "db" })).toContain("Zorunlu alanlar eksik");
    expect(
      validateStructuredSecret("database", {
        host: "db",
        user: "u",
        password: "p",
        database: "d",
      }),
    ).toBeNull();
  });

  it("SSH'ta parola veya ozel anahtardan biri zorunludur", () => {
    expect(validateStructuredSecret("ssh", { host: "h", user: "u" })).toContain("en az biri");
    expect(validateStructuredSecret("ssh", { host: "h", user: "u", password: "p" })).toBeNull();
    expect(validateStructuredSecret("ssh", { host: "h", user: "u", privateKey: "k" })).toBeNull();
  });

  it("bilinmeyen tipte dogrulama yapmaz", () => {
    expect(validateStructuredSecret("key", {})).toBeNull();
    expect(isStructuredSecretType("key")).toBe(false);
    expect(isStructuredSecretType("SSH")).toBe(true);
    expect(getStructuredSecretSchema("login")?.primaryField).toBe("password");
  });

  it("varsayilan portlarla bos form uretir", () => {
    expect(emptyStructuredFields("ssh").port).toBe("22");
    expect(emptyStructuredFields("key")).toEqual({});
  });

  it("alanlari sema sirasinda listeler, dolu olmayanlari atlar", () => {
    const rows = listStructuredSecretFields("ssh", { user: "root", host: "h" });
    expect(rows.map((row) => row.spec.key)).toEqual(["host", "user"]);
  });

  it("semada olmayan alanlari sona ekler", () => {
    const rows = listStructuredSecretFields("ssh", { host: "h", ekstra: "x" });
    expect(rows.map((row) => row.spec.key)).toEqual(["host", "ekstra"]);
  });
});

describe("gizli / gizli olmayan alan ayrimi", () => {
  const sshFields = {
    host: "1.2.3.4",
    port: "22",
    user: "root",
    password: "gizli",
    privateKey: "-----BEGIN-----",
    knownHosts: "1.2.3.4 ssh-ed25519 AAA",
  };

  it("baglanti bilgilerini verir, parolayi ve ozel anahtari vermez", () => {
    expect(publicStructuredFields("ssh", sshFields)).toEqual({
      host: "1.2.3.4",
      port: "22",
      user: "root",
      knownHosts: "1.2.3.4 ssh-ed25519 AAA",
    });
  });

  it("her semada gizli alanlar disarida kalir", () => {
    for (const type of ["ssh", "database", "login"]) {
      const all = Object.fromEntries(
        (getStructuredSecretSchema(type)?.fields ?? []).map((f) => [f.key, `deger-${f.key}`]),
      );
      const shown = publicStructuredFields(type, all);
      for (const key of secretFieldKeys(type)) {
        expect(shown[key]).toBeUndefined();
      }
      expect(secretFieldKeys(type).length).toBeGreaterThan(0);
    }
  });

  it("bilinmeyen tipte hicbir sey acilmaz", () => {
    expect(publicStructuredFields("key", { a: "b" })).toEqual({});
  });
});

describe("dosya sirri zarfi", () => {
  const encoded = encodeFileSecret({
    name: "service-account.json",
    mime: "application/json",
    size: 42,
    data: "eyJhIjoxfQ==",
  });

  it("dosya bilgilerini zarfa yazip geri okur", () => {
    expect(decodeSecretValue(encoded)).toEqual({
      kind: "file",
      file: {
        name: "service-account.json",
        mime: "application/json",
        size: 42,
        data: "eyJhIjoxfQ==",
      },
    });
  });

  it("MIME bilinmiyorsa octet-stream kullanir", () => {
    const decoded = decodeSecretValue(encodeFileSecret({ name: "key.jks", size: 10, data: "AA==" }));
    expect(decoded.kind === "file" && decoded.file.mime).toBe("application/octet-stream");
  });

  it("dosya sirri panoya kopyalanmaz", () => {
    expect(() => formatSecretSnippet("GCP", encoded, "env")).toThrow(/dosya sırrı/i);
  });
});

describe("formatSecretSnippet — cok alanli kayit", () => {
  const encoded = encodeStructuredSecret("ssh", {
    host: "1.2.3.4",
    port: "22",
    user: "root",
    password: "gizli",
  });

  it("ENV ciktisinda birincil alani kullanir", () => {
    expect(formatSecretSnippet("SSH_PROD", encoded, "env")).toBe("SSH_PROD=gizli");
  });

  it("JSON ciktisinda tum alanlari verir", () => {
    expect(JSON.parse(formatSecretSnippet("SSH_PROD", encoded, "json"))).toEqual({
      host: "1.2.3.4",
      port: "22",
      user: "root",
      password: "gizli",
    });
  });

  it("tek degerli kayitlarda davranis degismez", () => {
    expect(formatSecretSnippet("API_KEY", "abc", "env")).toBe("API_KEY=abc");
  });
});
