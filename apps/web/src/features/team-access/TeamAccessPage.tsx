import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy, ExternalLink, FolderOpen, Key, Mail, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import {
  addProjectMember,
  createServiceToken,
  createOrganizationInvite,
  sendOrganizationInviteEmail,
  createProject,
  deleteProject,
  fetchOrganizationInvites,
  fetchProjectVaultMembers,
  fetchServiceTokens,
  fetchProjectDetails,
  fetchUsers,
  revokeOrganizationInvite,
  removeProjectMember,
  revokeServiceToken,
  rotateOrganizationInvite,
  updateEnvironmentAccess,
  updateProjectMemberRole,
  updateProjectMemberPermissions,
  updateProject,
  saveProjectVaultKey,
  type ProjectVaultMemberStatus,
} from "@core/api/client";
import { useAuth } from "@core/auth/AuthContext";
import { getProjectVaultKey } from "@core/crypto/vaultSession";
import { wrapProjectVaultKey } from "@core/crypto/vaultIdentity";
import { formatDateTimeTr } from "@core/format";
import { useProjectData } from "@core/projects/ProjectDataContext";
import {
  type Invite,
  type ManagedUser,
  type MemberEnvironmentAccess,
  type ProjectDetail,
  type ProjectOperationPermissions,
  type Role,
  type ServiceTokenInfo,
} from "@core/types";
import { useAppUi } from "@core/ui/AppUiContext";
import { Badge } from "@core/ui/Badge";
import { Button } from "@core/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@core/ui/Card";
import { Input } from "@core/ui/Input";
import { Label } from "@core/ui/Label";
import { Modal } from "@core/ui/Modal";
import { Select } from "@core/ui/Select";
import { Spinner } from "@core/ui/Spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@core/ui/Tabs";
import { TeamAccessMembers } from "./TeamAccessMembers";
import { CompanyTeams, type TeamView } from "./CompanyTeams";
import "./TeamAccessPage.css";

type TeamAccessTab = "projects" | "members" | "invites" | "tokens";
const companyViews: { value: TeamView | "manage"; label: string }[] = [
  { value: "teams", label: "Ekipler" }, { value: "people", label: "Kişiler" },
  { value: "access", label: "Proje erişimi" }, { value: "manage", label: "Proje yönetimi" },
];

type VaultMembersState = {
  status: "loading" | "ready" | "error";
  rows: ProjectVaultMemberStatus[];
};

type IssuedValue = { projectId: string; value: string };

type VaultPromptState = {
  value: string;
  resolve: (value: string | null) => void;
};

function parseErrorMessage(message: string) {
  if (message.includes("Forbidden") || message.includes("403")) {
    return "Bu işlem için projede yönetici olmanız gerekiyor.";
  }
  return message;
}

function inviteStatus(invite: Invite) {
  if (!invite.isActive) return "Pasif";
  if (invite.expiresAt && Date.parse(invite.expiresAt) <= Date.now()) return "Süresi doldu";
  if (invite.maxUses > 0 && invite.usedCount >= invite.maxUses) return "Kullanıldı";
  return "Bekliyor";
}

export function TeamAccessPage() {
  const { user } = useAuth();
  const { showToast, confirm } = useAppUi();
  const { refreshProjects } = useProjectData();

  const [projects, setProjects] = useState<ProjectDetail[]>([]);
  const [companyView, setCompanyView] = useState<TeamView | "manage">("manage");
  const [allUsers, setAllUsers] = useState<ManagedUser[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ name: "", slug: "", description: "", tags: "" });

  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", description: "", tags: "" });

  const [tokensByProject, setTokensByProject] = useState<Record<string, ServiceTokenInfo[]>>({});
  const [serviceTokenName, setServiceTokenName] = useState("");
  const [issuedServiceToken, setIssuedServiceToken] = useState<IssuedValue | null>(null);
  const [activeTab, setActiveTab] = useState<TeamAccessTab>("members");
  const [invitesByProject, setInvitesByProject] = useState<Record<string, Invite[]>>({});
  const [inviteEmail, setInviteEmail] = useState("");
  const [emailExpiry, setEmailExpiry] = useState(72);
  const [sendingInvite, setSendingInvite] = useState(false);
  const [expiresInHours, setExpiresInHours] = useState(720);
  const [maxUses, setMaxUses] = useState(0);
  const [issuedInviteCode, setIssuedInviteCode] = useState<IssuedValue | null>(null);
  const [vaultByProject, setVaultByProject] = useState<Record<string, VaultMembersState>>({});
  const vaultRequests = useRef(new Map<string, number>());
  const projectRequests = useRef({ generation: 0 });
  const [vaultPrompt, setVaultPrompt] = useState<VaultPromptState | null>(null);
  const userId = user?.id;
  const canLoadUsers = user?.companyRole === "admin";

  const loadData = useCallback(async (initial = false) => {
    const requests = projectRequests.current;
    const request = ++requests.generation;
    if (initial) setLoading(true);
    try {
      const [rows, users] = await Promise.all([
        fetchProjectDetails(),
        canLoadUsers ? fetchUsers() : Promise.resolve([]),
      ]);
      if (request !== requests.generation) return;
      setProjects(rows);
      setAllUsers(users);
      setSelectedId((prev) => {
        if (prev && rows.some((project) => project.id === prev)) return prev;
        return rows[0]?.id ?? null;
      });
    } catch (error) {
      if (request === requests.generation) {
        setErrorMessage(error instanceof Error ? parseErrorMessage(error.message) : "Projeler yüklenemedi.");
      }
    } finally {
      if (request === requests.generation) setLoading(false);
    }
  }, [canLoadUsers]);

  useEffect(() => {
    if (!userId) return;
    const requests = projectRequests.current;
    void loadData(true);
    return () => { requests.generation++; };
  }, [userId, loadData]);

  const selected = projects.find((p) => p.id === selectedId) ?? null;
  const projectId = selected?.id;
  const projectSlug = selected?.slug;
  const serviceTokens = projectId ? tokensByProject[projectId] ?? [] : [];
  const invites = projectId ? invitesByProject[projectId] : undefined;
  const vault = projectId ? vaultByProject[projectId] : undefined;
  const latestServiceToken = issuedServiceToken?.projectId === projectId ? issuedServiceToken?.value : null;
  const latestInviteCode = issuedInviteCode?.projectId === projectId ? issuedInviteCode?.value : null;

  const loadVaultMembers = useCallback(async (id: string) => {
    const request = (vaultRequests.current.get(id) ?? 0) + 1;
    vaultRequests.current.set(id, request);
    setVaultByProject((current) => ({ ...current, [id]: { status: "loading", rows: [] } }));
    try {
      const rows = await fetchProjectVaultMembers(id);
      if (vaultRequests.current.get(id) === request) {
        setVaultByProject((current) => ({ ...current, [id]: { status: "ready", rows } }));
      }
    } catch {
      if (vaultRequests.current.get(id) === request) {
        setVaultByProject((current) => ({ ...current, [id]: { status: "error", rows: [] } }));
      }
    }
  }, []);

  useEffect(() => {
    if (!projectId || !projectSlug) return;
    let ignore = false;
    void fetchServiceTokens(projectId)
      .then((rows) => { if (!ignore) setTokensByProject((current) => ({ ...current, [projectId]: rows })); })
      .catch((error: Error) => { if (!ignore) setErrorMessage(parseErrorMessage(error.message)); });
    void fetchOrganizationInvites(projectSlug)
      .then((rows) => { if (!ignore) setInvitesByProject((current) => ({ ...current, [projectId]: rows })); })
      .catch((error: Error) => { if (!ignore) setErrorMessage(parseErrorMessage(error.message)); });
    void loadVaultMembers(projectId);
    return () => { ignore = true; };
  }, [projectId, projectSlug, loadVaultMembers]);

  const requestVaultPassword = () =>
    new Promise<string | null>((resolve) => {
      setVaultPrompt({ value: "", resolve });
    });

  const closeVaultPrompt = () => {
    vaultPrompt?.resolve(null);
    setVaultPrompt(null);
  };

  const submitVaultPrompt = () => {
    if (!vaultPrompt) return;
    vaultPrompt.resolve(vaultPrompt.value);
    setVaultPrompt(null);
  };

  const handleCreate = async () => {
    if (!createForm.name.trim() || !createForm.slug.trim()) {
      setErrorMessage("Proje adı ve slug zorunludur.");
      return;
    }
    try {
      setErrorMessage("");
      await createProject({
        name: createForm.name.trim(),
        slug: createForm.slug.trim().toLowerCase().replace(/\s+/g, "-"),
        description: createForm.description.trim(),
        tags: createForm.tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      setShowCreate(false);
      setCreateForm({ name: "", slug: "", description: "", tags: "" });
      showToast("Proje oluşturuldu", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleUpdate = async () => {
    if (!selected) return;
    try {
      setErrorMessage("");
      await updateProject({
        projectId: selected.id,
        name: editForm.name.trim() || undefined,
        description: editForm.description.trim(),
        tags: editForm.tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      setEditMode(false);
      showToast("Proje güncellendi", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleDelete = async () => {
    if (!selected) return;
    const confirmed = await confirm({
      title: "Proje Çöp Kutusu’na taşınsın mı?",
      message: `“${selected.name}” ve içindeki kayıtlar aktif listelerden kaldırılır. Çöp Kutusu’ndan geri yükleyebilir veya kalıcı silebilirsin.`,
      confirmLabel: "Çöp Kutusu’na taşı",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      setErrorMessage("");
      await deleteProject(selected.id);
      setSelectedId(null);
      showToast("Proje Çöp Kutusu’na taşındı.", "success");
      await loadData();
      await refreshProjects();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  function updateProjectMembers(id: string, update: (members: ProjectDetail["members"]) => ProjectDetail["members"]) {
    setProjects((current) => current.map((project) => project.id === id ? { ...project, members: update(project.members) } : project));
  }

  const handleAddMember = async (userId: string, role: Role) => {
    if (!selected) return;
    const added = await addProjectMember({ projectId: selected.id, userId, role });
    updateProjectMembers(selected.id, (members) => [...members.filter((member) => member.userId !== userId), added]);
    showToast("Üye eklendi. Kasa anahtarını üye ayrıntılarından paylaşabilirsin.", "info");
    await Promise.all([loadData(), loadVaultMembers(selected.id), refreshProjects()]);
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selected) return;
    const confirmed = await confirm({
      title: "Üyeyi Çıkar",
      message: "Bu üye projeden çıkarılsın mı?",
      confirmLabel: "Çıkar",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!confirmed) return;
    await removeProjectMember({ projectId: selected.id, userId });
    updateProjectMembers(selected.id, (members) => members.filter((member) => member.userId !== userId));
    showToast("Üye çıkarıldı", "success");
    await Promise.all([loadData(), loadVaultMembers(selected.id), refreshProjects()]);
  };

  const handleUpdateMemberRole = async (userId: string, role: Role) => {
    if (!selected) return;
    await updateProjectMemberRole({ projectId: selected.id, userId, role });
    updateProjectMembers(selected.id, (members) => members.map((member) => member.userId === userId ? { ...member, role } : member));
    showToast("Üye rolü güncellendi", "success");
    await Promise.all([loadData(), refreshProjects()]);
  };

  const handleSaveProjectPermissions = async (userId: string, permissions: ProjectOperationPermissions) => {
    if (!selected) return;
    await updateProjectMemberPermissions({ projectId: selected.id, userId, permissions });
    updateProjectMembers(selected.id, members => members.map(member => member.userId === userId ? { ...member, ...permissions } : member));
    showToast("Proje izinleri güncellendi", "success");
  };

  const handleSetAccess = async (userId: string, access: MemberEnvironmentAccess) => {
    if (!selected) return;
    await updateEnvironmentAccess({ projectId: selected.id, userId, ...access });
    updateProjectMembers(selected.id, (members) => members.map((member) => member.userId === userId ? {
      ...member,
      environmentAccess: member.environmentAccess?.map((row) => row.environment === access.environment ? access : row),
    } : member));
    const revoked = !access.canRead && !access.canExport;
    showToast(revoked ? "Ortam erişimi kaldırıldı" : "Ortam izinleri güncellendi", revoked ? "warning" : "success");
    await refreshProjects();
  };

  const handleWrapProjectVaultKey = async (member: ProjectVaultMemberStatus) => {
    if (!selected || !user) return;
    if (!member.publicKey) throw new Error("Üye önce kendi kasasını kurmalı.");
    const projectKey = await getProjectVaultKey({
      projectId: selected.id,
      userId: user.id,
      allowCreate: false,
    }, requestVaultPassword);
    const encryptedProjectKey = await wrapProjectVaultKey(projectKey, member.publicKey);
    await saveProjectVaultKey({ projectId: selected.id, userId: member.userId, encryptedProjectKey });
    showToast("Proje anahtarı paylaşıldı", "success");
    await Promise.all([loadVaultMembers(selected.id), refreshProjects()]);
  };

  const handleCreateServiceToken = async () => {
    if (!selected || !serviceTokenName.trim()) return;
    try {
      setErrorMessage("");
      const created = await createServiceToken({ projectId: selected.id, name: serviceTokenName.trim() });
      setIssuedServiceToken({ projectId: selected.id, value: created.token });
      setServiceTokenName("");
      showToast("Servis token oluşturuldu", "success");
      // Liste yenilemesini AYRI ele al: token "yalnizca bir kez" gosterilir;
      // bir refresh hatasi token panelini bir hata banner'iyla ortup
      // kullanicinin tek kopyasini kaybetmesine yol acmamali.
      try {
        const rows = await fetchServiceTokens(selected.id);
        setTokensByProject((current) => ({ ...current, [selected.id]: rows }));
      } catch {
        // Token olusturuldu ve gosteriliyor; liste yenileme hatasi yutulur.
      }
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleRevokeServiceToken = async (tokenId: string) => {
    if (!selected) return;
    const confirmed = await confirm({
      title: "Servis Tokenını İptal Et",
      message: "Bu token artık CI/CD veya script erişimi için kullanılamayacak.",
      confirmLabel: "İptal Et",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      await revokeServiceToken({ projectId: selected.id, tokenId });
      showToast("Servis tokenı iptal edildi", "success");
      const rows = await fetchServiceTokens(selected.id);
      setTokensByProject((current) => ({ ...current, [selected.id]: rows }));
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const refreshInvites = async () => {
    if (!selected) return;
    const rows = await fetchOrganizationInvites(selected.slug);
    setInvitesByProject((current) => ({ ...current, [selected.id]: rows }));
  };

  // Davet ayarlarini dogrula: bos/gecersiz girdi sessizce 1 saat / 0 kullanima
  // dusmek yerine net bir mesajla reddedilir.
  const validateInviteSettings = (): boolean => {
    if (!Number.isInteger(expiresInHours) || expiresInHours < 1 || expiresInHours > 8760) {
      setErrorMessage("Geçerlilik süresi 1 ile 8760 saat arasında olmalı.");
      return false;
    }
    if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 10000) {
      setErrorMessage("Kullanım sınırı 0 ile 10000 arasında olmalı.");
      return false;
    }
    return true;
  };

  const handleCreateInvite = async () => {
    if (!selected) return;
    setErrorMessage("");
    if (!validateInviteSettings()) return;
    try {
      const created = await createOrganizationInvite({ projectId: selected.slug, expiresInHours, maxUses });
      setIssuedInviteCode({ projectId: selected.id, value: created.code });
      showToast("Yeni davet anahtarı oluşturuldu", "success");
      await refreshInvites();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleRotateInvite = async () => {
    if (!selected) return;
    setErrorMessage("");
    if (!validateInviteSettings()) return;
    try {
      const created = await rotateOrganizationInvite({ projectId: selected.slug, expiresInHours, maxUses });
      setIssuedInviteCode({ projectId: selected.id, value: created.code });
      showToast("Aktif davet anahtarı yenilendi", "success");
      await refreshInvites();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const handleSendInviteEmail = async () => {
    if (!selected || !inviteEmail.trim()) return;
    setSendingInvite(true);
    try {
      setErrorMessage("");
      const sonuc = await sendOrganizationInviteEmail({
        projectId: selected.slug,
        email: inviteEmail.trim(),
        expiresInHours: emailExpiry,
      });
      setInviteEmail("");
      showToast(`Davet ${sonuc.email} adresine gönderildi`, "success");
      // Liste yenilemesi basarisiz olsa bile davet gonderildi; hata bastirilmaz
      // ama gonderim bilgisini de gizlemesin.
      try {
        await refreshInvites();
      } catch {
        // Liste yenilenemedi; davet yine de gonderildi.
      }
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!selected) return;
    const approved = await confirm({
      title: "Daveti İptal Et",
      message: "Bu davet anahtarı pasif edilsin mi?",
      confirmLabel: "Pasif Et",
      cancelLabel: "Vazgeç",
      variant: "danger",
    });
    if (!approved) return;

    try {
      setErrorMessage("");
      await revokeOrganizationInvite({ projectId: selected.slug, inviteId });
      showToast("Davet anahtarı pasif edildi", "success");
      await refreshInvites();
    } catch (error) {
      if (error instanceof Error) setErrorMessage(parseErrorMessage(error.message));
    }
  };

  const copyLatestInviteCode = async () => {
    if (!latestInviteCode) return;
    try {
      await navigator.clipboard.writeText(latestInviteCode);
      showToast("Davet anahtarı panoya kopyalandı", "success");
    } catch {
      showToast("Kopyalama başarısız oldu", "error");
    }
  };

  const copyLatestInviteLink = async () => {
    if (!latestInviteCode) return;
    const inviteLink = `${window.location.origin}/register?inviteCode=${encodeURIComponent(latestInviteCode)}`;
    try {
      await navigator.clipboard.writeText(inviteLink);
      showToast("Davet bağlantısı panoya kopyalandı", "success");
    } catch {
      showToast("Bağlantı kopyalanamadı", "error");
    }
  };

  if (!user) return null;

  const availableUsers = selected
    ? allUsers.filter((person) => person.isActive && !selected.members.some((member) => member.userId === person.id))
    : [];
  const pendingInvites = invites?.filter((invite) => inviteStatus(invite) === "Bekliyor").length;

  return (
    <div className="team-access-page">
      <div className="team-access-heading">
        <div>
          <h1>Ekip &amp; Erişim</h1>
          <p className="team-access-muted">Projeye kimlerin eriştiğini gör, proje ve ortam izinlerini yönet.</p>
        </div>
        <Button type="button" disabled={!selected} onClick={() => { setCompanyView("manage"); setActiveTab("invites"); }}>
          <Mail aria-hidden="true" />Davet et
        </Button>
      </div>

      <div className="company-team-views" role="group" aria-label="Ekip ve erişim bölümleri">
        {companyViews.map(({ value, label }) => <Button key={value} size="sm"
          variant={companyView === value ? "secondary" : "ghost"} aria-pressed={companyView === value}
          onClick={() => setCompanyView(value)}>{label}</Button>)}
      </div>
      {companyView !== "manage"
        ? <CompanyTeams view={companyView} onViewChange={setCompanyView} userId={user.id} directProjects={projects} />
        : <>
      {errorMessage && (
        <div className="team-access-error mb-3 flex items-center gap-2" role="alert">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />{errorMessage}
        </div>
      )}

      <div className="team-access-project-bar">
        {projects.length > 0 && (
          <div className="team-access-field">
            <Label htmlFor="team-access-project">Proje</Label>
            <Select id="team-access-project" value={selectedId ?? ""} disabled={sendingInvite} onChange={(event) => {
              setSelectedId(event.target.value);
              setActiveTab("members");
              setEditMode(false);
              setInviteEmail("");
              setEmailExpiry(72);
              setServiceTokenName("");
              setErrorMessage("");
            }}>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </Select>
          </div>
        )}
        <Button type="button" variant="outline" onClick={() => { setErrorMessage(""); setShowCreate(true); }}><Plus aria-hidden="true" />Yeni proje</Button>
      </div>

      {loading && <Spinner text="Projeler yükleniyor…" />}
      {!loading && !selected && (
        <div className="team-access-panel team-access-section">
          <FolderOpen className="size-6 text-[var(--muted-foreground)]" aria-hidden="true" />
          <h2 className="font-medium">{errorMessage ? "Proje listesi alınamadı" : "Yönettiğin proje yok"}</h2>
          {errorMessage && <Button variant="outline" className="w-fit" onClick={() => { setErrorMessage(""); void loadData(true); }}>Yenile</Button>}
        </div>
      )}
      {selected && (
        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as TeamAccessTab)}>
          <TabsList className="team-access-tabs">
            <TabsTrigger value="members">Üyeler <span className="team-access-count">{selected.members.length}</span></TabsTrigger>
            <TabsTrigger value="invites">Davetler {pendingInvites !== undefined && <span className="team-access-count">{pendingInvites}</span>}</TabsTrigger>
            <TabsTrigger value="projects">Proje ayarları</TabsTrigger>
            <TabsTrigger value="tokens">Servis tokenları</TabsTrigger>
          </TabsList>

          <TabsContent value="members">
            <TeamAccessMembers
              key={selected.id}
              project={selected}
              currentUserId={user.id}
              availableUsers={availableUsers}
              adminIds={allUsers.filter(person => person.companyRole === "admin").map(person => person.id)}
              vaultStatus={vault?.status ?? "loading"}
              vaultMembers={vault?.rows ?? []}
              onRetryVault={() => void loadVaultMembers(selected.id)}
              onAddMember={handleAddMember}
              onRemoveMember={handleRemoveMember}
              onSaveRole={handleUpdateMemberRole}
              onSaveProjectPermissions={handleSaveProjectPermissions}
              onSaveAccess={handleSetAccess}
              onShareKey={handleWrapProjectVaultKey}
            />
          </TabsContent>

          <TabsContent value="invites">
            <div className="team-access-columns">
              <section className="team-access-panel" aria-labelledby="team-access-invites-list">
                <header className="team-access-panel-header"><h2 id="team-access-invites-list">Davet bağlantıları</h2></header>
                {invites === undefined && <p className="team-access-section team-access-muted" role="status">{errorMessage ? "Davet listesi alınamadı." : "Davetler yükleniyor…"}</p>}
                {invites?.length === 0 && <p className="team-access-section team-access-muted">Bu projede henüz davet yok.</p>}
                {invites?.map((invite) => {
                  const status = inviteStatus(invite);
                  return (
                    <div key={invite.id} className="team-access-section">
                      <div className="team-access-actions">
                        <Badge variant={status === "Bekliyor" ? "success" : "secondary"}>{status}</Badge>
                        <code className="text-xs text-[var(--muted-foreground)]">{invite.codePreview}</code>
                      </div>
                      <p className="team-access-muted">Bitiş: {formatDateTimeTr(invite.expiresAt, "Süresiz")}</p>
                      <p className="team-access-muted">Kullanım: {invite.usedCount}/{invite.maxUses === 0 ? "sınırsız" : invite.maxUses}</p>
                      {invite.isActive && <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => void handleRevokeInvite(invite.id)}>Daveti iptal et</Button>}
                    </div>
                  );
                })}
              </section>
              <section className="team-access-panel" aria-labelledby="team-access-email-invite">
                <header className="team-access-panel-header"><h2 id="team-access-email-invite">E-posta ile davet et</h2></header>
                <form className="team-access-section" onSubmit={(event) => { event.preventDefault(); if (!sendingInvite) void handleSendInviteEmail(); }}>
                  <div className="team-access-field">
                    <Label htmlFor="invite-email">E-posta adresi</Label>
                    <Input id="invite-email" type="email" required value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="ornek@sirket.com" />
                  </div>
                  <div className="team-access-field">
                    <Label htmlFor="invite-email-expiry">Geçerlilik</Label>
                    <Select id="invite-email-expiry" value={emailExpiry} onChange={(event) => setEmailExpiry(Number(event.target.value))}>
                      <option value={24}>24 saat</option>
                      <option value={72}>72 saat</option>
                      <option value={168}>7 gün</option>
                    </Select>
                  </div>
                  <p className="team-access-muted">Davet tek kullanımlıktır. Kişi şirkete üye olur ve {selected.name} projesinde okuma erişimi alır. Kasa anahtarını üyelikten sonra paylaşabilirsin.</p>
                  <Button type="submit" className="w-fit" disabled={!inviteEmail.trim() || sendingInvite}>
                    <Mail aria-hidden="true" />{sendingInvite ? "Gönderiliyor…" : "Daveti gönder"}
                  </Button>
                </form>
              </section>
            </div>
            <details className="team-access-advanced">
              <summary>Davet anahtarı ayarları</summary>
              <div className="team-access-panel team-access-section">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="team-access-field">
                    <Label htmlFor="invite-expires-hours">Geçerlilik (saat)</Label>
                    <Input id="invite-expires-hours" type="number" min={1} max={8760} value={Number.isNaN(expiresInHours) ? "" : expiresInHours} onChange={(event) => setExpiresInHours(event.target.valueAsNumber)} />
                  </div>
                  <div className="team-access-field">
                    <Label htmlFor="invite-max-uses">Kullanım sınırı (0 = sınırsız)</Label>
                    <Input id="invite-max-uses" type="number" min={0} max={10000} value={Number.isNaN(maxUses) ? "" : maxUses} onChange={(event) => setMaxUses(event.target.valueAsNumber)} />
                  </div>
                </div>
                <div className="team-access-actions">
                  <Button type="button" size="sm" onClick={() => void handleCreateInvite()}><Plus aria-hidden="true" />Anahtar üret</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleRotateInvite()}><RefreshCw aria-hidden="true" />Anahtar yenile</Button>
                </div>
              </div>
            </details>
            {latestInviteCode && (
              <section className="team-access-panel team-access-section mt-4" aria-label="Son üretilen davet anahtarı">
                <h3>Son üretilen davet anahtarı</h3>
                <code className="block break-all rounded bg-[var(--muted)] px-3 py-2 font-mono text-sm">{latestInviteCode}</code>
                <div className="team-access-actions">
                  <Button type="button" size="sm" variant="outline" onClick={() => void copyLatestInviteCode()}><Copy aria-hidden="true" />Kopyala</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void copyLatestInviteLink()}><ExternalLink aria-hidden="true" />Davet bağlantısını kopyala</Button>
                </div>
              </section>
            )}
          </TabsContent>

          <TabsContent value="projects">
            <section className="team-access-panel" aria-labelledby="team-access-project-settings">
              <header className="team-access-panel-header">
                <h2 id="team-access-project-settings">{selected.name}</h2>
                <div className="team-access-actions">
                  <Button type="button" size="sm" variant="outline" onClick={() => {
                    setEditForm({ name: selected.name, description: selected.description, tags: selected.tags.join(", ") });
                    setEditMode((current) => !current);
                  }}>{editMode ? "Vazgeç" : "Düzenle"}</Button>
                  <Button type="button" size="sm" variant="destructive" onClick={() => void handleDelete()}><Trash2 aria-hidden="true" />Sil</Button>
                </div>
              </header>
              <div className="team-access-section">
                <p className="team-access-muted">{selected.slug}{selected.description && " · " + selected.description}</p>
                {selected.tags.length > 0 && <div className="flex flex-wrap gap-2">{selected.tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</div>}
              </div>
              {editMode && (
                <form className="team-access-section" onSubmit={(event) => { event.preventDefault(); void handleUpdate(); }}>
                  <div className="team-access-field">
                    <Label htmlFor="team-project-name">Proje adı</Label>
                    <Input id="team-project-name" value={editForm.name} onChange={(event) => setEditForm((form) => ({ ...form, name: event.target.value }))} />
                  </div>
                  <div className="team-access-field">
                    <Label htmlFor="team-project-description">Açıklama</Label>
                    <Input id="team-project-description" value={editForm.description} onChange={(event) => setEditForm((form) => ({ ...form, description: event.target.value }))} />
                  </div>
                  <div className="team-access-field">
                    <Label htmlFor="team-project-tags">Etiketler</Label>
                    <Input id="team-project-tags" value={editForm.tags} onChange={(event) => setEditForm((form) => ({ ...form, tags: event.target.value }))} placeholder="backend, web" />
                  </div>
                  <Button type="submit" size="sm" className="w-fit"><Save aria-hidden="true" />Kaydet</Button>
                </form>
              )}
            </section>
          </TabsContent>

          <TabsContent value="tokens" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Key className="h-4 w-4" />
                  Servis tokenları
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-[var(--muted-foreground)]">
                  Build pipeline veya otomasyon araçları için proje bazlı dışa aktarım tokenı oluşturun.
                </p>

                <div className="flex gap-2">
                  <Input
                    value={serviceTokenName}
                    onChange={(e) => setServiceTokenName(e.target.value)}
                    placeholder="Örn: GitHub Actions Prod Export"
                    className="flex-1"
                  />
                  <Button
                    size="sm"
                    onClick={() => void handleCreateServiceToken()}
                    disabled={!serviceTokenName.trim()}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Token Oluştur
                  </Button>
                </div>

                {latestServiceToken && (
                  <div className="rounded-lg border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-4 space-y-2">
                    <p className="text-sm font-medium text-[var(--foreground)]">Yeni servis tokenı</p>
                    <code className="block text-xs font-mono bg-[var(--muted)] rounded px-3 py-2 break-all">
                      {latestServiceToken}
                    </code>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Bu değer yalnızca oluşturulduğunda gösterilir. Şifreli otomasyon akışı için saklayın.
                    </p>
                  </div>
                )}

                {serviceTokens.length === 0 && (
                  <p className="text-xs text-[var(--muted-foreground)]">Henüz servis tokenı oluşturulmadı.</p>
                )}

                <div className="space-y-2">
                  {serviceTokens.map((token) => (
                    <div
                      key={token.id}
                      className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--border)] px-3 py-2"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-[var(--foreground)]">{token.name}</div>
                        <div className="text-xs text-[var(--muted-foreground)] font-mono">{token.tokenPreview}</div>
                        <div className="text-xs text-[var(--muted-foreground)]">
                          Son kullanım: {formatDateTimeTr(token.lastUsedAt, "Henüz kullanılmadı")}
                        </div>
                      </div>
                      {token.revokedAt ? (
                        <Badge variant="secondary">İptal Edildi</Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => void handleRevokeServiceToken(token.id)}
                        >
                          İptal Et
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
              </TabsContent>
        </Tabs>
      )}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Yeni proje">
        <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void handleCreate(); }}>
          {errorMessage && <p role="alert" className="team-access-error">{errorMessage}</p>}
          <div className="team-access-field">
            <Label htmlFor="team-new-project-name">Proje adı</Label>
            <Input id="team-new-project-name" required placeholder="Proje Adı" value={createForm.name} onChange={(event) => setCreateForm((form) => ({ ...form, name: event.target.value }))} />
          </div>
          <div className="team-access-field">
            <Label htmlFor="team-new-project-slug">Slug</Label>
            <Input id="team-new-project-slug" required placeholder="Slug (örn. my-project)" value={createForm.slug} onChange={(event) => setCreateForm((form) => ({ ...form, slug: event.target.value }))} />
          </div>
          <div className="team-access-field">
            <Label htmlFor="team-new-project-description">Açıklama</Label>
            <Input id="team-new-project-description" value={createForm.description} onChange={(event) => setCreateForm((form) => ({ ...form, description: event.target.value }))} />
          </div>
          <div className="team-access-field">
            <Label htmlFor="team-new-project-tags">Etiketler (virgülle ayır)</Label>
            <Input id="team-new-project-tags" value={createForm.tags} onChange={(event) => setCreateForm((form) => ({ ...form, tags: event.target.value }))} />
          </div>
          <Button type="submit" className="w-fit"><Check aria-hidden="true" />Oluştur</Button>
        </form>
      </Modal>
      <Modal open={vaultPrompt !== null} onClose={closeVaultPrompt} title="Kasanın kilidini aç">
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submitVaultPrompt(); }}>
          <p className="team-access-muted">Proje anahtarını paylaşmak için kasanın kilidini aç.</p>
          <div className="team-access-field">
            <Label htmlFor="team-vault-password">Hesap şifresi</Label>
            <Input id="team-vault-password" type="password" autoComplete="current-password" autoFocus value={vaultPrompt?.value ?? ""} onChange={(event) => {
              const value = event.target.value;
              setVaultPrompt((current) => current ? { ...current, value } : current);
            }} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={closeVaultPrompt}>Vazgeç</Button>
            <Button type="submit" disabled={!vaultPrompt?.value.trim()}>Devam et</Button>
          </div>
        </form>
      </Modal>
      </>}
    </div>
  );
}
