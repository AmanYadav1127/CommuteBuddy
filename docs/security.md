# CommuteBuddy — Security Architecture & Hardening Guide

CommuteBuddy retains SQLite by default (`backend/commutebuddy.db`) with a database-agnostic SQLAlchemy layer (`backend/database.py`), while enforcing production-oriented authentication, session lifecycle management, CSRF protection, and transport/header hardening.

---

## 1. Controls & Threat Mitigation Matrix

| Control | Implementation | Threat Addressed |
|---|---|---|
| **Password Hashing (`Argon2id`)** | `argon2-cffi` in `backend/security.py`; legacy PBKDF2 hashes transparently rehashed on login. | Offline brute-force / GPU cracking if DB leaks. |
| **Password Policy** | Min 10 chars, cannot equal email/local-part, blocks common passwords on signup, change & reset. | Credential stuffing & weak user-chosen passwords. |
| **`httpOnly` Cookies + Short Access JWT** | `cb_access` (`15m`, `HttpOnly`, `SameSite=Lax`, `Secure` when `COOKIE_SECURE=true`) + `cb_refresh` (`7d`, scoped to `/api/auth`), zero `localStorage` tokens. | XSS token exfiltration from JS `localStorage`. |
| **Server-Side Session Tracking & Refresh Rotation** | `sessions` table stores SHA-256 hash (`token_hash`), `family_id`, `ip`, `user_agent`, `revoked_at`, `replaced_by`. Reusing an old refresh token revokes the entire session family. Access tokens carry `sid` checked on every request. | Refresh token theft/replay & zombie JWTs after logout. |
| **Immediate Logout & Device Management** | `POST /api/auth/logout`, `/logout-all`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions/{id}`. | Shared/lost device access persistence. |
| **Double-Submit CSRF Protection** | `cb_csrf` cookie paired with `X-CSRF-Token` header (`hmac.compare_digest`) verified in `main.py` middleware for cookie-authenticated mutations. | Cross-site request forgery via ambient cookies. |
| **Brute-Force Protection & Account Lockout** | Sliding-window per-IP & per-account `RateLimiter` on login, signup, OTP, forgot & reset; 15-minute lockout (`423`) after 5 failed logins; generic login error message. | Automated password guessing & account enumeration. |
| **Hashed, Single-Use OTPs** | `otp_codes.code_hash` (SHA-256 only; raw OTP never persisted or returned in HTTP responses), 10-minute expiry, max 5 failed attempts. | OTP interception via DB leak, brute force, replay. |
| **RBAC & Object-Level Authorization** | `get_current_user` & `require_admin` (`role` `"user"` / `"admin"`), strict `user_id` ownership checks on trips, requests, sessions, logs & profile, plus `college_id` scoping. | Privilege escalation & IDOR (horizontal data tampering). |
| **Restricted CORS & Security Headers** | `CORSMiddleware` restricted to `FRONTEND_ORIGIN` (`allow_credentials=True`); `Content-Security-Policy` (allowing OpenStreetMap tiles & fonts), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` when `COOKIE_SECURE=true`. | Cross-origin credential leaks, clickjacking, MIME sniffing. |
| **Frontend Middleware & Audit Logs** | Next.js `middleware.ts` protects authenticated routes & `/admin`; `audit_logs` records login, failed login, lockout, logout, password change/reset, role change & college approval. | Unauthenticated page access & missing incident trail. |

---

## 2. Known Limitations (Honest Scope)

1. **Console-only OTP delivery in dev:** `POST /api/auth/request-otp` and `POST /api/auth/forgot-password` print the 6-digit OTP to the backend terminal when `DEMO_MODE=true`; there is no paid SMTP or SMS gateway wired in this college demo.
2. **No secondary MFA:** Login relies on password + session cookies (OTP is used for email verification during signup and password reset, not TOTP/WebAuthn 2FA).
3. **In-memory rate limiter:** `RateLimiter` stores sliding windows in process memory; multi-worker deployments behind a load balancer should back rate limiting with Redis or an ingress proxy.
4. **Demo frontend `npm audit` findings:** `npm audit --omit=dev` reports 5 transitive advisories inside the `shadcn` CLI package (`cross-spawn`, `minimatch` via `ts-morph`), which is a scaffolding utility rather than runtime browser code. Python dependencies (`pip-audit -r requirements.txt`) currently report 0 known vulnerabilities.

---

## 3. Pre-Deployment Checklist

- [ ] **HTTPS / TLS:** Serve frontend and backend over HTTPS behind a reverse proxy (Nginx, Caddy, Cloudflare).
- [ ] **Cookie Security:** Set `COOKIE_SECURE=true` in `backend/.env`.
- [ ] **Strong Secret:** Set a unique 64+ character random `JWT_SECRET` (`python3 -c "import secrets; print(secrets.token_hex(32))"`). Never reuse dev secrets or commit `.env`.
- [ ] **Disable Demo Accounts:** Set `DEMO_MODE=false` and run `cd backend && ./venv/bin/python scripts/remove_demo_data.py`.
- [ ] **Exact Origin:** Set `FRONTEND_ORIGIN=https://your-production-domain.example`.
- [ ] **Database & Backups:** Optionally switch `DATABASE_URL` to managed MySQL/PostgreSQL, and schedule encrypted automated backups.
- [ ] **Rotate Secrets:** Rotate `JWT_SECRET` periodically or immediately after any suspected compromise (rotating invalidates active JWTs and triggers fresh logins).
