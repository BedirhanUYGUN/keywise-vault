import { FileText, Tag } from "lucide-react";
import type { SecretType } from "@core/types";
import { normalizeKeyName, normalizeProvider } from "@core/secrets/normalize";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Select } from "@core/ui/Select";
import { Textarea } from "@core/ui/Textarea";

export type SecretFormState = {
  name: string;
  provider: string;
  type: SecretType;
  keyName: string;
  value: string;
  tags: string;
  notes: string;
};

export const emptyForm: SecretFormState = {
  name: "",
  provider: "",
  // Bos baslar ki "Tip secin" placeholder'i aktif olsun ve kullanici tipi
  // bilincli secsin; aksi halde dokunulmayan form sessizce "key" tipinde
  // yanlis veri kaydedebilir. submitCreate tipin secildigini dogrular.
  type: "",
  keyName: "",
  value: "",
  tags: "",
  notes: "",
};

export function SecretFormFields({
  form,
  onChange,
  isEdit,
  secretTypes,
}: {
  form: SecretFormState;
  onChange: (updates: Partial<SecretFormState>) => void;
  isEdit?: boolean;
  secretTypes: string[];
}) {
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="field-name">Anahtar Adı</Label>
          <Input
            id="field-name"
            placeholder="Örn: Stripe API Key"
            value={form.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="field-provider">Servis Sağlayıcı</Label>
          <Input
            id="field-provider"
            placeholder="Örn: AWS, Stripe"
            value={form.provider}
            onChange={(event) => onChange({ provider: event.target.value })}
          />
          <NormalizePreview raw={form.provider} normalized={normalizeProvider(form.provider)} />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="field-type">Tip</Label>
        <Select
          id="field-type"
          value={form.type}
          onChange={(event) => onChange({ type: event.target.value as SecretType })}
        >
          <option value="" disabled>Tip seçin</option>
          {secretTypes.map((type) => (
            <option key={type} value={type}>{type.toUpperCase()}</option>
          ))}
        </Select>
      </div>

      <div className="border-t border-[var(--border)] pt-4 grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="field-keyname">Ortam Değişken Adı</Label>
          <Input
            id="field-keyname"
            placeholder="Örn: STRIPE_SECRET_KEY"
            value={form.keyName}
            onChange={(event) => onChange({ keyName: event.target.value })}
          />
          <NormalizePreview raw={form.keyName} normalized={normalizeKeyName(form.keyName)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="field-value">
            {isEdit ? "Yeni Gizli Değer" : "Gizli Anahtar Değeri"}
          </Label>
          <Input
            id="field-value"
            type="password"
            placeholder={isEdit ? "Boş bırakırsanız mevcut değer korunur" : "Gizli anahtar değeri"}
            value={form.value}
            onChange={(event) => onChange({ value: event.target.value })}
          />
        </div>
      </div>

      <div className="border-t border-[var(--border)] pt-4 grid grid-cols-1 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="field-tags">
            <span className="flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5" />
              Etiketler
            </span>
          </Label>
          <Input
            id="field-tags"
            placeholder="Virgülle ayırın: backend, production"
            value={form.tags}
            onChange={(event) => onChange({ tags: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="field-notes">
            <span className="flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              Notlar
            </span>
          </Label>
          <Textarea
            id="field-notes"
            placeholder="Ek notlar (isteğe bağlı)"
            rows={3}
            value={form.notes}
            onChange={(event) => onChange({ notes: event.target.value })}
          />
        </div>
      </div>
    </div>
  );
}

/** Alanin altinda "-> X olarak kaydedilecek" on izlemesi (Temizlik plani Adim 2). */
function NormalizePreview({ raw, normalized }: { raw: string; normalized: string }) {
  if (!normalized || normalized === raw.trim()) return null;
  return (
    <p className="text-xs text-[var(--muted-foreground)]">
      → <code className="font-mono">{normalized}</code> olarak kaydedilecek
    </p>
  );
}
