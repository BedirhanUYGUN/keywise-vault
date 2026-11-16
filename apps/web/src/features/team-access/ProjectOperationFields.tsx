import type { ProjectOperationPermissions } from "@core/types";

const labels = {
  canEditProject: "Proje bilgilerini düzenle",
  canTrashProject: "Projeyi Çöp Kutusu’na taşı",
} as const;

export function readProjectOperations(form: FormData): ProjectOperationPermissions {
  return { canEditProject: form.has("canEditProject"), canTrashProject: form.has("canTrashProject") };
}

export function projectOperationLabels(permissions?: Partial<ProjectOperationPermissions>) {
  return (Object.keys(labels) as (keyof ProjectOperationPermissions)[])
    .filter(key => permissions?.[key]).map(key => labels[key]);
}

export function ProjectOperationFields({ permissions, disabled }: {
  permissions?: Partial<ProjectOperationPermissions>;
  disabled: boolean;
}) {
  return <fieldset className="company-team-checks" disabled={disabled}>
    <legend>Proje işlemleri</legend>
    <label><input type="checkbox" name="canEditProject" defaultChecked={permissions?.canEditProject} />{labels.canEditProject}</label>
    <label><input type="checkbox" name="canTrashProject" defaultChecked={permissions?.canTrashProject} />{labels.canTrashProject}</label>
  </fieldset>;
}
