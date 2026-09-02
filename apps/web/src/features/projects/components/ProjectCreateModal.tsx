import type { FormEvent } from "react";

import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";

export type ProjectCreateFormState = {
  name: string;
  slug: string;
  description: string;
  tags: string;
};

export const emptyProjectForm: ProjectCreateFormState = {
  name: "",
  slug: "",
  description: "",
  tags: "",
};

/** "Yeni Proje" modali (ProjectsPage'den ayrildi; davranis ayni). */
export function ProjectCreateModal({
  open,
  form,
  error,
  submitting,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean;
  form: ProjectCreateFormState;
  error: string;
  submitting: boolean;
  onChange: (updates: Partial<ProjectCreateFormState>) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Yeni Proje">
      <form className="space-y-4" onSubmit={onSubmit}>
        {error && (
          <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive-text)]">
            {error}
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="project-create-name">Proje adı</Label>
          <Input
            id="project-create-name"
            value={form.name}
            onChange={(event) => onChange({ name: event.target.value })}
            disabled={submitting}
            autoComplete="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="project-create-slug">Slug</Label>
          <Input
            id="project-create-slug"
            placeholder="Boş bırakılırsa proje adından üretilir"
            value={form.slug}
            onChange={(event) => onChange({ slug: event.target.value })}
            disabled={submitting}
            autoComplete="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="project-create-description">Açıklama</Label>
          <Input
            id="project-create-description"
            value={form.description}
            onChange={(event) => onChange({ description: event.target.value })}
            disabled={submitting}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="project-create-tags">Etiketler</Label>
          <Input
            id="project-create-tags"
            placeholder="backend, web"
            value={form.tags}
            onChange={(event) => onChange({ tags: event.target.value })}
            disabled={submitting}
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Oluşturuluyor..." : "Oluştur"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
