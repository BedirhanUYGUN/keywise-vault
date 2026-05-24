import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./AuthContext";
import type { Role } from "../types";

export function RequireAuth() {
  const { isAuthenticated, initializing } = useAuth();
  if (initializing && !isAuthenticated) {
    return (
      <div className="p-6">
        <div className="spinner-container">
          <div className="spinner" />
          <span className="spinner-text">Oturum kontrol ediliyor...</span>
        </div>
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}

export function RequireRole({ allowed }: { allowed: Role[] }) {
  const { user, initializing } = useAuth();
  if (initializing && !user) {
    return (
      <div className="p-6">
        <div className="spinner-container">
          <div className="spinner" />
          <span className="spinner-text">Oturum kontrol ediliyor...</span>
        </div>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!allowed.includes(user.role)) {
    return <Navigate to="/projects" replace />;
  }
  return <Outlet />;
}
