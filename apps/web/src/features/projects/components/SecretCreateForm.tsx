import { Button } from "@core/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";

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
    <Card className="animate-in fade-in-0 slide-in-from-top-2 duration-200">
      <CardHeader className="pb-4">
        <CardTitle className="text-base">Yeni Anahtar Oluştur</CardTitle>
        <CardDescription>
          Projeye yeni bir API anahtarı, token veya endpoint ekleyin.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <SecretFormFields form={form} onChange={onChange} secretTypes={secretTypes} />
        <div className="mt-6 flex items-center gap-2">
          <Button onClick={onSubmit} disabled={submitting}>
            {submitting ? "Oluşturuluyor..." : "Oluştur"}
          </Button>
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            İptal
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
