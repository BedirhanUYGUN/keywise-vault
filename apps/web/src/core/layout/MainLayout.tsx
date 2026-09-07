import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useProjectData } from "../projects/ProjectDataContext";
import { Modal } from "../ui/Modal";
import { CommandPalette } from "../palette/CommandPalette";
import { cn } from "../ui/cn";
import {
  FolderKey,
  Lock,
  Plus,
  Search,
  LockOpen,
  LogOut,
  Menu,
  X,
  Keyboard,
  ChevronRight,
  Moon,
  Sun,
} from "lucide-react";
import { managesAnyProject } from "../types";
import { isCompanyAccount, visibleNavItemsFor } from "./navItems";

const pageTitles: Record<string, string> = {
  "/": "Anahtarlar",
  "/projects": "Projeler",
  "/team-access": "Ekip & Erişim",
  "/organizations": "Ekip & Erişim",
  "/search": "Arama",
  "/activity": "Geçmişim",
  "/settings": "Ayarlar",
  "/users": "Kullanıcılar",
  "/project-manage": "Ekip & Erişim",
  "/audit": "Denetim Kaydı",
};

const brandName = "Keywise";

function useTheme() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    return (localStorage.getItem("theme") as "dark" | "light") || "dark";
  });

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  const toggle = () => setTheme((prev) => (prev === "dark" ? "light" : "dark"));

  return { theme, toggle };
}

export function MainLayout() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const { user, logout, vaultStatus, lockVaultNow } = useAuth();
  const { projects } = useProjectData();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { theme, toggle: toggleTheme } = useTheme();

  useEffect(() => {
    const pageTitle = pageTitles[pathname];
    document.title = pageTitle ? `${brandName} - ${pageTitle}` : brandName;
  }, [pathname]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Ctrl/Cmd+K: her yerden ara / hizli ekle paleti.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (event.shiftKey && event.key === "?") {
        const target = event.target as HTMLElement | null;
        const tagName = target?.tagName ?? "";
        const isTypingTarget = tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT";
        if (!isTypingTarget && !target?.isContentEditable) {
          event.preventDefault();
          setShowShortcuts((prev) => !prev);
          return;
        }
      }

    };

    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); };
  }, []);

  const breadcrumb = useMemo(() => {
    const pageTitle = pageTitles[pathname] ?? pathname;
    const parts: string[] = [pageTitle];

    if (pathname === "/" || pathname === "/projects") {
      const projectId = searchParams.get("project");
      const env = searchParams.get("env");
      if (projectId) {
        const project = projects.find((p) => p.id === projectId);
        if (project) parts.push(project.name);
      }
      if (env) parts.push(env.toUpperCase());
    }

    return parts;
  }, [pathname, searchParams, projects]);

  if (!user) return null;

  const companyAccount = isCompanyAccount(user);
  const visibleNavItems = visibleNavItemsFor(user);

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--background)]">
      <a href="#main-content" className="skip-to-content">Ana içeriğe atla</a>

      {/* Mobile menu button */}
      <button
        type="button"
        className="fixed top-3 left-3 z-50 rounded-md p-2 text-[var(--foreground)] hover:bg-[var(--accent)] lg:hidden cursor-pointer"
        onClick={() => setSidebarOpen((prev) => !prev)}
        aria-label="Menu"
      >
        {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>

      {/* Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] transition-transform duration-200 lg:static lg:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        {/* Brand */}
        <div className="flex items-center gap-3 border-b border-[var(--sidebar-border)] px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)]">
            <FolderKey className="h-4 w-4" />
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-bold">{brandName}</span>
            <span className="text-xs text-[var(--muted-foreground)]">Key Management</span>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-3">
          <div className="space-y-1">
            {visibleNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-[var(--primary)]/10 text-[var(--sidebar-active)]"
                      : "text-[var(--muted-foreground)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--foreground)]",
                  )
                }
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>

        {/* Footer */}
        <div className="border-t border-[var(--sidebar-border)] p-3">
          <div className="flex items-center justify-between">
            <div className="flex flex-col truncate">
              <span className="truncate text-sm font-medium">{user.name}</span>
              <span className="text-xs text-[var(--muted-foreground)]">
                {companyAccount ? (user.isOwner ? "SAHİP" : "ÜYE") : "Bireysel"}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleTheme}
                className="rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--foreground)] cursor-pointer"
                title={theme === "dark" ? "Açık temaya geç" : "Koyu temaya geç"}
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={lockVaultNow}
                disabled={vaultStatus !== "unlocked"}
                className="rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--foreground)] cursor-pointer disabled:cursor-default disabled:opacity-60"
                title={vaultStatus === "unlocked" ? "Vault'u kilitle" : "Vault kilitli"}
                aria-label={vaultStatus === "unlocked" ? "Vault'u kilitle" : "Vault kilitli"}
              >
                {vaultStatus === "unlocked" ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={logout}
                className="rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--destructive-text)] cursor-pointer"
                title="Oturumu kapat"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex flex-1 flex-col overflow-hidden" id="main-content">
        {/* lg altinda sol ustteki menu butonu icin yer birak (aksi halde ekmek kirintisinin uzerine biner). */}
        <header className="flex h-14 items-center justify-between border-b border-[var(--border)] pl-16 pr-6 lg:px-6">
          <div className="flex items-center gap-1 text-sm">
            {breadcrumb.map((part, index) => {
              const isLast = index === breadcrumb.length - 1;
              const isClickableRoot = index === 0 && !isLast && (pathname === "/" || pathname === "/projects") && searchParams.has("project");

              return (
                <span key={index} className="flex items-center gap-1">
                  {index > 0 && <ChevronRight className="h-3 w-3 text-[var(--muted-foreground)]" />}
                  {isClickableRoot ? (
                    <Link to="/projects" className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors">
                      {part}
                    </Link>
                  ) : (
                    <span className={isLast ? "font-medium" : "text-[var(--muted-foreground)]"}>
                      {part}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="hidden items-center gap-2 rounded-md border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] cursor-pointer sm:flex"
              onClick={() => setPaletteOpen(true)}
              title="Ara veya hızlı ekle (Ctrl+K)"
            >
              <Search className="h-4 w-4" />
              <span>Ara / ekle</span>
              <kbd className="rounded border border-[var(--border)] bg-[var(--muted)] px-1.5 text-[11px]">Ctrl K</kbd>
            </button>
            <button
              type="button"
              className="rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] cursor-pointer sm:hidden"
              onClick={() => setPaletteOpen(true)}
              title="Ara veya hızlı ekle"
              aria-label="Ara veya hızlı ekle"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="rounded-md p-1.5 text-[var(--muted-foreground)] hover:bg-[var(--accent)] hover:text-[var(--foreground)] cursor-pointer"
              onClick={() => setShowShortcuts(true)}
              title="Klavye kısayolları"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            {companyAccount && (
              !managesAnyProject(user) && !user.assignments.some((a) => a.role === "member") ? (
                <span className="rounded-full bg-warning-500/15 px-2.5 py-0.5 text-xs font-medium text-warning-500">
                  Salt okunur
                </span>
              ) : (
                <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-xs font-medium text-brand-400">
                  Düzenleme aktif
                </span>
              )
            )}
          </div>
        </header>
        <div className="flex-1 overflow-y-auto">
          <Outlet />
        </div>
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {/* Shortcuts modal */}
      <Modal open={showShortcuts} onClose={() => setShowShortcuts(false)} title="Klavye Kısayolları">
        <div className="space-y-2">
          {[
            { keys: ["Ctrl", "K"], desc: "Ara veya hızlı ekle paleti" },
            { keys: ["Enter"], desc: "Palette: değeri panoya kopyala / kaydet" },
            { keys: ["Shift", "Enter"], desc: "Palette: kaydı Projeler'de aç" },
            { keys: ["Shift", "?"], desc: "Bu pencereyi aç/kapat" },
          ].map((shortcut, i) => (
            <div key={i} className="flex items-center justify-between py-1">
              <div className="flex items-center gap-1">
                {shortcut.keys.map((key, j) => (
                  <span key={j}>
                    {j > 0 && <span className="mx-0.5 text-[var(--muted-foreground)]">+</span>}
                    <kbd className="inline-flex min-w-[1.5rem] items-center justify-center rounded border border-[var(--border)] bg-[var(--muted)] px-1.5 py-0.5 text-xs font-medium">
                      {key}
                    </kbd>
                  </span>
                ))}
              </div>
              <span className="text-sm text-[var(--muted-foreground)]">{shortcut.desc}</span>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
