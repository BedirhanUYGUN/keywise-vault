import type { SecretContext } from "@core/types";

/** Formdaki bos/tekrarli alanlari temizler; gizli degerleri kabul etmez. */
export function normalizeSecretContext(value?: SecretContext): SecretContext | undefined {
  if (!value) return undefined;
  const context = { ...value };
  if (context.permissions) {
    const seen = new Set<string>();
    context.permissions = context.permissions.map((permission) => permission.trim()).filter((permission) => {
      const key = permission.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  if (context.hostedProjects) {
    context.hostedProjects = context.hostedProjects.filter((project) =>
      project.name.trim() || project.path?.trim() || project.url?.trim(),
    );
    if (context.hostedProjects.some((project) => !project.name.trim())) {
      throw new Error("Sunucudaki her proje için proje adı girin.");
    }
  }
  return context;
}
