import { useCallback, useEffect, useState } from "react";
import { assertVaultGeneration, getVaultGeneration, subscribeVaultLock } from "@core/crypto/vaultLifecycle";
import type { Environment } from "../types";
import { useAppUi } from "./AppUiContext";
import { Modal } from "./Modal";
import { Button } from "./Button";
import { Label } from "./Label";
import { Select } from "./Select";
import { Download, Copy, AlertTriangle } from "lucide-react";

type ExportModalProps = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  activeEnv: Environment;
  exportEnvironments?: Environment[] | null;
  initialScope?: ExportScope;
  availableTags: string[];
  onBuildExport: (params: {
    scope: ExportScope;
    env: Environment;
    format: ExportFormat;
    tag?: string;
  }) => Promise<string>;
};

type ExportScope = "current" | "all";
type ExportFormat = "env" | "json";

function buildFileName(projectName: string, scope: ExportScope, env: Environment, format: ExportFormat): string {
  const safeName = projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const envPart = scope === "all" ? "all" : env;
  const ext = format === "env" ? ".env" : ".json";
  return `${safeName}-${envPart}${ext}`;
}

function downloadAsFile(content: string, fileName: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ExportModal({
  open,
  onClose,
  projectName,
  activeEnv,
  exportEnvironments,
  availableTags,
  onBuildExport,
  initialScope = "current",
}: ExportModalProps) {
  const { copyWithTimer, showToast } = useAppUi();

  const [scope, setScope] = useState<ExportScope>(initialScope);
  const [format, setFormat] = useState<ExportFormat>("env");
  const [selectedTag, setSelectedTag] = useState("all");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [prodConfirmed, setProdConfirmed] = useState(false);

  const needsProdConfirm = scope === "current" ? activeEnv === "prod" : exportEnvironments?.includes("prod") ?? true;

  const resetState = useCallback(() => {
    setScope(initialScope);
    setFormat("env");
    setSelectedTag("all");
    setErrorMessage("");
    setProdConfirmed(false);
    setLoading(false);
  }, [initialScope]);
  useEffect(() => subscribeVaultLock(() => {
    resetState();
    onClose();
  }), [onClose, resetState]);

  const handleClose = () => {
    resetState();
    onClose();
  };

  const buildExport = async (): Promise<string> => {
    return onBuildExport({
      scope,
      env: activeEnv,
      format,
      tag: selectedTag === "all" ? undefined : selectedTag,
    });
  };

  const handleCopyToClipboard = async () => {
    const generation = getVaultGeneration();
    if (needsProdConfirm && !prodConfirmed) {
      setErrorMessage("Prod ortamini iceren aktarim icin onay gereklidir.");
      return;
    }
    try {
      setLoading(true);
      setErrorMessage("");
      const payload = await buildExport();
      assertVaultGeneration(generation);
      await copyWithTimer({
        value: payload,
        successMessage: `${format.toUpperCase()} disari aktarim panoya kopyalandi`,
      });
      handleClose();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadFile = async () => {
    const generation = getVaultGeneration();
    if (needsProdConfirm && !prodConfirmed) {
      setErrorMessage("Prod ortamini iceren aktarim icin onay gereklidir.");
      return;
    }
    try {
      setLoading(true);
      setErrorMessage("");
      const payload = await buildExport();
      assertVaultGeneration(generation);
      const fileName = buildFileName(projectName, scope, activeEnv, format);
      const mimeType = format === "env" ? "text/plain" : "application/json";
      downloadAsFile(payload, fileName, mimeType);
      showToast(`${fileName} dosyasi indirildi`, "success");
      handleClose();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={handleClose} title="Disari Aktar" busy={loading}>
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="export-scope">Kapsam</Label>
          <Select id="export-scope" value={scope} onChange={(e) => { setScope(e.target.value as ExportScope); setProdConfirmed(false); }}>
            <option value="current" disabled={Boolean(exportEnvironments && !exportEnvironments.includes(activeEnv))}>Mevcut ortam ({activeEnv.toUpperCase()})</option>
            <option value="all">{exportEnvironments ? "İzinli ortamlar" : "Tum ortamlar"}</option>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="export-format">Format</Label>
          <Select id="export-format" value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
            <option value="env">.env</option>
            <option value="json">JSON</option>
          </Select>
        </div>

        {availableTags.length > 0 && (
          <div className="space-y-2">
            <Label htmlFor="export-tag">Etiket Filtresi</Label>
            <Select id="export-tag" value={selectedTag} onChange={(e) => setSelectedTag(e.target.value)}>
              <option value="all">Tum etiketler</option>
              {availableTags.map((tag) => (
                <option key={tag} value={tag}>{tag}</option>
              ))}
            </Select>
          </div>
        )}

        {needsProdConfirm && (
          <div className="flex items-start gap-2 rounded-md border border-warning-500/30 bg-warning-500/10 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning-500" />
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={prodConfirmed}
                onChange={(e) => setProdConfirmed(e.target.checked)}
                className="rounded"
              />
              Prod ortami hassas veri icerir. Disari aktarimi onayliyorum.
            </label>
          </div>
        )}

        {errorMessage && (
          <div className="rounded-md border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive-text)]">
            {errorMessage}
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <Button
            onClick={() => void handleCopyToClipboard()}
            disabled={loading || (needsProdConfirm && !prodConfirmed)}
            size="sm"
          >
            <Copy className="h-4 w-4" />
            {loading ? "Yükleniyor…" : "Panoya Kopyala"}
          </Button>
          <Button
            variant="outline"
            onClick={() => void handleDownloadFile()}
            disabled={loading || (needsProdConfirm && !prodConfirmed)}
            size="sm"
          >
            <Download className="h-4 w-4" />
            {loading ? "Yükleniyor…" : "Dosya İndir"}
          </Button>
          <Button variant="ghost" onClick={handleClose} size="sm">
            İptal
          </Button>
        </div>
      </div>
    </Modal>
  );
}
