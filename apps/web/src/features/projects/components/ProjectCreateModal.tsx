import type { FormEvent } from "react";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";
import { Textarea } from "@core/ui/Textarea";

export type ProjectCreateFormState = { name: string; slug: string; description: string; tags: string };
export const emptyProjectForm: ProjectCreateFormState = { name: "", slug: "", description: "", tags: "" };

export function ProjectCreateModal({ open, form, error, submitting, onChange, onClose, onSubmit, editing = false }: {
  open: boolean; form: ProjectCreateFormState; error: string; submitting: boolean;
  onChange: (updates: Partial<ProjectCreateFormState>) => void; onClose: () => void; onSubmit: (event: FormEvent) => void; editing?: boolean;
}) {
  return <Modal open={open} onClose={onClose} title={editing ? "Proje bilgileri" : "Yeni proje"} busy={submitting}>
    <form className="space-y-5" onSubmit={onSubmit}>
      <p className="text-sm text-[var(--muted-foreground)]">{editing ? "Adını ve ne için kullanıldığını düzenle." : "Yeni işine bir ad ver. Kayıtlarını sonra eklersin."}</p>
      {error && <div role="alert" className="projects-error">{error}</div>}
      <div className="space-y-2"><Label htmlFor="project-create-name">Proje adı</Label><Input id="project-create-name" required maxLength={255} placeholder="Örn. Müşteri portalı" value={form.name} onChange={event => onChange({ name: event.target.value })} disabled={submitting} autoComplete="off" /></div>
      <div className="space-y-2"><Label htmlFor="project-create-description">Ne için kullanılıyor? <span className="font-normal text-[var(--muted-foreground)]">(isteğe bağlı)</span></Label><Textarea id="project-create-description" maxLength={500} rows={3} placeholder="Bu projeyi sonra kolayca ayırt etmek için…" value={form.description} onChange={event => onChange({ description: event.target.value })} disabled={submitting} /></div>
      <details className="text-sm text-[var(--muted-foreground)]">
        <summary className="cursor-pointer">Diğer seçenekler</summary>
        <div className="mt-4 space-y-4">
          {!editing && <div className="space-y-2"><Label htmlFor="project-create-slug">Bağlantı adı</Label><Input id="project-create-slug" placeholder="Boş bırakılırsa proje adından üretilir" value={form.slug} onChange={event => onChange({ slug: event.target.value })} disabled={submitting} autoComplete="off" /></div>}
          <div className="space-y-2"><Label htmlFor="project-create-tags">Etiketler</Label><Input id="project-create-tags" placeholder="backend, web" value={form.tags} onChange={event => onChange({ tags: event.target.value })} disabled={submitting} /></div>
        </div>
      </details>
      <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-4">
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Vazgeç</Button>
        <Button type="submit" disabled={submitting}>{submitting ? "İşleniyor…" : editing ? "Değişiklikleri kaydet" : "Oluştur"}</Button>
      </div>
    </form>
  </Modal>;
}
