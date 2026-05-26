import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider, useAuth } from "@core/auth/AuthContext";

const mockBootstrapSession = vi.fn();
const mockFetchMe = vi.fn();
const mockLoginWithCredentials = vi.fn();
const mockLogoutSession = vi.fn();
const mockResetVaultSession = vi.fn();

vi.mock("@core/api/client", () => ({
  AUTH_UNAUTHORIZED_EVENT: "keywise:auth:unauthorized",
  bootstrapSession: (...args: unknown[]) => mockBootstrapSession(...args),
  fetchMe: (...args: unknown[]) => mockFetchMe(...args),
  loginWithCredentials: (...args: unknown[]) => mockLoginWithCredentials(...args),
  logoutSession: (...args: unknown[]) => mockLogoutSession(...args),
}));

vi.mock("@core/crypto/vaultSession", () => ({
  resetVaultSession: () => mockResetVaultSession(),
}));

function LogoutConsumer() {
  const { isAuthenticated, logout } = useAuth();
  return (
    <div>
      <span data-testid="auth">{isAuthenticated ? "yes" : "no"}</span>
      <button onClick={() => void logout()}>logout</button>
    </div>
  );
}

describe("AuthContext vault session lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBootstrapSession.mockResolvedValue({
      authenticated: true,
      tokens: null,
      user: {
        id: "1",
        email: "admin@test.com",
        name: "Admin",
        role: "admin",
        assignments: [],
        preferences: {},
      },
    });
    mockLogoutSession.mockResolvedValue(undefined);
  });

  it("clears in-memory vault session on logout", async () => {
    render(
      <AuthProvider>
        <LogoutConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("auth")).toHaveTextContent("yes");
    });

    await act(async () => {
      screen.getByText("logout").click();
    });

    expect(mockResetVaultSession).toHaveBeenCalledOnce();
    expect(screen.getByTestId("auth")).toHaveTextContent("no");
  });
});
