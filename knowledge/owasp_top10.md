# OWASP Top 10 Quick Reference (Defensive Lab Notes)

## A01: Broken Access Control (CWE-284 / CWE-639 IDOR)
- Enforce authorization server-side on every endpoint; deny by default.
- Never trust client-supplied `user_id`, `role`, or `isAdmin` flags.
- Verify object ownership (`WHERE id = ? AND owner_id = ?`) before returning or mutating records.

## A02: Cryptographic Failures (CWE-327 / CWE-798)
- Use library-vetted AEAD ciphers such as AES-256-GCM with unique random nonces and PBKDF2/Argon2 key derivation.
- Never hardcode API keys or secrets in source code; store in environment variables or an encrypted vault.

## A03: Injection (CWE-89 SQLi / CWE-78 Command Injection / CWE-79 XSS)
- **SQL Injection (CWE-89):** Always use parameterized queries (`cursor.execute("SELECT * FROM users WHERE id = ?", (uid,))`). Never interpolate f-strings into SQL.
- **OS Command Injection (CWE-78):** Avoid `subprocess.run(..., shell=True)`. Pass explicit argument lists and strict allowlists.
- **XSS (CWE-79):** Escape untrusted HTML (`&`, `<`, `>`, `"`, `'`) before inserting into `innerHTML` or DOM templates.

## A05: Security Misconfiguration (CWE-16)
- Disable debug tracebacks in production, bind local tools to `127.0.0.1`, enforce `Host` header checks, and add `X-Content-Type-Options: nosniff`.

## A08: Software and Data Integrity Failures (CWE-502)
- Never use `yaml.load()` without `SafeLoader` (`yaml.safe_load()`). Avoid `pickle.loads()` on untrusted data.
