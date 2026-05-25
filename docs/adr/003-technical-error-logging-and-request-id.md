# ADR 003: Technical Error Logging and Request ID

Date: 2026-05-25

## Status
Accepted

## Context
Application failures need to be traceable without exposing secrets. Existing `AuditEvent` records business/security actions, but it is not a technical error log. A separate technical logging path is required for request failures, unexpected exceptions and frontend runtime errors.

## Decision
- Technical logs are written as JSON to stdout and consumed through Render logs.
- `AuditEvent` remains only for business/security audit events.
- Every API request gets a `requestId`, returned in the `X-Request-ID` response header.
- Error responses include `requestId` when handled by the API error layer.
- Sensitive values are redacted before logging, including authorization headers, cookies, passwords, tokens, secrets, keys and secret values.
- Frontend API errors are normalized into `ApiError` with `status`, `code` and `requestId`.
- Frontend render/runtime errors are reported best-effort to `POST /client-errors`.
- No external observability service is added in this phase.

## Consequences
- Users can report a visible request/error ID and developers can locate the matching Render log.
- Unexpected backend exceptions return a generic response and do not leak internal messages.
- Frontend render failures show a safe fallback instead of a blank page.
- Client error reporting is non-blocking; reporting failures never break the UI.
- Future Sentry/OpenTelemetry adoption can reuse the same request ID and redaction rules.
