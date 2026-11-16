import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import {
  RequireAuth,
  RequireCompanyAdmin,
} from "@core/auth/RouteGuards";
import type { Assignment, CompanyRole, Role } from "@core/types";

const authState: {
  isAuthenticated: boolean;
  initializing: boolean;
  role: Role | null;
  companyRole: CompanyRole;
  assignments: Assignment[];
} = {
  isAuthenticated: false,
  initializing: false,
  role: null,
  companyRole: "member",
  assignments: [],
};

vi.mock("@core/auth/AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: authState.isAuthenticated,
    initializing: authState.initializing,
    user: authState.role
      ? {
          id: "u1",
          name: "Test",
          role: authState.role,
          accountType: "company", companyRole: authState.companyRole,
          assignments: authState.assignments,
          preferences: {},
        }
      : null,
  }),
}));

describe("RouteGuards", () => {
  it("oturum kontrolu devam ederken protected route icin spinner gosterir", () => {
    authState.isAuthenticated = false;
    authState.initializing = true;
    authState.role = null;

    render(
      <MemoryRouter initialEntries={["/projects"]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/projects" element={<div>Projects</div>} />
          </Route>
          <Route path="/login" element={<div>Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText(/Oturum kontrol ediliyor/i)).toBeInTheDocument();
    expect(screen.queryByText("Login")).not.toBeInTheDocument();
  });

  it("giriş yoksa RequireAuth login sayfasina yonlendirir", () => {
    authState.isAuthenticated = false;
    authState.initializing = false;
    authState.role = null;

    render(
      <MemoryRouter initialEntries={["/projects"]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/projects" element={<div>Projects</div>} />
          </Route>
          <Route path="/login" element={<div>Login</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Login")).toBeInTheDocument();
  });

  it("org sahibi olmayan kullanici /users sayfasina giremez", () => {
    // Global rol "admin" olsa BILE: yetki kaynagi org sahipligi.
    authState.isAuthenticated = true;
    authState.initializing = false;
    authState.role = "admin";
    authState.companyRole = "member";
    authState.assignments = [];

    render(
      <MemoryRouter initialEntries={["/users"]}>
        <Routes>
          <Route element={<RequireCompanyAdmin />}>
            <Route path="/users" element={<div>Users</div>} />
          </Route>
          <Route path="/projects" element={<div>Projects</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Projects")).toBeInTheDocument();
  });

  it("org sahibi /users sayfasini gorur", () => {
    authState.isAuthenticated = true;
    authState.initializing = false;
    authState.role = "viewer";
    authState.companyRole = "admin";
    authState.assignments = [];

    render(
      <MemoryRouter initialEntries={["/users"]}>
        <Routes>
          <Route element={<RequireCompanyAdmin />}>
            <Route path="/users" element={<div>Users</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Users")).toBeInTheDocument();
  });

  it("şirket üyesi ekip sayfasına giremez", () => {
    authState.isAuthenticated = true;
    authState.initializing = false;
    authState.role = "admin";
    authState.companyRole = "member";
    authState.assignments = [{ projectId: "p1", prodAccess: false, role: "member" }];

    render(
      <MemoryRouter initialEntries={["/team-access"]}>
        <Routes>
          <Route element={<RequireCompanyAdmin />}>
            <Route path="/team-access" element={<div>Team</div>} />
          </Route>
          <Route path="/projects" element={<div>Projects</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Projects")).toBeInTheDocument();
  });

  it("şirket yöneticisi ekip sayfasını görür", () => {
    authState.isAuthenticated = true;
    authState.initializing = false;
    authState.role = "viewer";
    authState.companyRole = "admin";
    authState.assignments = [{ projectId: "p1", prodAccess: false, role: "admin" }];

    render(
      <MemoryRouter initialEntries={["/team-access"]}>
        <Routes>
          <Route element={<RequireCompanyAdmin />}>
            <Route path="/team-access" element={<div>Team</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Team")).toBeInTheDocument();
  });
});
