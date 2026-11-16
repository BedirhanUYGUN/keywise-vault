import { useId, useRef, useState } from "react";
import { KeyRound, RefreshCw } from "lucide-react";
import { fetchTeamVaultAccess, type TeamVaultAccess } from "@core/api/teamsApi";
import { usePolling } from "@core/hooks/usePolling";
import { Button } from "@core/ui/Button";

type Props = {
  teamId: string;
  disabled: boolean;
  onShare: (projectId: string, userId: string) => Promise<void>;
};

function rowId(row: TeamVaultAccess) {
  return `${row.userId}:${row.projectId}`;
}

export function TeamVaultAccessPanel({ teamId, disabled, onShare }: Props) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const sequence = useRef(0);
  const [rows, setRows] = useState<TeamVaultAccess[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sharing, setSharing] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function refresh(cancelled = () => false) {
    const request = ++sequence.current;
    setLoading(true);
    try {
      const next = await fetchTeamVaultAccess(teamId);
      if (cancelled() || request !== sequence.current) return;
      setRows(next);
      setLoadError(false);
    } catch {
      if (!cancelled() && request === sequence.current) setLoadError(true);
    } finally {
      if (!cancelled() && request === sequence.current) setLoading(false);
    }
  }

  usePolling(({ cancelled }) => refresh(cancelled), { intervalMs: 15_000, disabled: disabled || Boolean(sharing) });

  async function share(row: TeamVaultAccess) {
    const id = rowId(row);
    setSharing(id);
    setFeedback(null);
    try {
      await onShare(row.projectId, row.userId);
      setRows(current => current?.filter(item => rowId(item) !== id) ?? null);
      setFeedback({ type: "success", text: `${row.projectName} kasa anahtarı ${row.displayName} ile paylaşıldı.` });
      heading.current?.focus();
    } catch (error) {
      setFeedback({ type: "error", text: error instanceof Error ? error.message : "Anahtar paylaşılamadı. Tekrar deneyin." });
    } finally {
      setSharing(null);
    }
  }

  return (
    <section className="team-access-section" aria-labelledby={headingId}>
      <div className="company-team-line">
        <h3 ref={heading} tabIndex={-1} id={headingId}>Kasa erişimi bekleyenler</h3>
        <Button type="button" size="sm" variant="ghost" disabled={disabled || loading || Boolean(sharing)} onClick={() => void refresh()}>
          <RefreshCw aria-hidden="true" />Yenile
        </Button>
      </div>
      {feedback && <p role={feedback.type === "error" ? "alert" : "status"} className={feedback.type === "error" ? "team-access-error" : undefined}>{feedback.text}</p>}
      {loadError && <p className="team-access-muted">Kasa durumu alınamadı. Yenileyip tekrar deneyin.</p>}
      {rows === null && !loadError && <p className="team-access-muted" role="status">Kasa durumu yükleniyor…</p>}
      {rows?.length === 0 && !loadError && <p className="team-access-muted">Bu ekipte kasa erişimi bekleyen üye yok.</p>}
      {Boolean(rows?.length) && (
        <ul className="company-team-vault-list">
          {rows?.map(row => <li key={rowId(row)} className="company-team-line company-team-vault-row">
            <div className="company-team-vault-detail">
              <strong>{row.displayName}</strong>
              <span className="team-access-muted">{row.email}</span>
              <span className="team-access-muted">{row.projectName}</span>
              <span className={row.vaultConfigured ? "team-access-muted" : "team-access-waiting"}>
                {row.vaultConfigured ? "Anahtar paylaşımı bekliyor" : "Üyenin kasa kurulumu bekleniyor"}
              </span>
            </div>
            {row.vaultConfigured && <Button type="button" variant="outline" size="sm"
              aria-label={`${row.displayName} (${row.email}) ile ${row.projectName} kasa anahtarını paylaş`}
              disabled={disabled || loadError || Boolean(sharing)} onClick={() => void share(row)}>
              <KeyRound aria-hidden="true" />{sharing === rowId(row) ? "Paylaşılıyor…" : "Anahtarı paylaş"}
            </Button>}
          </li>)}
        </ul>
      )}
    </section>
  );
}
