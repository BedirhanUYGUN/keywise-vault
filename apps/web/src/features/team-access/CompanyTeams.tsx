import { useEffect, useState, type FormEvent } from "react";
import { ChevronRight, FolderKey, Mail, Plus, Users } from "lucide-react";
import { createTeam, fetchTeams, removeTeam, renameTeam, sendTeamInvite, updatePersonTeams,
  updateTeamGrant, updateTeamMembers, type Team, type TeamDirectory, type TeamEnvironmentGrant } from "@core/api/teamsApi";
import { fetchProjectVaultMembers, saveProjectVaultKey } from "@core/api/vaultApi";
import { assertVaultGeneration, getVaultGeneration } from "@core/crypto/vaultLifecycle";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { wrapProjectVaultKey } from "@core/crypto/vaultIdentity";
import type { Environment, ProjectDetail } from "@core/types";
import { Badge } from "@core/ui/Badge";
import { useAppUi } from "@core/ui/AppUiContext";
import { Button } from "@core/ui/Button";
import { Input } from "@core/ui/Input";
import { Select } from "@core/ui/Select";
import { Spinner } from "@core/ui/Spinner";
import { UnlockPromptModal } from "@core/vault/UnlockPromptModal";
import { useVaultUnlockPrompt } from "@core/vault/useVaultUnlockPrompt";
import { ProjectOperationFields, projectOperationLabels, readProjectOperations } from "./ProjectOperationFields";
import { TeamVaultAccessPanel } from "./TeamVaultAccessPanel";

export type TeamView = "teams" | "people" | "access";
const environments = { local: "Yerel", dev: "Geliştirme", prod: "Üretim" } as const;
const environmentKeys = Object.keys(environments) as Environment[];
const levelLabel = { read: "Kullanabilir", edit: "Düzenleyebilir" };

function grantLabel(grant: TeamEnvironmentGrant) {
  return [environments[grant.environment], levelLabel[grant.level], grant.canExport && "Dışa aktarabilir"].filter(Boolean).join(" · ");
}

function teamProjectOperations(team: Team, projectId: string) {
  return team.projectPermissions?.find(item => item.projectId === projectId);
}

function hasProjectAssignment(team: Team, projectId: string) {
  return team.grants.some(grant => grant.projectId === projectId) || Boolean(teamProjectOperations(team, projectId));
}

function PeopleAccess({ directory, personId, directProjects, onEdit, disabled }: {
  directory: TeamDirectory; personId: string; directProjects: ProjectDetail[]; onEdit: () => void; disabled: boolean;
}) {
  const person = directory.people.find(item => item.id === personId);
  if (!person) return <p className="team-access-section team-access-muted">Şirkette henüz üye yok.</p>;
  const teams = directory.teams.filter(team => team.memberIds.includes(personId));
  const rows = directory.projects.flatMap(project => {
    const direct = directProjects.find(item => item.id === project.id)?.members.find(member => member.userId === personId);
    const grants = environmentKeys.flatMap(environment => {
      if (person.companyRole === "admin") return [{ environment, level: "edit" as const, canExport: true, sources: ["Yönetici rolü"] }];
      const sources = teams.flatMap(team => team.grants
        .filter(grant => grant.projectId === project.id && grant.environment === environment)
        .map(grant => ({ ...grant, source: team.name })));
      const access = direct?.environmentAccess?.find(item => item.environment === environment && item.canRead);
      if (access) sources.push({ projectId: project.id, environment, level: direct?.role === "viewer" ? "read" : "edit", canExport: access.canExport, source: "Doğrudan" });
      if (sources.length === 0) return [];
      return [{
        environment, level: sources.some(source => source.level === "edit") ? "edit" as const : "read" as const,
        canExport: sources.some(source => source.canExport), sources: sources.map(source => source.source),
      }];
    });
    const teamOperations = teams.map(team => teamProjectOperations(team, project.id));
    const isAdmin = person.companyRole === "admin";
    const operations = projectOperationLabels({
      canEditProject: isAdmin || direct?.canEditProject || teamOperations.some(item => item?.canEditProject),
      canTrashProject: isAdmin || direct?.canTrashProject || teamOperations.some(item => item?.canTrashProject),
    });
    return grants.length || operations.length ? [{ project, grants, operations }] : [];
  });
  return <>
    <div className="team-access-panel-header"><div><h2>{person.name}</h2><p className="team-access-muted">{person.email}</p></div><Badge>{person.companyRole === "admin" ? "Yönetici" : "Üye"}</Badge></div>
    <section className="team-access-section">
      <div className="company-team-line"><h3>Ekip üyelikleri</h3><Button size="sm" variant="outline" disabled={disabled || directory.teams.length === 0} onClick={onEdit}>Ekipleri düzenle</Button></div>
      <p>{teams.map(team => team.name).join(", ") || "Ekip üyeliği yok."}</p>
    </section>
    <section className="team-access-section"><h3>Proje erişimi</h3>
      {rows.length === 0 && <p className="team-access-muted">Atanmış proje erişimi yok.</p>}
      {rows.map(({ project, grants, operations }) => <div key={project.id} className="company-team-project"><strong>{project.name}</strong>
        {operations.map(operation => <p key={operation}>{operation}</p>)}
        {grants.map(grant => <div key={grant.environment} className="company-team-line"><span>{grantLabel(grant)}</span><small>{grant.sources.join(" · ")}</small></div>)}
      </div>)}
    </section>
  </>;
}

export function CompanyTeams({ view, onViewChange, userId, directProjects }: {
  view: TeamView; onViewChange: (view: TeamView) => void; userId: string; directProjects: ProjectDetail[];
}) {
  const { confirm } = useAppUi();
  const [directory, setDirectory] = useState<TeamDirectory>();
  const [teamId, setTeamId] = useState("");
  const [personId, setPersonId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [editor, setEditor] = useState<"create" | "members" | "grant" | "invite" | "rename" | "person-teams" | null>(null);
  const [name, setName] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [personTeamIds, setPersonTeamIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const unlock = useVaultUnlockPrompt();
  const team = directory?.teams.find(item => item.id === teamId) ?? directory?.teams[0];
  const project = directory?.projects.find(item => item.id === projectId) ?? directory?.projects[0];
  const person = directory?.people.find(item => item.id === personId) ?? directory?.people[0];
  useEffect(() => {
    let active = true;
    void fetchTeams().then(data => { if (active) setDirectory(data); })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : "Ekipler yüklenemedi."); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    setEditor(current => {
      if (view === "people") return current === "person-teams" ? current : null;
      if (view === "access") return current === "grant" ? current : null;
      return current === "grant" || current === "person-teams" ? null : current;
    });
  }, [view]);

  async function shareProjectKey(projectId: string, recipientId: string, publicKey: JsonWebKey) {
    const generation = getVaultGeneration();
    const key = await getProjectVaultKey({ projectId, userId, allowCreate: true }, unlock.request);
    const encryptedProjectKey = await wrapProjectVaultKey(key, publicKey);
    assertVaultGeneration(generation);
    await saveProjectVaultKey({ projectId, userId: recipientId, encryptedProjectKey,
      recipientPublicKey: publicKey, onlyIfMissing: true });
  }

  async function shareKeys(selected: Team, projects: string[]) {
    let pending = false;
    for (const id of new Set(projects)) {
      const members = (await fetchProjectVaultMembers(id))
        .filter(member => member.userId !== userId && selected.memberIds.includes(member.userId) && !member.hasProjectKey);
      for (const member of members) {
        if (member.publicKey) await shareProjectKey(id, member.userId, member.publicKey);
        else pending = true;
      }
    }
    return pending;
  }

  async function shareWithMember(projectId: string, recipientId: string) {
    const recipient = (await fetchProjectVaultMembers(projectId)).find(item => item.userId === recipientId);
    if (recipient?.hasProjectKey) return;
    if (!recipient?.publicKey) throw new Error("Üye henüz paylaşım için hazır değil. Kasa durumunu kontrol edin.");
    await shareProjectKey(projectId, recipientId, recipient.publicKey);
  }

  async function run(write: () => Promise<{ selectedId?: string; projects?: string[] }>, message: string) {
    setBusy(true); setError(""); setStatus("");
    try {
      const result = await write();
      const refreshed = await fetchTeams();
      setDirectory(refreshed); setEditor(null); setStatus(message);
      if (result.selectedId) setTeamId(result.selectedId);
      const updated = refreshed.teams.find(item => item.id === result.selectedId);
      if (updated && result.projects?.length) {
        try {
          if (await shareKeys(updated, result.projects)) setStatus(`${message} Bazı üyelerin kasa kurulumu bekleniyor.`);
        } catch (err) {
          setError(`Kasa anahtarı paylaşımı tamamlanamadı. ${err instanceof Error ? err.message : "Tekrar dene."}`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "İşlem tamamlanamadı.");
    } finally { setBusy(false); }
  }

  function saveMembers(event: FormEvent) {
    event.preventDefault();
    if (editor === "create") {
      void run(async () => ({ selectedId: (await createTeam(name.trim(), memberIds)).id }), "Ekip oluşturuldu.");
    } else if (team) {
      void run(async () => {
        await updateTeamMembers(team.id, memberIds);
        return { selectedId: team.id, projects: team.grants.map(grant => grant.projectId) };
      }, "Ekip üyeleri güncellendi.");
    }
  }

  function saveTeamName(event: FormEvent) {
    event.preventDefault();
    if (!team) return;
    void run(async () => { await renameTeam(team.id, name.trim()); return { selectedId: team.id }; }, "Ekip adı güncellendi.");
  }

  function savePersonTeams(event: FormEvent) {
    event.preventDefault();
    if (!person) return;
    void run(async () => { await updatePersonTeams(person.id, personTeamIds); return {}; }, "Kişinin ekip üyelikleri güncellendi.");
  }

  async function deleteSelectedTeam() {
    if (!team) return;
    const approved = await confirm({
      title: `${team.name} ekibi kaldırılsın mı?`,
      message: "Bu ekipten gelen proje izinleri ve bekleyen davetler kaldırılır. Üyelerin doğrudan veya başka ekiplerden aldığı izinler devam eder.",
      confirmLabel: "Ekibi kaldır", variant: "danger",
    });
    if (approved) await run(async () => { await removeTeam(team.id); return {}; }, "Ekip kaldırıldı.");
  }

  function saveGrant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!team || !project) return;
    const form = new FormData(event.currentTarget);
    const grants = environmentKeys.flatMap(environment => {
      const level = form.get(environment);
      return level === "read" || level === "edit"
        ? [{ environment, level, canExport: form.has(`${environment}-export`) }] as TeamEnvironmentGrant[]
        : [];
    });
    const environmentsChanged = environmentKeys.some(environment => {
      const previous = team.grants.find(grant => grant.projectId === project.id && grant.environment === environment);
      const next = grants.find(grant => grant.environment === environment);
      return previous?.level !== next?.level || previous?.canExport !== next?.canExport;
    });
    void run(async () => {
      const operations = team.projectPermissions === undefined ? undefined : readProjectOperations(form);
      await updateTeamGrant(team.id, project.id, grants, operations);
      return { selectedId: team.id, projects: environmentsChanged && grants.length ? [project.id] : [] };
    }, "Proje erişimi kaydedildi.");
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!team) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await sendTeamInvite(team.id, email);
      setEditor(null);
      setStatus(`${result.email} adresi için ekip daveti hazırlandı.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Davet hazırlanamadı.");
    } finally {
      setBusy(false);
    }
  }

  if (!directory) return error ? <p role="alert" className="team-access-error">{error}</p> : <Spinner text="Ekipler yükleniyor…" />;
  const entries = view === "people" ? directory.people : view === "access" ? directory.projects : directory.teams;
  const selected = view === "people" ? person : view === "access" ? project : team;
  const teamProjects = team ? directory.projects.filter(item => hasProjectAssignment(team, item.id)) : [];
  const actions = (label: string) => <div className="team-access-actions">
    <Button type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : label}</Button>
    <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditor(null)}>Vazgeç</Button>
  </div>;
  return <>
    {status && <p role="status" className="team-access-section">{status}</p>}
    {error && <p role="alert" className="team-access-error">{error}</p>}
    <div className="team-access-columns company-team-directory">
      <section className="team-access-panel" aria-label="Liste">
        <div className="team-access-panel-header">
          <h2>{view === "people" ? "Kişiler" : view === "access" ? "Projeler" : "Ekipler"}</h2>
          {view === "teams" && <Button size="sm" disabled={busy} onClick={() => { setName(""); setMemberIds([]); setEditor("create"); }}><Plus aria-hidden="true" />Yeni ekip</Button>}
        </div>
        {entries.map(entry => <button key={entry.id} type="button" disabled={busy} aria-pressed={selected?.id === entry.id} className="team-access-member" onClick={() => {
          if (view === "people") setPersonId(entry.id);
          else if (view === "access") setProjectId(entry.id);
          else setTeamId(entry.id);
          setEditor(null); setStatus(""); setError("");
        }}><span className="team-access-avatar">{view === "access" ? <FolderKey aria-hidden="true" size={16} /> : <Users aria-hidden="true" size={16} />}</span><span><strong>{entry.name}</strong>{"email" in entry && <small className="team-access-muted">{entry.email}</small>}</span><ChevronRight aria-hidden="true" /></button>)}
        {!entries.length && <p className="team-access-section team-access-muted">Henüz {view === "teams" ? "ekip" : view === "access" ? "proje" : "kişi"} yok.</p>}
      </section>

      <section className="team-access-panel" aria-label="Erişim ayrıntıları">
        {view === "people" && editor !== "person-teams" && <PeopleAccess directory={directory} personId={person?.id ?? ""} directProjects={directProjects} disabled={busy}
          onEdit={() => {
            setPersonTeamIds(directory.teams.filter(item => person && item.memberIds.includes(person.id)).map(item => item.id));
            setEditor("person-teams");
          }} />}
        {view === "people" && editor === "person-teams" && person && <form className="team-access-section company-team-form" onSubmit={savePersonTeams}>
          <h2>{person.name} ekip üyelikleri</h2>
          <fieldset className="company-team-checks"><legend>Ekipler</legend>
            {directory.teams.map(item => <label key={item.id}><input type="checkbox" checked={personTeamIds.includes(item.id)}
              disabled={busy || (!person.isActive && !item.memberIds.includes(person.id))} onChange={event => setPersonTeamIds(previous =>
                event.target.checked ? [...previous, item.id] : previous.filter(id => id !== item.id)
              )} />{item.name}</label>)}
          </fieldset>
          {actions("Ekip üyeliklerini kaydet")}
        </form>}
        {view === "teams" && (editor === "create" || editor === "members") && <form className="team-access-section company-team-form" onSubmit={saveMembers}>
          <h2>{editor === "create" ? "Yeni ekip" : `${team?.name} üyeleri`}</h2>
          {editor === "create" && <label>Ekip adı<Input required maxLength={80} value={name} onChange={event => setName(event.target.value)} /></label>}
          <fieldset className="company-team-checks"><legend>Ekip üyeleri</legend>
            {directory.people.map(item => <label key={item.id}><input type="checkbox" checked={memberIds.includes(item.id)}
              disabled={busy || (!item.isActive && !memberIds.includes(item.id))} onChange={event => setMemberIds(previous =>
                event.target.checked ? [...previous, item.id] : previous.filter(id => id !== item.id)
              )} />{item.name}</label>)}
          </fieldset>
          {actions(editor === "create" ? "Ekibi oluştur" : "Üyeleri kaydet")}
        </form>}
        {view === "teams" && editor === "invite" && team && (
          <form className="team-access-section company-team-form" onSubmit={invite}>
            <h2>{team.name} ekibine davet et</h2>
            <label>E-posta adresi<Input name="email" type="email" autoComplete="email" required disabled={busy} /></label>
            <p className="team-access-muted">Bağlantı yalnız bu adresle kullanılabilir ve 72 saat geçerlidir.</p>
            <div className="team-access-actions">
              <Button type="submit" disabled={busy}>{busy ? "Gönderiliyor…" : "Daveti gönder"}</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditor(null)}>Vazgeç</Button>
            </div>
          </form>
        )}
        {view === "teams" && editor === "rename" && team && <form className="team-access-section company-team-form" onSubmit={saveTeamName}>
          <h2>Ekip adını değiştir</h2>
          <label>Ekip adı<Input required maxLength={80} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
          {actions("Ekip adını kaydet")}
        </form>}
        {view === "teams" && editor === null && team && <>
          <div className="team-access-panel-header"><h2>{team.name}</h2><Button size="sm" variant="outline" disabled={busy} onClick={() => { setName(team.name); setEditor("rename"); }}>Adını değiştir</Button></div>
          <section className="team-access-section">
            <div className="company-team-line">
              <h3>Ekipteki kişiler</h3>
              <div className="team-access-actions">
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setMemberIds(team.memberIds); setEditor("members"); }}>Üyeleri düzenle</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditor("invite")}><Mail aria-hidden="true" />Ekibe davet et</Button>
              </div>
            </div>
            <p>{directory.people.filter(item => team.memberIds.includes(item.id)).map(item => item.name).join(", ") || "Ekipte henüz kimse yok."}</p>
          </section>
          <section className="team-access-section"><div className="company-team-line"><h3>Atanmış projeler</h3><Button size="sm" disabled={busy || !project} onClick={() => { setTeamId(team.id); setEditor("grant"); onViewChange("access"); }}>Projeye ata</Button></div>
            {teamProjects.map(item => <div key={item.id} className="company-team-project"><strong>{item.name}</strong>
              {projectOperationLabels(teamProjectOperations(team, item.id)).map(label => <p key={label}>{label}</p>)}
              {team.grants.filter(grant => grant.projectId === item.id).map(grant => <p key={grant.environment}>{grantLabel(grant)}</p>)}
            </div>)}
            {!teamProjects.length && <p className="team-access-muted">Bu ekibe proje atanmamış.</p>}
          </section>
          {team.grants.length > 0 && <TeamVaultAccessPanel key={team.id} teamId={team.id} disabled={busy} onShare={shareWithMember} />}
          <section className="team-access-section"><Button size="sm" variant="ghost" className="w-fit text-[var(--destructive-text)]" disabled={busy} onClick={() => void deleteSelectedTeam()}>Ekibi kaldır</Button></section>
        </>}
        {view === "teams" && !team && editor !== "create" && <p className="team-access-section team-access-muted">Proje erişimini birlikte yönetmek için bir ekip oluştur.</p>}
        {view === "access" && project && <>
          <div className="team-access-panel-header"><h2>{project.name}</h2>{editor !== "grant" && <Button size="sm" disabled={!team || busy} onClick={() => setEditor("grant")}>Ekip erişimini düzenle</Button>}</div>
          {editor === "grant" && team && <form className="team-access-section company-team-form" onSubmit={saveGrant}>
            <label>Proje<Select value={project.id} disabled={busy} onChange={event => setProjectId(event.target.value)}>{directory.projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
            <label>Ekip<Select value={team.id} disabled={busy} onChange={event => setTeamId(event.target.value)}>{directory.teams.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
            {team.projectPermissions !== undefined && <ProjectOperationFields key={`${project.id}:${team.id}`} permissions={teamProjectOperations(team, project.id)} disabled={busy} />}
            <h3>Ortam izinleri</h3>
            {environmentKeys.map(environment => <EnvironmentEditor key={`${project.id}:${team.id}:${environment}`} environment={environment}
              grant={team.grants.find(item => item.projectId === project.id && item.environment === environment)} busy={busy} />)}
            {actions("Erişimi kaydet")}
          </form>}
          <section className="team-access-section"><h3>Ekip erişimleri</h3>
            {directory.teams.filter(item => hasProjectAssignment(item, project.id)).map(item => <div key={item.id} className="company-team-project">
              <div className="company-team-line"><strong>{item.name}</strong><Button variant="ghost" size="sm" disabled={busy} onClick={() => { setTeamId(item.id); setEditor("grant"); }}>Düzenle</Button></div>
              {projectOperationLabels(teamProjectOperations(item, project.id)).map(label => <p key={label}>{label}</p>)}
              {item.grants.filter(grant => grant.projectId === project.id).map(grant => <p key={grant.environment}>{grantLabel(grant)}</p>)}
            </div>)}
          </section>
          <DirectProjectAccess project={directProjects.find(item => item.id === project.id)} />
        </>}
      </section>
    </div>
    <UnlockPromptModal {...unlock.modal} />
  </>;
}

function DirectProjectAccess({ project }: { project?: ProjectDetail }) {
  return <section className="team-access-section">
    <h3>Doğrudan verilen erişimler</h3>
    {!project ? <p className="team-access-muted">Doğrudan atamalar alınamadı.</p> : project.members.length === 0 && <p className="team-access-muted">Bu projede doğrudan atama yok.</p>}
    {project?.members.map(person => <div key={person.userId} className="company-team-project">
      <div className="company-team-line"><strong>{person.displayName}</strong><small className="team-access-muted">{person.email}</small></div>
      {projectOperationLabels(person).map(label => <p key={label}>{label}</p>)}
      {person.environmentAccess?.filter(item => item.canRead).map(item => <p key={item.environment} className="team-access-muted">
        {grantLabel({ ...item, level: person.role === "viewer" ? "read" : "edit" })}
      </p>)}
    </div>)}
  </section>;
}

function EnvironmentEditor({ environment, grant, busy }: { environment: Environment; grant?: TeamEnvironmentGrant; busy: boolean }) {
  const [level, setLevel] = useState(grant?.level ?? "");
  const [exportAllowed, setExportAllowed] = useState(grant?.canExport ?? false);
  const label = environments[environment];
  return <fieldset className="company-team-environment">
    <legend>{label}</legend>
    <Select name={environment} aria-label={`${label} erişimi`} value={level} disabled={busy}
      onChange={event => { setLevel(event.target.value as typeof level); if (!event.target.value) setExportAllowed(false); }}>
      <option value="">Erişim yok</option><option value="read">Kullanabilir</option><option value="edit">Düzenleyebilir</option>
    </Select>
    <label><input type="checkbox" aria-label={`${label} dışa aktarma`} name={`${environment}-export`} disabled={!level || busy}
      checked={exportAllowed} onChange={event => setExportAllowed(event.target.checked)} />Dışa aktarma</label>
  </fieldset>;
}
