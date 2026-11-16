import { ArrowDown, ArrowUp, Copy, Database, Edit2, FileKey, KeyRound, MoreHorizontal, Plus, RotateCcw, Terminal, Trash2 } from "lucide-react";
import type { Secret } from "@core/types";
import { FILE_SECRET_TYPE, getStructuredSecretSchema } from "@core/secrets/secretFields";
import { Button } from "@core/ui/Button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "@core/ui/DropdownMenu";
import type { CopyMode, SortDir, SortKey } from "../secretShared";

const labels = { prod: "Üretim", dev: "Geliştirme", local: "Yerel" };
function RecordIcon({ type }: { type: string }) {
  if (type === "ssh") return <Terminal aria-hidden="true" />;
  if (type === "database") return <Database aria-hidden="true" />;
  if (type === FILE_SECRET_TYPE) return <FileKey aria-hidden="true" />;
  return <KeyRound aria-hidden="true" />;
}

/** Responsive kayit listesi; degerler yalnizca acik kopyala/goster aksiyonuyla okunur. */
export function SecretTable({ secrets, selectedSecretId, isViewer, canEdit, canDelete, sortKey, sortDir, onToggleSort, showSortNotice, loadError, hasFilters, onRetry, onOpenDetail, onOpenEdit, onCopy, onDelete, onCreate }: {
  secrets: Secret[]; selectedSecretId: string | null; isViewer: boolean;
  canEdit: (secret: Secret) => boolean; canDelete: (secret: Secret) => boolean; sortKey: SortKey; sortDir: SortDir;
  onToggleSort: (key: SortKey) => void; showSortNotice: boolean; loadError: boolean; hasFilters: boolean; onRetry: () => void;
  onOpenDetail: (secret: Secret) => void; onOpenEdit: (secret: Secret) => void; onCopy: (secret: Secret, mode: CopyMode) => void;
  onDelete: (secret: Secret) => void; onCreate: () => void;
}) {
  return <div className="project-records">
    {secrets.length > 0 && <div className="project-record-sort"><span>Sırala</span>{([['name', 'Ada göre'], ['updatedAt', 'Güncellemeye göre']] as const).map(([key, label]) => <button type="button" key={key} aria-pressed={sortKey === key} onClick={() => onToggleSort(key)}>{label}{sortKey === key && (sortDir === "asc" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />)}</button>)}</div>}
    {showSortNotice && <p className="projects-sort-note">Sıralama yalnızca bu sayfadaki kayıtlara uygulanır.</p>}
    {secrets.length === 0 ? <div className="projects-empty">
      {loadError ? <RotateCcw aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
      <h2>{loadError ? "Kayıtlar yüklenemedi" : hasFilters ? "Aramana uygun kayıt yok" : "İlk kaydını ekle"}</h2>
      <p>{loadError ? "Bağlantını kontrol edip yeniden dene." : hasFilters ? "Aramayı veya filtreleri değiştirebilirsin." : isViewer ? "Bu ortamda henüz kayıt yok." : "Bir API anahtarı veya erişim bilgisi ekleyerek başlayabilirsin."}</p>
      {loadError ? <Button variant="outline" onClick={onRetry}>Tekrar dene</Button> : !isViewer && !hasFilters ? <Button onClick={onCreate}><Plus aria-hidden="true" />İlk kaydını ekle</Button> : null}
    </div> : <ul aria-label="Proje kayıtları" className="project-record-list">{secrets.map(secret => {
      const structured = Boolean(getStructuredSecretSchema(secret.type)) || secret.type === FILE_SECRET_TYPE;
      return <li key={secret.id} className={`project-record ${secret.id === selectedSecretId ? "is-selected" : ""}`}>
        <button type="button" className="project-record-open" aria-label={`${secret.name} kaydını aç`} onClick={() => onOpenDetail(secret)}>
          <span className="project-record-icon"><RecordIcon type={secret.type} /></span>
          <span className="project-record-text"><span className="project-record-name">{secret.name}</span><span className="project-record-key">{secret.provider} · <code>{secret.keyName}</code></span>{secret.context?.description && <span className="project-record-description">{secret.context.description}</span>}</span>
        </button>
        <span className={`project-env project-env-${secret.environment}`}>{labels[secret.environment]}</span>
        <div className="project-record-actions">
          <Button variant="outline" size="sm" aria-label={`${secret.name} ${structured ? "alanlarını gör" : "kopyala"}`} onClick={() => structured ? onOpenDetail(secret) : onCopy(secret, "value")}>{structured ? "Alanları gör" : <><Copy aria-hidden="true" />Kopyala</>}</Button>
          {canEdit(secret) && <Button variant="ghost" size="icon" aria-label={`${secret.name} düzenle`} onClick={() => onOpenEdit(secret)}><Edit2 aria-hidden="true" /></Button>}
          <DropdownMenu trigger={<Button variant="ghost" size="icon" aria-label={`${secret.name} işlemleri`}><MoreHorizontal aria-hidden="true" /></Button>} align="end">
            <DropdownMenuItem onClick={() => onOpenDetail(secret)}>Detayları görüntüle</DropdownMenuItem>
            {!structured && <><DropdownMenuItem onClick={() => onCopy(secret, "env")}>ENV formatında kopyala</DropdownMenuItem><DropdownMenuItem onClick={() => onCopy(secret, "json")}>JSON olarak kopyala</DropdownMenuItem></>}
            {canDelete(secret) && <><DropdownMenuSeparator /><DropdownMenuItem destructive onClick={() => onDelete(secret)}><Trash2 className="mr-2 h-4 w-4" />Sil</DropdownMenuItem></>}
          </DropdownMenu>
        </div>
      </li>;
    })}</ul>}
  </div>;
}
