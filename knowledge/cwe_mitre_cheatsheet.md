# CWE & MITRE ATT&CK Defensive Cheatsheet

## High-Priority CWEs
- **CWE-78 (OS Command Injection):** Validate inputs against an allowlist; use `shell=False` with argument arrays.
- **CWE-89 (SQL Injection):** Parameterized queries / prepared statements + least-privilege DB user.
- **CWE-502 (Deserialization of Untrusted Data):** Use JSON schemas or `yaml.safe_load`; reject unverified blobs.
- **CWE-798 (Use of Hard-coded Credentials):** Rotate exposed keys immediately; move to secret manager or encrypted vault.

## MITRE ATT&CK Mapping (Detection & Hardening)
- **T1059 (Command and Scripting Interpreter):** Monitor unexpected child shells spawned by web/app processes; enforce `shell=False`.
- **T1190 (Exploit Public-Facing Application):** Keep dependencies patched via `cve_lookup` (NVD/OSV), enable WAF/rate-limiting, and run `static_audit` in CI.
- **T1552 (Unsecured Credentials):** Scan repos for leaked tokens (`sk-`, `AIza`, `gsk_`, `ghp_`) and audit file permissions.
