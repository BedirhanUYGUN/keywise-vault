import { useState } from "react";
import { ChevronRight, KeyRound, UserPlus } from "lucide-react";
import type { ProjectVaultMemberStatus } from "@core/api/vaultApi";
import type { Environment, ManagedUser, MemberEnvironmentAccess, ProjectDetail, ProjectMemberOut, ProjectOperationPermissions, Role } from "@core/types";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Label } from "@core/ui/Label";
import { Select } from "@core/ui/Select";
import { ProjectOperationFields, readProjectOperations } from "./ProjectOperationFields";

type ProjectPermission = "member" | "viewer";

const accessLabels: Record<ProjectPermission, string> = { member: "Düzenleyebilir", viewer: "Okuyabilir" };
const roleDescriptions: Record<ProjectPermission, string> = {
  member: "Erişebildiği ortamlarda kayıt ekleyip düzenleyebilir.",
  viewer: "Erişebildiği ortamlarda kayıtları okuyabilir.",
};
const environments: Environment[] = ["local", "dev", "prod"];
const environmentLabels: Record<Environment, string> = { local: "Yerel", dev: "Geliştirme", prod: "Üretim" };

type Props = {
  project: ProjectDetail;
  availableUsers: ManagedUser[];
  adminIds: string[];
  currentUserId: string;
  vaultMembers: ProjectVaultMemberStatus[];
  vaultStatus: "loading" | "ready" | "error";
  onRetryVault: () => void;
  onAddMember: (userId: string, role: Role) => Promise<void>;
  onRemoveMember: (userId: string) => Promise<void>;
  onSaveRole: (userId: string, role: Role) => Promise<void>;
  onSaveProjectPermissions: (userId: string, permissions: ProjectOperationPermissions) => Promise<void>;
  onSaveAccess: (userId: string, access: MemberEnvironmentAccess) => Promise<void>;
  onShareKey: (member: ProjectVaultMemberStatus) => Promise<void>;
};

function PermissionOptions() {
  return Object.entries(accessLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>);
}

function Avatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("tr");
  return <span className="team-access-avatar" aria-hidden="true">{initials}</span>;
}

export function TeamAccessMembers(props: Props) {
  const { project, availableUsers, adminIds, currentUserId, vaultMembers, vaultStatus, onRetryVault } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [newUserId, setNewUserId] = useState("");
  const [newRole, setNewRole] = useState<ProjectPermission>("member");
  const selected = project.members.find((member) => member.userId === selectedId)
    ?? project.members.find((member) => member.userId !== currentUserId)
    ?? project.members[0];

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem tamamlanamadı.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="team-access-columns">
      <section className="team-access-panel" aria-labelledby="team-access-members-heading">
        <header className="team-access-panel-header">
          <h2 id="team-access-members-heading">Proje üyeleri</h2>
          <Button variant="ghost" size="sm" disabled={pending || availableUsers.length === 0} onClick={() => {
            setNewUserId("");
            setNewRole("member");
            setError("");
            setAdding(true);
          }}><UserPlus />Üye ekle</Button>
        </header>
        {project.members.map((member) => {
          const vault = vaultMembers.find((item) => item.userId === member.userId);
          const waiting = vaultStatus === "ready" && vault && !vault.hasProjectKey;
          return (
            <button
              key={member.userId}
              type="button"
              className="team-access-member"
              aria-pressed={!adding && selected?.userId === member.userId}
              aria-controls="team-access-member-detail"
              disabled={pending}
              onClick={() => { setSelectedId(member.userId); setAdding(false); setError(""); }}
            >
              <Avatar name={member.displayName} />
              <span className="min-w-0">
                <strong>{member.displayName}{member.userId === currentUserId && <small>{" (sen)"}</small>}</strong>
                <small>{accessLabels[member.role === "viewer" ? "viewer" : "member"]}{waiting && <span className="team-access-waiting"> · {vault.vaultConfigured ? "Anahtar bekliyor" : "Kasa kurulumu bekliyor"}</span>}</small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
          );
        })}
        {project.members.length === 0 && <p className="team-access-section team-access-muted">Bu projede henüz üye yok.</p>}
      </section>

      <section className="team-access-panel" id="team-access-member-detail" aria-label="Üye erişim ayrıntıları" aria-busy={pending}>
        {error && <p className="team-access-section team-access-error" role="alert">{error}</p>}
        {adding ? (
          <>
            <header className="team-access-panel-header"><h2>Projeye üye ekle</h2></header>
            <form className="team-access-section" onSubmit={(event) => {
              event.preventDefault();
              if (pending || !newUserId) return;
              void run(async () => {
                await props.onAddMember(newUserId, newRole);
                setSelectedId(newUserId);
                setAdding(false);
              });
            }}>
              <Label htmlFor="team-access-new-user">Ekip üyesi</Label>
              <Select id="team-access-new-user" required value={newUserId} disabled={pending} onChange={(event) => setNewUserId(event.target.value)}>
                <option value="">Üye seç</option>
                {availableUsers.map((user) => <option key={user.id} value={user.id}>{user.displayName} ({user.email})</option>)}
              </Select>
              <Label htmlFor="team-access-new-role">Kayıt erişimi</Label>
              <Select id="team-access-new-role" value={newRole} disabled={pending} onChange={(event) => setNewRole(event.target.value as ProjectPermission)}><PermissionOptions /></Select>
              <div className="team-access-actions">
                <Button type="submit" disabled={pending || !newUserId}>Üyeyi ekle</Button>
                <Button type="button" variant="ghost" disabled={pending} onClick={() => { setAdding(false); setError(""); }}>Vazgeç</Button>
              </div>
            </form>
          </>
        ) : selected ? (
          <MemberDetail
            key={selected.userId}
            member={selected}
            vault={vaultMembers.find((item) => item.userId === selected.userId)}
            vaultStatus={vaultStatus}
            pending={pending}
            isSelf={selected.userId === currentUserId}
            companyAdmin={selected.userId === currentUserId || adminIds.includes(selected.userId)}
            onRetryVault={onRetryVault}
            saveRole={(role) => run(() => props.onSaveRole(selected.userId, role))}
            saveProjectPermissions={(permissions) => run(() => props.onSaveProjectPermissions(selected.userId, permissions))}
            saveAccess={(access, onSaved) => run(async () => { await props.onSaveAccess(selected.userId, access); onSaved(); })}
            shareKey={(vault) => run(() => props.onShareKey(vault))}
            remove={() => run(() => props.onRemoveMember(selected.userId))}
          />
        ) : <p className="team-access-section team-access-muted">Ayrıntılarını görmek için bir üye ekle.</p>}
      </section>
    </div>
  );
}

type MemberDetailProps = {
  member: ProjectMemberOut;
  vault: ProjectVaultMemberStatus | undefined;
  vaultStatus: Props["vaultStatus"];
  pending: boolean;
  isSelf: boolean;
  companyAdmin: boolean;
  onRetryVault: () => void;
  saveRole: (role: Role) => Promise<void>;
  saveProjectPermissions: (permissions: ProjectOperationPermissions) => Promise<void>;
  saveAccess: (access: MemberEnvironmentAccess, onSaved: () => void) => Promise<void>;
  shareKey: (vault: ProjectVaultMemberStatus) => Promise<void>;
  remove: () => Promise<void>;
};

function MemberDetail({ member, vault, vaultStatus, pending, isSelf, companyAdmin, onRetryVault, saveRole, saveProjectPermissions, saveAccess, shareKey, remove }: MemberDetailProps) {
  const [roleDraft, setRoleDraft] = useState<ProjectPermission | null>(null);
  const [accessDraft, setAccessDraft] = useState<MemberEnvironmentAccess | null>(null);
  const currentAccess = member.role === "viewer" ? "viewer" : "member";
  const role = roleDraft ?? currentAccess;
  const accessRows = environments.flatMap((environment) => {
    const row = member.environmentAccess?.find((item) => item.environment === environment);
    return row ? [row] : [];
  });

  return (
    <>
      <header className="team-access-panel-header">
        <div className="team-access-identity"><Avatar name={member.displayName} /><div><h2>{member.displayName}</h2><p className="team-access-muted">{member.email}</p></div></div>
      </header>
      <div className="team-access-section">
        <h3>Kasa erişimi</h3>
        {vaultStatus === "loading" ? <p className="team-access-muted" role="status">Kasa durumu yükleniyor…</p>
          : vaultStatus === "error" ? <div className="team-access-actions"><p className="team-access-muted">Kasa durumu alınamadı.</p><Button size="sm" variant="outline" onClick={onRetryVault}>Yenile</Button></div>
          : vault?.hasProjectKey ? <Badge variant="success" className="w-fit">Anahtar paylaşıldı</Badge>
          : vault ? (
            <div className="team-access-notice">
              <strong>{vault.vaultConfigured ? "Proje anahtarı bekliyor" : "Kasa kurulumu bekliyor"}</strong>
              <p>{vault.vaultConfigured ? (isSelf ? "Bu proje için kasa anahtarın henüz hazır değil." : "Proje anahtarını paylaştığında üye izinli olduğu kayıtları açabilir.") : "Üye kendi kasasını kurduğunda proje anahtarını paylaşabilirsin."}</p>
              {vault.publicKey && !isSelf && <Button size="sm" variant="outline" className="w-fit" disabled={pending} onClick={() => void shareKey(vault)}><KeyRound />Anahtarı paylaş</Button>}
            </div>
          ) : <p className="team-access-muted">Bu üye için kasa durumu henüz alınmadı.</p>}
      </div>

      {!companyAdmin && member.canEditProject !== undefined && member.canTrashProject !== undefined && (
        <form className="team-access-section" onSubmit={event => {
          event.preventDefault();
          if (!pending) void saveProjectPermissions(readProjectOperations(new FormData(event.currentTarget)));
        }}>
          <ProjectOperationFields permissions={member} disabled={pending} />
          <Button type="submit" variant="outline" size="sm" className="w-fit" disabled={pending}>Proje izinlerini kaydet</Button>
        </form>
      )}

      <form className="team-access-section" onSubmit={(event) => {
        event.preventDefault();
        if (!pending && role !== currentAccess) void saveRole(role);
      }}>
        <div className="team-access-field-row">
          <div className="team-access-field">
            <Label htmlFor="team-access-role">Kayıt erişimi</Label>
            <Select id="team-access-role" value={role} disabled={pending} onChange={(event) => setRoleDraft(event.target.value as ProjectPermission)}><PermissionOptions /></Select>
          </div>
          <Button type="submit" variant="outline" disabled={pending || role === currentAccess}>Erişimi kaydet</Button>
        </div>
        <p className="team-access-muted">{roleDescriptions[role]}</p>
      </form>

      <div className="team-access-section">
        <h3>Ortam izinleri</h3>
        {member.environmentAccess === undefined ? (
          <p className="team-access-muted">Üyenin kayıtlı ortam izinleri alınamadı.</p>
        ) : accessRows.length === 0 ? (
          <p className="team-access-muted">Bu projede ortam bulunmuyor.</p>
        ) : (
          <table className="team-access-permissions">
            <thead><tr><th scope="col">Ortam</th><th scope="col">Okuma</th><th scope="col">Dışa aktarma</th><th scope="col"><span className="sr-only">İşlemler</span></th></tr></thead>
            <tbody>
              {accessRows.map((access) => (
                <tr key={access.environment}>
                  <th scope="row">{environmentLabels[access.environment]}</th>
                  <td>{access.environment === "prod" ? (access.canRead ? "Açık" : "Kapalı") : "Üyelikle"}</td>
                  <td>{access.canExport ? "Açık" : "Kapalı"}</td>
                  <td><Button size="sm" variant="ghost" disabled={pending} aria-label={`${environmentLabels[access.environment]} iznini düzenle`} aria-expanded={accessDraft?.environment === access.environment} onClick={() => setAccessDraft(access)}>Düzenle</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {accessRows.some((access) => !access.canRead && access.canExport) && <p className="team-access-muted">Dışa aktarmak için okuma izni de gerekir.</p>}
        {accessDraft && (
          <form className="team-access-editor" onSubmit={(event) => {
            event.preventDefault();
            if (!pending) void saveAccess(accessDraft, () => setAccessDraft(null));
          }}>
            <h3>{environmentLabels[accessDraft.environment]} izni</h3>
            {accessDraft.environment === "prod" ? (
              <label className="team-access-check"><input type="checkbox" checked={accessDraft.canRead} disabled={pending} onChange={(event) => setAccessDraft({ ...accessDraft, canRead: event.target.checked })} />Kayıtları oku</label>
            ) : <p className="team-access-muted">Okuma izni proje üyeliğinden gelir.</p>}
            <label className="team-access-check"><input type="checkbox" checked={accessDraft.canExport} disabled={pending} onChange={(event) => setAccessDraft({ ...accessDraft, canExport: event.target.checked })} />Dışa aktar</label>
            <div className="team-access-actions">
              <Button type="submit" size="sm" disabled={pending}>İzni kaydet</Button>
              <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setAccessDraft(null)}>Vazgeç</Button>
            </div>
          </form>
        )}
      </div>
      <footer className="team-access-section"><Button variant="ghost" size="sm" className="w-fit text-[var(--destructive-text)]" disabled={pending} onClick={() => void remove()}>Projeden çıkar</Button></footer>
    </>
  );
}
