const LEGACY_ACCESS_TOKEN_KEY = "api-key-organizer-access-token";
const LEGACY_REFRESH_TOKEN_KEY = "api-key-organizer-refresh-token";

if (typeof window !== "undefined") {
  localStorage.removeItem(LEGACY_ACCESS_TOKEN_KEY);
  localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
}

export async function hasStoredAccessToken() {
  // Web: httpOnly cookie is not accessible from JS; server bootstrap resolves auth state.
  return true;
}

export async function getStoredAccessToken() {
  // Web: cookie is sent automatically by the browser.
  return null;
}

export async function getStoredRefreshToken() {
  // Web: cookie is sent automatically by the browser.
  return null;
}

export async function setStoredTokens(tokens: { accessToken: string; refreshToken: string }) {
  void tokens;
  // Web: server sets httpOnly cookies; no client-side storage is needed.
}

export async function clearStoredTokens() {
  // Web: server clears httpOnly cookies on logout.
}
