// Cloudflare Pages Function: /api/* -> Render API reverse proxy.
// Cross-origin 200 rewrite in _redirects icin CF Pages guvenilir desteklemiyor;
// Functions tek dogru reverse-proxy yontemi. Ayni origin sayesinde HTTPS sayfa
// mixed content / CORS / cookie domain sorunu yasamadan API'ye eriser.

const UPSTREAM_ORIGIN = "https://secret-management-dashboard-desktop.onrender.com";

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "expect",
  "upgrade",
  "cf-connecting-ip",
  "cf-ipcountry",
  "cf-ray",
  "cf-visitor",
  "cf-worker",
  "x-forwarded-host",
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export const onRequest: PagesFunction = async ({ request, params }) => {
  const segments = Array.isArray(params.path) ? (params.path as string[]) : [];
  const incoming = new URL(request.url);
  const targetUrl = `${UPSTREAM_ORIGIN}/${segments.join("/")}${incoming.search}`;

  const upstreamHeaders = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
      upstreamHeaders.set(key, value);
    }
  });

  const init: RequestInit = {
    method: request.method,
    headers: upstreamHeaders,
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }

  const upstreamResponse = await fetch(targetUrl, init);

  const responseHeaders = new Headers();
  upstreamResponse.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) {
      responseHeaders.append(key, value);
    }
  });

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
};
