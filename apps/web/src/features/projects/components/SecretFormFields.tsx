import { useState } from "react";
import { BookMarked, FileText, Tag } from "lucide-react";
import type { SecretContext, SecretType } from "@core/types";
import { normalizeKeyName, normalizeProvider } from "@core/secrets/normalize";
import {
  decodeSecretValue,
  emptyStructuredFields,
  FILE_SECRET_TYPE,
  getStructuredSecretSchema,
  MAX_FILE_SECRET_BYTES,
  type SecretFieldSpec,
} from "@core/secrets/secretFields";
import { formatFileSize, readFileAsSecretValue } from "@core/secrets/fileSecret";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Select } from "@core/ui/Select";
import { Textarea } from "@core/ui/Textarea";
import { SecretContextFields } from "./SecretContextFields";

export type SecretFormState = {
  name: string;
  provider: string;
  type: SecretType;
  keyName: string;
  value: string;
  /** Cok alanli tiplerde (ssh/database/login) alan degerleri; digerlerinde bos. */
  fields: Record<string, string>;
  tags: string;
  notes: string;
  /** Kaynak/runbook isaretcisi: secrets/tbr-project.md#deploy gibi. */
  sourceRef: string;
  context?: SecretContext;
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
  fields: {},
  tags: "",
  notes: "",
  sourceRef: "",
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
  // Cok alanli tipte tek "deger" kutusu yerine sema alanlari gosterilir.
  const schema = getStructuredSecretSchema(form.type);
  const isFile = form.type.trim().toLowerCase() === FILE_SECRET_TYPE;

  const changeType = (next: string) => {
    // Tip degisince alan kumesi yeni semanin varsayilanlariyla sifirlanir;
    // aksi halde onceki tipin alanlari zarfa sizardi.
    onChange({ type: next as SecretType, fields: emptyStructuredFields(next), value: "" });
  };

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
          onChange={(event) => changeType(event.target.value)}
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
        {!schema && !isFile && (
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
        )}
      </div>

      {isFile && (
        <FileSecretField
          value={form.value}
          isEdit={isEdit}
          onChange={(value) => onChange({ value })}
        />
      )}

      {schema && (
        <div className="border-t border-[var(--border)] pt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-[var(--foreground)]">
              {schema.label} bilgileri
            </span>
            <p className="text-xs text-[var(--muted-foreground)]">
              {isEdit
                ? "Alanları boş bırakırsanız mevcut değer korunur; birini doldurursanız kayıt tamamen bu alanlarla değiştirilir."
                : "Tüm alanlar tek bir şifreli kayıt içinde saklanır."}
            </p>
            {form.type.trim().toLowerCase() === "ssh" && (
              <p className="text-xs text-[var(--muted-foreground)]">
                Sunucu adresi ve kayıt adı, agentların sunucuyu bulabilmesi için açık arama bilgilerine de eklenir.
                Parola ve özel anahtar gizli kalır.
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {schema.fields.map((field) => (
              <StructuredField
                key={field.key}
                spec={field}
                value={form.fields[field.key] ?? ""}
                onChange={(next) => onChange({ fields: { ...form.fields, [field.key]: next } })}
              />
            ))}
          </div>
        </div>
      )}

      <SecretContextFields
        context={form.context}
        isServer={form.type.trim().toLowerCase() === "ssh"}
        onChange={(context) => onChange({ context })}
      />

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
          <Label htmlFor="field-source">
            <span className="flex items-center gap-1.5">
              <BookMarked className="h-3.5 w-3.5" />
              Nerede kullanılıyor
            </span>
          </Label>
          <Input
            id="field-source"
            placeholder="Örn: secrets/tbr-project.md#deploy"
            maxLength={300}
            value={form.sourceRef}
            onChange={(event) => onChange({ sourceRef: event.target.value })}
          />
          <p className="text-xs text-[var(--muted-foreground)]">
            Runbook veya not dosyasına işaretçi; içerik Keywise'a taşınmaz.
          </p>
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

/** Dosya sirri secici: dosya okunur, base64 zarfa girer, sifreleme sonra yapilir. */
function FileSecretField({
  value,
  isEdit,
  onChange,
}: {
  value: string;
  isEdit?: boolean;
  onChange: (value: string) => void;
}) {
  const [error, setError] = useState("");
  const decoded = value ? decodeSecretValue(value) : null;
  const picked = decoded?.kind === "file" ? decoded.file : null;

  return (
    <div className="border-t border-[var(--border)] pt-4 flex flex-col gap-2">
      <Label htmlFor="field-file">Dosya</Label>
      <input
        id="field-file"
        type="file"
        className="text-sm text-[var(--foreground)] file:mr-3 file:rounded-md file:border file:border-[var(--border)] file:bg-[var(--muted)] file:px-3 file:py-1.5 file:text-sm"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          setError("");
          try {
            onChange(await readFileAsSecretValue(file));
          } catch (err) {
            setError(err instanceof Error ? err.message : "Dosya okunamadı.");
            onChange("");
          }
        }}
      />
      {picked ? (
        <p className="text-xs text-[var(--muted-foreground)]">
          Seçildi: <code className="font-mono">{picked.name}</code> · {formatFileSize(picked.size)}
        </p>
      ) : (
        <p className="text-xs text-[var(--muted-foreground)]">
          {isEdit
            ? "Dosya seçmezseniz mevcut içerik korunur."
            : `En fazla ${formatFileSize(MAX_FILE_SECRET_BYTES)}. İçerik bu cihazda şifrelenir.`}
        </p>
      )}
      {error && <p className="text-xs text-[var(--destructive-text)]">{error}</p>}
    </div>
  );
}

/** Sema alanlarindan tek bir giris kutusu; cok satirli alanlar tam genislik kaplar. */
function StructuredField({
  spec,
  value,
  onChange,
}: {
  spec: SecretFieldSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `field-secret-${spec.key}`;
  const label = (
    <Label htmlFor={id}>
      {spec.label}
      {spec.required && <span className="text-[var(--destructive-text)]"> *</span>}
    </Label>
  );

  if (spec.kind === "multiline") {
    return (
      <div className="col-span-2 flex flex-col gap-1.5">
        {label}
        <Textarea
          id={id}
          rows={3}
          placeholder={spec.placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      {label}
      <Input
        id={id}
        type={spec.kind === "password" ? "password" : spec.kind === "number" ? "number" : "text"}
        placeholder={spec.placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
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
