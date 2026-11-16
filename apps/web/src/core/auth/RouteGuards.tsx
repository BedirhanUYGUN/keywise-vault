import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { BootSplash } from "../ui/BootSplash";

export function RequireCompanyAdmin() {
  const { user, initializing } = useAuth();
  if (initializing && !user) return <BootSplash />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.accountType !== "company" || user.companyRole !== "admin") return <Navigate to="/projects" replace />;
  return <Outlet />;
}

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
