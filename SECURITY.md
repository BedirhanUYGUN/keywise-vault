# Security

## Reporting a vulnerability

Use **Security → Report a vulnerability** on this repository. Please do not open a public issue, and do not test against accounts or data that are not yours. The latest version on `main` is the only supported one.

Keywise has **not** had an independent security audit.

## What is protected

| Threat | Protection |
| --- | --- |
| Database or backup leak | Secret values, project keys and private keys are stored only as AES-256-GCM ciphertext. Login credentials are Argon2 hashes of a derived key, refresh tokens are SHA-256 hashes. |
| Server operator reading values | The password and `vaultKey` never leave the client. The server has nothing to decrypt client-encrypted records with. |
| Stolen session token through JavaScript | Web tokens live in HttpOnly cookies. The Content Security Policy allows only same-origin scripts. |
| Replayed refresh token | Tokens rotate on use. Presenting an already used token revokes the whole session family. |
| Cross-tenant access | Every list and lookup is scoped to an organisation and covered by isolation tests. |
| Agent reading a secret through MCP | No tool returns a value. Output of commands started through MCP is discarded. |

## What is not protected

- **Metadata is readable by the server.** This covers names, key names, providers, descriptions, permissions, tags, notes and server context such as host addresses. Do not put secrets in those fields.
- **A malicious server can attack its users.** It serves the web app, so it could serve altered code. It also distributes public keys, and Keywise does not yet offer fingerprint verification, so it could substitute a key when a project is shared.
- **Ciphertext is not bound to its record.** AES-GCM detects changes to a value, but no associated data ties a value to its name. Someone who can write to the database could swap two values in the same project.
- **Weak passwords stay weak.** The salt is derived from the e-mail address and the key derivation is PBKDF2, which is less resistant to GPUs than Argon2id. Use a long, unique password.
- **A compromised device is out of scope.** An unlocked vault can be used by malware or by an agent with a general shell under the same user.
- **Removing a member does not erase what they have seen.** Rotate the affected credentials with their providers.
- **Losing both the password and the recovery key means losing the vault.** Nobody can restore it.
- **Rate limits are kept in process memory.** They reset on restart and are not shared between workers. Add limits at your proxy when you run more than one.

Records created before client-side encryption was introduced are encrypted with the server's own AES-256-GCM key (`SECRET_ENCRYPTION_KEY`) until the user upgrades them. New installations have no such records.

## Where to look

- Encryption: [`packages/crypto/src`](packages/crypto/src)
- Sessions and passwords: [`apps/api_py/app/core/security.py`](apps/api_py/app/core/security.py)
- Permissions: [`project_access_policy.py`](apps/api_py/app/services/policies/project_access_policy.py)
- Design decisions (Turkish): [ADR-004](docs/adr/004-zero-knowledge-secret-architecture-and-backup.md), [ADR-009](docs/adr/009-single-password-vault-and-recovery-key.md), [ADR-011](docs/adr/011-agent-context-and-output-boundary.md)
