/**
 * ProjectsPage parcalari arasinda paylasilan tipler ve sabitler.
 *
 * ProjectsPage bolunurken (Temizlik plani Adim 4) tablo, modal ve hook'larin
 * ortak ihtiyaci buraya alindi; davranis degismedi.
 */

import { decodeSecretValue, structuredSecretPrimaryValue } from "@core/secrets/secretFields";

export type SortKey = "name" | "provider" | "type" | "environment" | "updatedAt";
export type SortDir = "asc" | "desc";
export type SecretModalMode = "detail" | "edit";
export type CopyMode = "value" | "env" | "json" | "python" | "node";

export const LEGACY_SECRET_REVEAL_MESSAGE =
  "Bu kayıt eski şifreleme formatında. Değeri görmek veya kopyalamak için Düzenle ekranında değeri tekrar yapıştırıp kaydedin; kayıt yeni zero-knowledge formata taşınır.";

export const copyFormatOptions: Array<{ value: CopyMode; label: string; helper: string }> = [
  { value: "value", label: "Düz değer", helper: "Ham secret değeri" },
  { value: "env", label: "ENV", helper: "KEY=value" },
  { value: "json", label: "JSON", helper: "JSON nesnesi" },
  { value: "python", label: "Python", helper: "Python değişkeni" },
  { value: "node", label: "Node.js", helper: "process.env ataması" },
];

const pythonKeywords = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(" "));

function codeString(value: string) {
  // JSON string escaping is also valid for a Python string literal. Escape
  // line separators explicitly so copied assignments remain single-line.
  return JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function getSecretReadErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (
    message.includes("Legacy secret migration required") ||
    message.includes("zero-knowledge öncesi")
  ) {
    return LEGACY_SECRET_REVEAL_MESSAGE;
  }
  return message || "Secret değeri okunamadı.";
}

/**
 * Secret degerini kopyalama formatina sarar.
 *
 * Cok alanli kayitlarda (ssh/database/login) JSON zarfi oldugu gibi
 * kopyalanmaz: JSON formatinda alanlar duz nesne olur, digerlerinde semanin
 * birincil alani (parola) kullanilir.
 */
export function formatSecretSnippet(keyName: string, value: string, mode: CopyMode) {
  const decoded = decodeSecretValue(value);
  if (decoded.kind === "file") {
    throw new Error(
      `${decoded.file.name} bir dosya sırrı; panoya kopyalanmaz. Detay ekranından "İndir" kullanın.`,
    );
  }
  if (decoded.kind === "fields") {
    if (mode === "json") return JSON.stringify(decoded.fields, null, 2);
    return formatSecretSnippet(keyName, structuredSecretPrimaryValue(decoded), mode);
  }
  if (mode === "env") return `${keyName}=${value}`;
  if (mode === "json") return JSON.stringify({ [keyName]: value }, null, 2);
  if (mode === "python") {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyName) || pythonKeywords.has(keyName)) {
      throw new Error("Python değişken adı geçersiz; JSON veya düz değer biçimini seçin.");
    }
    return `${keyName} = ${codeString(value)}`;
  }
  if (mode === "node") return `process.env[${JSON.stringify(keyName)}] = ${JSON.stringify(value)};`;
  return value;
}

/**
 * Modal onizlemesi: maskeli deger uzerinde tek satirlik ornek gosterir.
 * `formatSecretSnippet`'ten ayridir; JSON burada tek satir kalir (kopyalanan
 * JSON ise girintilidir).
 */
export function formatSecretPreview(keyName: string, maskedValue: string, mode: CopyMode) {
  if (mode === "env") return `${keyName}=${maskedValue}`;
  if (mode === "json") return `{"${keyName}": "${maskedValue}"}`;
  if (mode === "python") return `${keyName} = "${maskedValue}"`;
  if (mode === "node") return `process.env.${keyName} = "${maskedValue}";`;
  return maskedValue;
}
