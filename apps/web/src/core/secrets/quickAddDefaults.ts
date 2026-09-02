import type { Environment } from "@core/types";

/**
 * Quick add icin "son kullanilan proje/ortam" hafizasi (localStorage).
 * Kullanici her seferinde proje secmek zorunda kalmasin; hiyerarsi filtre
 * olarak yasar, zorunlu adim olmaz (plan Faz 2c).
 */
const KEY = "keywise:quick-add-defaults";

export type QuickAddDefaults = { projectId: string | null; environment: Environment };

export function readQuickAddDefaults(): QuickAddDefaults {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { projectId: null, environment: "dev" };
    const parsed = JSON.parse(raw) as Partial<QuickAddDefaults>;
    const environment: Environment =
      parsed.environment === "local" || parsed.environment === "prod" ? parsed.environment : "dev";
    return { projectId: typeof parsed.projectId === "string" ? parsed.projectId : null, environment };
  } catch {
    return { projectId: null, environment: "dev" };
  }
}

export function writeQuickAddDefaults(defaults: QuickAddDefaults) {
  try {
    localStorage.setItem(KEY, JSON.stringify(defaults));
  } catch {
    // localStorage yoksa varsayilanlar bir sonraki acilista yeniden secilir.
  }
}
