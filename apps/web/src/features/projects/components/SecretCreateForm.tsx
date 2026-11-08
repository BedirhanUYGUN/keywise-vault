import { Button } from "@core/ui/Button";

import { SecretFormFields, type SecretFormState } from "./SecretFormFields";

/** Projeler ekranindaki "Anahtar Ekle" karti (ProjectsPage'den ayrildi). */
export function SecretCreateForm({
  form,
  onChange,
  secretTypes,
  submitting,
  onSubmit,
  onCancel,
}: {
  form: SecretFormState;
  onChange: (updates: Partial<SecretFormState>) => void;
  secretTypes: string[];
  submitting: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <form onSubmit={event => { event.preventDefault(); onSubmit(); }}>
        <p className="mb-5 text-sm text-[var(--muted-foreground)]">
          Projeye yeni bir API anahtarı, token veya endpoint ekleyin.
        </p>
        <SecretFormFields form={form} onChange={onChange} secretTypes={secretTypes} />
        <div className="mt-6 flex items-center gap-2">
          <Button type="submit" disabled={submitting}>
            {submitting ? "Oluşturuluyor..." : "Oluştur"}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
            İptal
          </Button>
        </div>
    </form>
  );
}
