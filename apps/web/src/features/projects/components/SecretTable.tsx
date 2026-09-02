import {
  Braces,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit2,
  Eye,
  Key,
  MoreVertical,
  RotateCcw,
  Terminal,
  Trash2,
} from "lucide-react";

import { formatDateTimeTr } from "@core/format";
import type { Secret } from "@core/types";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { cn } from "@core/ui/cn";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "@core/ui/DropdownMenu";

import { envBadgeVariant, typeBadgeVariant } from "../projectHelpers";
import type { CopyMode, SortDir, SortKey } from "../secretShared";

// Sutun oranlari korunur; dar ekranda tablo ezilmek yerine yatay kayar.
const GRID_COLS = "grid-cols-[2fr_1.2fr_0.8fr_0.8fr_1.4fr_1.2fr_auto_auto] min-w-[900px]";

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) {
    return <ChevronDown className="ml-1 h-3 w-3 opacity-30" />;
  }
  return dir === "asc" ? (
    <ChevronUp className="ml-1 h-3 w-3 text-[var(--primary-text)]" />
  ) : (
    <ChevronDown className="ml-1 h-3 w-3 text-[var(--primary-text)]" />
  );
}

function SortableHeader({
  label,
  sortKey,
  activeSortKey,
  sortDir,
  onToggle,
}: {
  label: string;
  sortKey: SortKey;
  activeSortKey: SortKey;
  sortDir: SortDir;
  onToggle: (key: SortKey) => void;
}) {
  const isActive = activeSortKey === sortKey;
  return (
    <button
      type="button"
      onClick={() => onToggle(sortKey)}
      className={cn(
        "flex items-center text-xs font-semibold uppercase tracking-wider cursor-pointer select-none transition-colors",
        isActive
          ? "text-[var(--primary-text)]"
          : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
      )}
    >
      {label}
      <SortIcon active={isActive} dir={sortDir} />
    </button>
  );
}

/** Projeler ekranindaki anahtar tablosu: siralama, satir aksiyonlari, bos/hata durumlari. */
export function SecretTable({
  secrets,
  selectedSecretId,
  isViewer,
  sortKey,
  sortDir,
  onToggleSort,
  showSortNotice,
  loadError,
  onRetry,
  onSelect,
  onOpenDetail,
  onOpenEdit,
  onCopy,
  onDelete,
}: {
  secrets: Secret[];
  selectedSecretId: string | null;
  isViewer: boolean;
  sortKey: SortKey;
  sortDir: SortDir;
  onToggleSort: (key: SortKey) => void;
  /** Sayfalama aktifken siralamanin yalnizca bu sayfaya uygulandigini bildirir. */
  showSortNotice: boolean;
  loadError: boolean;
  onRetry: () => void;
  onSelect: (secret: Secret) => void;
  onOpenDetail: (secret: Secret) => void;
  onOpenEdit: (secret: Secret) => void;
  onCopy: (secret: Secret, mode: CopyMode) => void;
  onDelete: (secret: Secret) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
      {showSortNotice && (
        <div className="border-b border-[var(--border)] bg-[var(--muted)]/40 px-4 py-1.5 text-[11px] text-[var(--muted-foreground)]">
          Sıralama yalnızca bu sayfadaki kayıtlara uygulanır.
        </div>
      )}
      {/* Table header */}
      <div className={cn("grid gap-4 border-b border-[var(--border)] bg-[var(--muted)] px-4 py-2.5", GRID_COLS)}>
        <SortableHeader label="Ad" sortKey="name" activeSortKey={sortKey} sortDir={sortDir} onToggle={onToggleSort} />
        <SortableHeader label="Sağlayıcı" sortKey="provider" activeSortKey={sortKey} sortDir={sortDir} onToggle={onToggleSort} />
        <SortableHeader label="Tip" sortKey="type" activeSortKey={sortKey} sortDir={sortDir} onToggle={onToggleSort} />
        <SortableHeader label="Ortam" sortKey="environment" activeSortKey={sortKey} sortDir={sortDir} onToggle={onToggleSort} />
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Maskeli Değer
        </span>
        <SortableHeader label="Güncelleme" sortKey="updatedAt" activeSortKey={sortKey} sortDir={sortDir} onToggle={onToggleSort} />
        <span className="sr-only">Düzenle</span>
        <span className="sr-only">İşlemler</span>
      </div>

      {/* Rows */}
      {secrets.length === 0 ? (
        loadError ? (
          // Yukleme hata ile bitti: "anahtar yok" demek yaniltici olur
          // (kullanici bos sanip mukerrer ekleyebilir). Hatayi + tekrar
          // dene'yi goster.
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm font-medium text-[var(--destructive-text)]">
              Anahtarlar yüklenemedi
            </p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RotateCcw className="h-3.5 w-3.5" />
              Tekrar Dene
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--muted)]">
              <Key className="h-6 w-6 text-[var(--muted-foreground)]" />
            </div>
            <div>
              <p className="text-sm font-medium text-[var(--foreground)]">
                Bu ortamda anahtar bulunmuyor
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                Yeni bir anahtar ekleyerek başlayabilirsiniz.
              </p>
            </div>
          </div>
        )
      ) : (
        secrets.map((secret, idx) => {
          const isSelected = secret.id === selectedSecretId;
          return (
            <div
              key={secret.id}
              role="button"
              aria-pressed={isSelected}
              tabIndex={0}
              onClick={() => onSelect(secret)}
              onDoubleClick={() => onOpenDetail(secret)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onOpenDetail(secret);
                }
              }}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onOpenDetail(secret);
                }
              }}
              className={cn(
                "grid items-center gap-4 px-4 py-3 text-sm transition-colors cursor-pointer outline-none",
                GRID_COLS,
                idx !== secrets.length - 1 && "border-b border-[var(--border)]",
                isSelected
                  ? "bg-[var(--primary)]/8 ring-inset ring-1 ring-[var(--primary)]/30"
                  : "hover:bg-[var(--accent)]",
                "focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-inset",
              )}
            >
              {/* Name */}
              <span className="truncate font-medium text-[var(--foreground)]">{secret.name}</span>

              {/* Provider */}
              <span className="truncate text-[var(--muted-foreground)]">{secret.provider}</span>

              {/* Type */}
              <Badge variant={typeBadgeVariant(secret.type)} className="w-fit text-[11px]">
                {secret.type.toUpperCase()}
              </Badge>

              {/* Environment */}
              <Badge variant={envBadgeVariant(secret.environment)} className="w-fit text-[11px]">
                {secret.environment.toUpperCase()}
              </Badge>

              {/* Masked value */}
              <code className="truncate rounded bg-[var(--muted)] px-2 py-0.5 font-mono text-xs text-[var(--muted-foreground)]">
                {secret.valueMasked}
              </code>

              {/* Updated at */}
              <span className="text-xs text-[var(--muted-foreground)]">
                {formatDateTimeTr(secret.updatedAt)}
              </span>

              {/* Edit button */}
              {!isViewer && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${secret.name} düzenle`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenEdit(secret);
                  }}
                  className="h-9 w-9"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </Button>
              )}

              {/* Actions dropdown */}
              <DropdownMenu
                trigger={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Daha fazla işlem"
                    className="h-9 w-9"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </Button>
                }
                align="end"
              >
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenDetail(secret);
                  }}
                >
                  <Eye className="mr-2 h-3.5 w-3.5" />
                  Detayları Görüntüle
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopy(secret, "value");
                  }}
                >
                  <Copy className="mr-2 h-3.5 w-3.5" />
                  Değeri Kopyala
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopy(secret, "env");
                  }}
                >
                  <Terminal className="mr-2 h-3.5 w-3.5" />
                  ENV Formatında Kopyala
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopy(secret, "json");
                  }}
                >
                  <Braces className="mr-2 h-3.5 w-3.5" />
                  JSON Olarak Kopyala
                </DropdownMenuItem>
                {!isViewer && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      destructive
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(secret);
                      }}
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                      Sil
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenu>
            </div>
          );
        })
      )}
    </div>
  );
}
