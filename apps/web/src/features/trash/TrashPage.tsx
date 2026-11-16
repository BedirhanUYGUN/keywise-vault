import { useCallback, useEffect, useState } from "react";
import { FolderKey, Inbox, KeyRound, RotateCcw, Trash2 } from "lucide-react";
import { fetchTrash, purgeTrashEntry, restoreTrashEntry, type TrashEntry } from "@core/api/trashApi";
import { useAuth } from "@core/auth/AuthContext";
import { useProjectData } from "@core/projects/ProjectDataContext";
import { useAppUi } from "@core/ui/AppUiContext";
import { Button } from "@core/ui/Button";
import { Spinner } from "@core/ui/Spinner";
import "./TrashPage.css";

const statuses = { pending: "Onay bekliyor", restored: "Geri yüklendi", purged: "Kalıcı silindi" };
const environments = { local: "Yerel", dev: "Geliştirme", prod: "Üretim" };
const filters = [
  { kind: "all", label: "Tümü" },
  { kind: "secret", label: "Kayıtlar" },
  { kind: "project", label: "Projeler" },
] as const;
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

export function TrashPage() {
  const { user, refreshUser } = useAuth();
  const { refreshProjects } = useProjectData();
  const { confirm, showToast } = useAppUi();
  const admin = user?.companyRole === "admin";
  const [entries, setEntries] = useState<TrashEntry[]>([]);
  const [filter, setFilter] = useState<(typeof filters)[number]["kind"]>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [processing, setProcessing] = useState<string>();
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setEntries(await fetchTrash());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Liste yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function review(entry: TrashEntry, purge: boolean) {
    if (processing || !admin) return;
    const action = purge ? "Kalıcı sil" : "Geri yükle";
    const description = purge
      ? entry.kind === "project" ? "Proje ve içindeki tüm kayıtlar kalıcı olarak silinecek. Bu işlem geri alınamaz." : "Kayıt ve sürüm geçmişi kalıcı olarak silinecek. Bu işlem geri alınamaz."
      : entry.kind === "project" ? "Proje ve projeyle birlikte taşınan kayıtlar aktif listeye dönecek." : "Kayıt yeniden aktif listede görünecek.";
    if (!await confirm({
      title: action,
      message: `“${entry.name}” · ${description}`,
      confirmLabel: action,
      variant: purge ? "danger" : "default",
    })) return;
    setProcessing(entry.id);
    try {
      await (purge ? purgeTrashEntry(entry.id) : restoreTrashEntry(entry.id));
      setEntries(previous => previous.filter(item => item.id !== entry.id));
      showToast(purge ? "Kalıcı olarak silindi." : "Geri yüklendi.", "success");
      await Promise.allSettled([load(), refreshProjects(), refreshUser()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "İşlem tamamlanamadı.", "error");
      await load();
    } finally {
      setProcessing(undefined);
    }
  }

  const visible = filter === "all" ? entries : entries.filter(entry => entry.kind === filter);

  return <div className="trash-page">
    <header className="trash-heading">
      <span className="trash-heading-icon">{admin ? <Trash2 aria-hidden="true" /> : <Inbox aria-hidden="true" />}</span>
      <div>
        <h1>{admin ? "Çöp Kutusu" : "Silme taleplerim"}</h1>
        <p>{admin ? "Silme taleplerini incele, öğeleri geri yükle veya kalıcı sil." : "Çöp Kutusu’na taşıdığın öğeleri ve son durumlarını gör."}</p>
      </div>
    </header>
    <div className="trash-toolbar" role="group" aria-label="Öğe türü">
      {filters.map(({ kind, label }) => <Button key={kind} size="sm" variant={kind === filter ? "secondary" : "ghost"} aria-pressed={kind === filter} onClick={() => setFilter(kind)}>
        {label} <span className="trash-count">{kind === "all" ? entries.length : entries.filter(entry => entry.kind === kind).length}</span>
      </Button>)}
    </div>
    {loading ? <Spinner text="Silme talepleri yükleniyor…" /> : error ? <div className="trash-empty" role="alert">
      <p>{error}</p><Button variant="outline" onClick={() => void load()}>Tekrar dene</Button>
    </div> : visible.length === 0 ? <div className="trash-empty">
      <Inbox aria-hidden="true" /><h2>{entries.length ? "Bu türde öğe yok" : admin ? "Çöp Kutusu boş" : "Henüz silme talebin yok"}</h2>
    </div> : <ul className="trash-list">
      {visible.map(entry => <li key={entry.id} className="trash-row">
        <span className="trash-item-icon">{entry.kind === "project" ? <FolderKey aria-hidden="true" /> : <KeyRound aria-hidden="true" />}</span>
        <div className="trash-resource">
          <strong>{entry.name}</strong>
          <span>{entry.kind === "project" ? "Proje" : [entry.projectName, entry.environment && environments[entry.environment]].filter(Boolean).join(" · ")}</span>
        </div>
        <div className="trash-request">
          {admin && <strong>{entry.requestedBy}</strong>}
          <time dateTime={entry.requestedAt}>{dateFormat.format(new Date(entry.requestedAt))}</time>
        </div>
        <span className={`trash-status trash-status-${entry.status}`}>{statuses[entry.status]}</span>
        {admin && <div className="trash-actions">
          <Button size="sm" variant="outline" disabled={Boolean(processing)} onClick={() => void review(entry, false)}><RotateCcw aria-hidden="true" />Geri yükle</Button>
          <Button size="sm" variant="ghost" className="trash-destructive" disabled={Boolean(processing)} onClick={() => void review(entry, true)}>Kalıcı sil</Button>
        </div>}
      </li>)}
    </ul>}
  </div>;
}
