import { useEffect, useState } from "react";
import {
  BookMarked,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  Eye,
  EyeOff,
  FileText,
  History,
  Key,
  RotateCcw,
  Tag,
  Trash2,
} from "lucide-react";

import { formatDateTimeTr } from "@core/format";
import {
  decodeSecretValue,
  FILE_SECRET_TYPE,
  getStructuredSecretSchema,
  listStructuredSecretFields,
} from "@core/secrets/secretFields";
import { downloadFileSecret, formatFileSize } from "@core/secrets/fileSecret";
import type { Secret, SecretVersion } from "@core/types";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@core/ui/Card";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";
import { Select } from "@core/ui/Select";

import { envBadgeVariant, typeBadgeVariant } from "../projectHelpers";
import { copyFormatOptions, formatSecretPreview, type CopyMode, type SecretModalMode } from "../secretShared";
import { SecretFormFields, type SecretFormState } from "./SecretFormFields";
import { SecretContextDetails } from "./SecretContextDetails";

/** Anahtar detay / duzenle modali (ProjectsPage'den ayrildi; davranis ayni). */
export function SecretDetailModal({
  open,
  secret,
  mode,
  isViewer,
  canDelete,
  errorMessage,
  submitting,
  editForm,
  onEditFormChange,
  secretTypes,
  snippetFormat,
  onSnippetFormatChange,
  revealedValue,
  showPlainValue,
  isRevealing,
  copyingSecret,
  upgradingSecret,
  secretVersions,
  loadingVersions,
  onClose,
  onModeChange,
  onToggleReveal,
  onCopy,
  onCopyField,
  onUpgrade,
  onSubmitEdit,
  onDelete,
  onRestoreVersion,
}: {
  open: boolean;
  secret: Secret | null;
  mode: SecretModalMode;
  isViewer: boolean;
  canDelete: boolean;
  errorMessage: string;
  submitting: boolean;
  editForm: SecretFormState;
  onEditFormChange: (updates: Partial<SecretFormState>) => void;
  secretTypes: string[];
  snippetFormat: CopyMode;
  onSnippetFormatChange: (mode: CopyMode) => void;
  revealedValue: string | null;
  showPlainValue: boolean;
  isRevealing: boolean;
  copyingSecret: boolean;
  upgradingSecret: boolean;
  secretVersions: SecretVersion[];
  loadingVersions: boolean;
  onClose: () => void;
  onModeChange: (mode: SecretModalMode) => void;
  onToggleReveal: () => void;
  onCopy: () => void;
  /** Cok alanli kayitta tek bir alani panoya kopyalar. */
  onCopyField: (label: string, value: string) => void;
  onUpgrade: () => void;
  onSubmitEdit: () => void;
  onDelete: () => void;
  onRestoreVersion: (version: number) => void;
}) {
  // "Detaylar" kapali baslar (Temizlik plani Adim 5): varsayilan gorunum ad,
  // rozetler, deger ve Duzenle'den ibarettir.
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Modal her kapandiginda katlanir bolum sifirlanir; bir sonraki acilis sade baslar.
  useEffect(() => {
    if (!open) setDetailsOpen(false);
  }, [open]);

  const snippetText = secret ? formatSecretPreview(secret.keyName, secret.valueMasked, snippetFormat) : "";

  // Cok alanli kayitlar (ssh/database/login) tek satir yerine alan alan gosterilir.
  const structuredSchema = secret ? getStructuredSecretSchema(secret.type) : null;
  const decodedValue = showPlainValue && revealedValue ? decodeSecretValue(revealedValue) : null;
  const structuredRows =
    decodedValue?.kind === "fields"
      ? listStructuredSecretFields(decodedValue.type, decodedValue.fields)
      : null;
  // Deger acilmadan once alan adlari maskeli gosterilir; tipi sonradan cok
  // alanliya cevrilmis eski tek degerli kayitlar ise duz satirda kalir.
  const showMaskedFieldList = Boolean(structuredSchema) && !showPlainValue;
  // Dosya sirlari panoya kopyalanmaz; acildiginda "Indir" ile diske iner.
  const isFileSecret = secret?.type.trim().toLowerCase() === FILE_SECRET_TYPE;
  const revealedFile = decodedValue?.kind === "file" ? decodedValue.file : null;

  return (
    <Modal
      open={open && secret !== null}
      onClose={onClose}
      title={mode === "edit" ? "Anahtarı Düzenle" : "Anahtar Detayları"}
      className="max-w-2xl"
      busy={submitting}
    >
      {secret && (
        <div className="flex flex-col gap-5 overflow-y-auto max-h-[calc(85vh-5rem)]">
          {errorMessage && (
            <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive-text)]">
              {errorMessage}
            </div>
          )}
          {mode === "detail" ? (
            <>
              {/* Detail header */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-[var(--foreground)]">{secret.name}</h3>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="text-[11px]">
                      {secret.provider}
                    </Badge>
                    <Badge variant={typeBadgeVariant(secret.type)} className="text-[11px]">
                      {secret.type.toUpperCase()}
                    </Badge>
                    <Badge variant={envBadgeVariant(secret.environment)} className="text-[11px]">
                      {secret.environment.toUpperCase()}
                    </Badge>
                  </div>
                </div>
                {!isViewer && (
                  <Button size="sm" variant="outline" onClick={() => onModeChange("edit")}>
                    <Edit2 className="h-3.5 w-3.5" />
                    Düzenle
                  </Button>
                )}
              </div>

              {/* Reveal section */}
              <SecretContextDetails context={secret.context} />
              <Card>
                <CardHeader className="py-4 pb-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Key className="h-4 w-4 text-[var(--primary-text)]" />
                    Değer
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 flex flex-col gap-3">
                  {revealedFile ? (
                    <div className="flex items-center gap-3 rounded-md border border-[var(--border)] bg-[var(--muted)] px-4 py-3">
                      <div className="flex flex-1 flex-col gap-0.5">
                        <code className="font-mono text-sm text-[var(--foreground)] break-all">
                          {revealedFile.name}
                        </code>
                        <span className="text-xs text-[var(--muted-foreground)]">
                          {formatFileSize(revealedFile.size)} · {revealedFile.mime}
                        </span>
                      </div>
                      <Button size="sm" onClick={() => downloadFileSecret(revealedFile)}>
                        <Download className="h-3.5 w-3.5" />
                        İndir
                      </Button>
                    </div>
                  ) : structuredRows ? (
                    <div className="flex flex-col divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--muted)]">
                      {structuredRows.map(({ spec, value }) => (
                        <div key={spec.key} className="flex items-center gap-3 px-4 py-2.5">
                          <span className="w-32 shrink-0 text-xs text-[var(--muted-foreground)]">
                            {spec.label}
                          </span>
                          <code className="flex-1 font-mono text-sm text-[var(--foreground)] break-all whitespace-pre-wrap">
                            {value}
                          </code>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onCopyField(spec.label, value)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Kopyala
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    showMaskedFieldList && (
                      <div className="flex flex-col divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--muted)]">
                        {structuredSchema?.fields.map((spec) => (
                          <div key={spec.key} className="flex items-center gap-3 px-4 py-2.5">
                            <span className="w-32 shrink-0 text-xs text-[var(--muted-foreground)]">
                              {spec.label}
                            </span>
                            <code className="flex-1 font-mono text-sm text-[var(--muted-foreground)]">
                              ••••••••
                            </code>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                  <div className="flex items-center gap-3 rounded-md border border-[var(--border)] bg-[var(--muted)] px-4 py-3">
                    {isFileSecret ? (
                      <span className="flex-1 text-sm text-[var(--muted-foreground)]">
                        {revealedFile ? "Dosya çözüldü." : "Dosya içeriği gizli."}
                      </span>
                    ) : structuredRows || showMaskedFieldList ? (
                      <span className="flex-1" />
                    ) : (
                      <code className="flex-1 font-mono text-sm text-[var(--foreground)] break-all">
                        {showPlainValue && revealedValue ? revealedValue : "••••••••••••••••"}
                      </code>
                    )}
                    <Button size="sm" variant="outline" onClick={onToggleReveal} disabled={isRevealing}>
                      {isRevealing ? (
                        "Yükleniyor..."
                      ) : showPlainValue ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          Gizle
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          Göster
                        </>
                      )}
                    </Button>
                    {/* Son secilen format hatirlanir; "Detaylar" acilmadan kopyalanir. */}
                    {!isFileSecret && (
                      <Button size="sm" onClick={onCopy} disabled={copyingSecret}>
                        <Copy className="h-3.5 w-3.5" />
                        {copyingSecret ? "Kopyalanıyor..." : "Kopyala"}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>

              {secret.encryptionMode === "backend" && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm">
                  <span className="text-[var(--foreground)]">
                    Bu kayıt eski şifreleme formatında; görüntülenemez ve CLI/MCP ile kullanılamaz.
                    Yükseltince değer bu cihazda yeniden şifrelenir.
                  </span>
                  {!isViewer && (
                    <Button size="sm" onClick={onUpgrade} disabled={upgradingSecret}>
                      {upgradingSecret ? "Yükseltiliyor…" : "Şimdi yükselt"}
                    </Button>
                  )}
                </div>
              )}

              {/* Detaylar (kapali baslar): kopyalama formati, etiketler, notlar, surumler */}
              <button
                type="button"
                onClick={() => setDetailsOpen((prev) => !prev)}
                aria-expanded={detailsOpen}
                className="flex w-fit items-center gap-1.5 text-sm font-medium text-[var(--primary-text)] hover:underline"
              >
                {detailsOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
                Detaylar
              </button>

              {detailsOpen && (
                <>
              {!isFileSecret && (
              <Card>
                <CardHeader className="py-4 pb-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Copy className="h-4 w-4 text-[var(--primary-text)]" />
                    Kopyalama Formatı
                  </CardTitle>
                  <CardDescription>Anahtarı farklı formatlarda panoya kopyalayın.</CardDescription>
                </CardHeader>
                <CardContent className="pt-0 flex flex-col gap-4">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="copy-format">Format</Label>
                      <Select
                        id="copy-format"
                        value={snippetFormat}
                        onChange={(e) => onSnippetFormatChange(e.target.value as CopyMode)}
                      >
                        {copyFormatOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label} - {option.helper}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Button onClick={onCopy} disabled={copyingSecret}>
                      <Copy className="h-3.5 w-3.5" />
                      {copyingSecret ? "Kopyalanıyor..." : "Kopyala"}
                    </Button>
                  </div>

                  {/* Snippet preview */}
                  <div className="rounded-md border border-[var(--border)] overflow-hidden">
                    <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--muted)] px-3 py-1.5">
                      <span className="text-xs font-medium text-[var(--muted-foreground)]">
                        {copyFormatOptions.find((option) => option.value === snippetFormat)?.label}
                      </span>
                      <span className="text-[11px] text-[var(--muted-foreground)]">önizleme</span>
                    </div>
                    <pre className="overflow-x-auto px-3 py-3 font-mono text-xs text-[var(--foreground)] bg-[var(--background)]">
                      {snippetText}
                    </pre>
                  </div>
                </CardContent>
              </Card>
              )}

              {/* Metadata */}
              <Card>
                <CardHeader className="py-4 pb-3">
                  <CardTitle className="text-sm">Etiketler ve notlar</CardTitle>
                </CardHeader>
                <CardContent className="pt-0 flex flex-col gap-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-[var(--muted-foreground)]">Son Güncelleyen</span>
                      <span className="text-sm font-medium">{secret.updatedByName || "-"}</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-[var(--muted-foreground)]">Son Kopyalanma</span>
                      <span className="text-sm font-medium">
                        {secret.lastCopiedAt ? formatDateTimeTr(secret.lastCopiedAt) : "-"}
                      </span>
                    </div>
                  </div>

                  {/* Tags */}
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5" />
                      Etiketler
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {secret.tags.length > 0 ? (
                        secret.tags.map((tag) => (
                          <Badge key={tag} variant="secondary" className="text-[11px]">
                            {tag}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-[var(--muted-foreground)]">—</span>
                      )}
                    </div>
                  </div>

                  {/* Kaynak/runbook isaretcisi */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
                      <BookMarked className="h-3.5 w-3.5" />
                      Nerede kullanılıyor
                    </span>
                    {secret.sourceRef ? (
                      <code className="font-mono text-sm text-[var(--foreground)] break-all">
                        {secret.sourceRef}
                      </code>
                    ) : (
                      <span className="text-sm text-[var(--muted-foreground)]">—</span>
                    )}
                  </div>

                  {/* Notes */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5" />
                      Notlar
                    </span>
                    <p className="text-sm text-[var(--foreground)]">{secret.notes || "—"}</p>
                  </div>
                </CardContent>
              </Card>

              {/* Version history */}
              <Card>
                <CardHeader className="py-4 pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <History className="h-4 w-4 text-[var(--primary-text)]" />
                      Sürüm Geçmişi
                    </CardTitle>
                    <Badge variant="outline" className="text-[11px]">
                      Mevcut: v{secret.version}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  {loadingVersions && (
                    <p className="text-sm text-[var(--muted-foreground)]">
                      Sürüm geçmişi yükleniyor...
                    </p>
                  )}
                  {!loadingVersions && secretVersions.length === 0 && (
                    <p className="text-sm text-[var(--muted-foreground)]">
                      Henüz geçmiş sürüm bulunmuyor.
                    </p>
                  )}
                  <div className="flex flex-col divide-y divide-[var(--border)]">
                    {secretVersions.map((ver) => (
                      <div key={ver.version} className="flex items-start justify-between gap-4 py-3">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--foreground)]">
                              v{ver.version}
                            </span>
                            {ver.isCurrent && (
                              <Badge variant="success" className="text-[11px]">aktif</Badge>
                            )}
                          </div>
                          <code className="font-mono text-xs text-[var(--muted-foreground)]">
                            {ver.maskedValue}
                          </code>
                          <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                            <span>{formatDateTimeTr(ver.createdAt)}</span>
                            <span>•</span>
                            <span>{ver.createdByName || "Bilinmiyor"}</span>
                          </div>
                        </div>
                        {!ver.isCurrent && !isViewer && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onRestoreVersion(ver.version)}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Geri Yükle
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
                </>
              )}
            </>
          ) : (
            /* Edit mode */
            <div className="flex flex-col gap-5">
              <SecretFormFields
                form={editForm}
                onChange={onEditFormChange}
                isEdit
                secretTypes={secretTypes}
              />
              <div className="flex items-center gap-2 border-t border-[var(--border)] pt-4">
                <Button onClick={onSubmitEdit} disabled={submitting}>
                  {submitting ? "Kaydediliyor..." : "Kaydet"}
                </Button>
                <Button variant="outline" onClick={() => onModeChange("detail")} disabled={submitting}>
                  Vazgeç
                </Button>
                {canDelete && (
                  <Button
                    variant="destructive"
                    className="ml-auto"
                    onClick={onDelete}
                    disabled={submitting}
                  >
                    <Trash2 className="h-4 w-4" />
                    Sil
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
