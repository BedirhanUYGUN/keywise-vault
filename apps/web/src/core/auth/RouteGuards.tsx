import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { managesAnyProject } from "../types";
import { BootSplash } from "../ui/BootSplash";

export function RequireAuth() {
  const { isAuthenticated, initializing } = useAuth();
  if (initializing && !isAuthenticated) {
    return <BootSplash />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}

/**
 * Organizasyon sahibine ozel sayfalar (Kullanicilar, Denetim Kaydi).
 *
 * Eskiden global `admin` roluyle korunuyordu; o rol kiraci tanimadigi icin bir
 * kiracinin admin'i digerinin verisine erisebiliyordu. Artik olcut org sahipligi.
 */
export function RequireOrganizationOwner() {
  const { user, initializing } = useAuth();
  if (initializing && !user) {
    return <BootSplash />;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!user.isOwner) {
    return <Navigate to="/projects" replace />;
  }
  return <Outlet />;
}

/**
 * Ekip yonetimi: en az bir projede admin olanlar girer.
 *
 * Global rol yerine proje uyeligine bakar; sayfa zaten yalnizca yonetilebilen
 * projeleri listeler, backend de ayni kurali uygular.
 */
export function RequireProjectAdmin() {
  const { user, initializing } = useAuth();
  if (initializing && !user) {
    return <BootSplash />;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!managesAnyProject(user)) {
    return <Navigate to="/projects" replace />;
  }
  return <Outlet />;
}

export function RequireCompanyAccount() {
  const { user, initializing } = useAuth();
  if (initializing && !user) {
    return <BootSplash />;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  // Bireysel hesaplar ekip/company sayfalarina giremez; accountType eski
  // oturum payload'larinda olmayabilir, yoklugu bireysel sayilir.
  if (user.accountType !== "company") {
    return <Navigate to="/projects" replace />;
  }
  return <Outlet />;
}
