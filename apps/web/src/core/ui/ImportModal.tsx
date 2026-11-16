import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { assertVaultGeneration, getVaultGeneration, subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import type { ImportCommitResponse } from "../api/client";
import { parseSecretImportContent, type ImportSecretPair } from "../crypto/secretTransfer";
import type { Environment, SecretType } from "../types";
import { useAppUi } from "./AppUiContext";
import { Modal } from "./Modal";
import { Button } from "./Button";
import { Label } from "./Label";
import { Select } from "./Select";
import { Textarea } from "./Textarea";
import { Badge } from "./Badge";
import { Upload } from "lucide-react";

type ImportModalProps = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  activeEnv: Environment;
  editEnvironments?: Environment[] | null;
  onImported: () => void;
  onImportPairs: (params: {
    environment: Environment;
    pairs: ImportSecretPair[];
    provider: string;
    type: SecretType;
    conflictStrategy: "skip" | "overwrite";
    tags: string[];
  }) => Promise<ImportCommitResponse>;
};

type ModalPhase = "input" | "result";

export function ImportModal({
  open,
  onClose,
  projectName,
  activeEnv,
  editEnvironments,
  onImported,
  onImportPairs,
}: ImportModalProps) {
  const { showToast } = useAppUi();

  const [phase, setPhase] = useState<ModalPhase>("input");
  const [env, setEnv] = useState<Environment>(activeEnv);
  const [content, setContent] = useState("");
  const [summary, setSummary] = useState<ImportCommitResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileReadEpoch = useRef(0);
  const preview = useMemo(
    () => (content.trim() ? parseSecretImportContent(content) : null),
    [content],
  );

  const resetState = useCallback(() => {
    fileReadEpoch.current += 1;
    if (fileInputRef.current) fileInputRef.current.value = "";
    setPhase("input");
    setEnv(activeEnv);
    setContent("");
    setSummary(null);
    setLoading(false);
    setErrorMessage("");
  }, [activeEnv]);

  useEffect(() => {
    resetState();
  }, [open, resetState]);
  useEffect(() => subscribeVaultLock(() => { resetState(); onClose(); }), [onClose, resetState]);

  const handleClose = () => {
    resetState();
    onClose();
  };

  const readFile = (file: File) => {
    const generation = getVaultGeneration();
    const epoch = ++fileReadEpoch.current;
    const reader = new FileReader();
    reader.onload = () => {
      if (generation !== getVaultGeneration() || epoch !== fileReadEpoch.current) return;
      if (typeof reader.result === "string") setContent(reader.result);
    };
    reader.readAsText(file);
  };
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    readFile(file);
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (!file) return;
    readFile(file);
  };

  const handleCommit = async () => {
    const generation = getVaultGeneration();
    if (!preview || preview.pairs.length === 0) {
      setErrorMessage("İçeri aktarılacak key bulunamadı.");
      return;
    }

    try {
      setLoading(true);
      setErrorMessage("");
      const result = await onImportPairs({
        environment: env,
        pairs: preview.pairs,
        provider: "Imported",
        type: "key",
        conflictStrategy: "skip",
        tags: ["imported"],
      });
      assertVaultGeneration(generation);
      setSummary(result);
      setPhase("result");
      onImported();
      // Gercek hata (failed) varsa basariyi maskeleme: warning goster.
      if (result.failed > 0) {
        showToast(
          `İçeri aktarım tamamlandı: ${result.inserted} eklendi, ${result.failed} eklenemedi`,
          "warning",
        );
      } else {
        showToast("İçeri aktarım işlemi tamamlandı", "success");
      }
    } catch (err) {
      if (err instanceof Error) setErrorMessage(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (phase === "result" && summary) {
    return (
      <Modal open={open} onClose={handleClose} title="Iceri Aktarim Sonucu">
        <div className="space-y-4">
          <p className="text-sm text-[var(--muted-foreground)]">
            <strong>{projectName}</strong> - {summary.environment.toUpperCase()}
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant="success">{summary.inserted} eklenen</Badge>
            <Badge variant="secondary">{summary.skipped} atlanan (zaten var)</Badge>
            {summary.failed > 0 && (
              <Badge variant="destructive">{summary.failed} eklenemedi</Badge>
            )}
            <Badge variant="outline">{summary.total} toplam</Badge>
          </div>
          {summary.failed > 0 && (
            <p className="text-xs text-[var(--destructive-text)]">
              {summary.failed} anahtar bir hata nedeniyle eklenemedi (atlananlardan
              farkli). Lutfen tekrar deneyin; kaynak dosyanizi silmeyin.
            </p>
          )}
          <div className="flex pt-2">
            <Button size="sm" onClick={handleClose}>Kapat</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={handleClose} title="İçeri Aktar" busy={loading}>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="import-environment">Ortam</Label>
          <Select id="import-environment" value={env} onChange={(e) => setEnv(e.target.value as Environment)}>
            <option value="local" disabled={Boolean(editEnvironments && !editEnvironments.includes("local"))}>LOCAL</option>
            <option value="dev" disabled={Boolean(editEnvironments && !editEnvironments.includes("dev"))}>DEV</option>
            <option value="prod" disabled={Boolean(editEnvironments && !editEnvironments.includes("prod"))}>PROD</option>
          </Select>
        </div>

        <div
          className="flex cursor-pointer flex-col items-center gap-2 rounded-md border-2 border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)] transition-colors hover:border-[var(--primary)]"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
        >
          <Upload className="h-5 w-5" />
          <span>Dosya surukle veya tiklayarak sec (.env, .txt)</span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".env,.txt"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="import-content">veya yapistir</Label>
          <Textarea
            id="import-content"
            rows={6}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={"API_KEY=sk-abc123\nDB_HOST=localhost\nSECRET_TOKEN=..."}
          />
        </div>

        {preview && (
          <div className="space-y-2 rounded-md border border-[var(--border)] p-3">
            <div className="flex items-center gap-3 text-sm">
              <Badge variant="outline">{preview.pairs.length} cift</Badge>
              {preview.skipped > 0 && <Badge variant="warning">{preview.skipped} atlanan</Badge>}
            </div>
            <div className="max-h-32 overflow-y-auto text-xs font-mono text-[var(--muted-foreground)]">
              {preview.pairs.slice(0, 50).map((pair) => (
                <div key={pair.key}>{pair.key}=***</div>
              ))}
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive-text)]">
            {errorMessage}
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <Button
            size="sm"
            onClick={() => void handleCommit()}
            disabled={loading || !preview || preview.pairs.length === 0}
          >
            <Upload className="h-4 w-4" />
            {loading ? "Yükleniyor…" : "İçeri Aktar"}
          </Button>
          <Button variant="ghost" size="sm" onClick={handleClose}>
            İptal
          </Button>
        </div>
      </div>
    </Modal>
  );
}
