/**
 * Son secilen kopyalama formatinin hafizasi (localStorage).
 *
 * Detay modalindaki "Detaylar" bolumu kapali baslar; kullanici formati bir kez
 * secince "Kopyala" bir daha acmadan ayni formati kullanir (Temizlik plani Adim 5).
 */
const KEY = "keywise:copy-format";

const VALID_FORMATS = ["value", "env", "json", "python", "node"] as const;

export type CopyFormat = (typeof VALID_FORMATS)[number];

export function readCopyFormat(): CopyFormat {
  try {
    const raw = localStorage.getItem(KEY);
    return VALID_FORMATS.includes(raw as CopyFormat) ? (raw as CopyFormat) : "env";
  } catch {
    return "env";
  }
}

export function writeCopyFormat(format: CopyFormat) {
  try {
    localStorage.setItem(KEY, format);
  } catch {
    // localStorage yoksa format bir sonraki acilista varsayilana doner.
  }
}
