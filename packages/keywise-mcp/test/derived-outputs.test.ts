/**
 * Cok alanli kayitlardan turetilen ciktilar (Kapsam genisletme plani Adim 2).
 * Saf bicimlendirme fonksiyonlari; ag/vault gerektirmez.
 */
import { describe, expect, it } from "vitest";

import { buildDsn, DSN_SCHEMES, fieldToEnvSuffix } from "../src/secrets.js";

describe("buildDsn", () => {
  const fields = {
    host: "db.example.com",
    port: "5432",
    user: "app",
    password: "p@ss:word/1",
    database: "keywise",
    sslmode: "require",
  };

  it("PostgreSQL baglanti dizesi uretir", () => {
    expect(buildDsn(fields, "postgresql")).toBe(
      "postgresql://app:p%40ss%3Aword%2F1@db.example.com:5432/keywise?sslmode=require",
    );
  });

  it("port ve sslmode yoksa onlari atlar", () => {
    expect(buildDsn({ host: "db", user: "u", password: "p", database: "d" }, "mysql")).toBe(
      "mysql://u:p@db/d",
    );
  });

  it("kullanici/parola yoksa kimlik bolumunu yazmaz", () => {
    expect(buildDsn({ host: "db", database: "d" }, "postgresql")).toBe("postgresql://db/d");
  });

  it("sunucu veya veritabani eksikse hata verir", () => {
    expect(() => buildDsn({ host: "db" }, "postgresql")).toThrow();
    expect(() => buildDsn({ database: "d" }, "postgresql")).toThrow();
  });

  it("takma sema adlari gercek semaya cozulur", () => {
    expect(DSN_SCHEMES.postgres).toBe("postgresql");
    expect(DSN_SCHEMES.mariadb).toBe("mysql");
    expect(DSN_SCHEMES.mssql).toBe("sqlserver");
  });
});

describe("fieldToEnvSuffix", () => {
  it("camelCase alan adini env bicimine cevirir", () => {
    expect(fieldToEnvSuffix("privateKey")).toBe("PRIVATE_KEY");
    expect(fieldToEnvSuffix("knownHosts")).toBe("KNOWN_HOSTS");
    expect(fieldToEnvSuffix("host")).toBe("HOST");
  });
});
