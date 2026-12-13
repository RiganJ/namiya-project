# Namiya admin

Requires Node.js 24+ with node:sqlite and a persistent writable disk. This is now a full-stack application; uploading dist alone to static hosting does not provide the admin/API.

## Local setup

1. Copy `.env.example` to `.env` if it does not exist, and set your admin email. The local configuration already uses namiya.project@project.com. Never commit `.env`.
2. Run `npm run admin:create` once in your terminal. Enter and confirm a unique password of at least 8 characters when prompted; input is hidden and is not saved in `.env`. Existing emails cannot be overwritten by this command. For automated provisioning only, ADMIN_PASSWORD may be passed in the environment; remove it after creation.
3. Run `npm run server` in one terminal and `npm run dev` in another.
4. Open `/admin` on the Vite address, log in, and configure the real WhatsApp number in Pengaturan (international format, e.g. 628...).

The server seeds the existing 12 products and 5 hampers once. Prices that were missing remain unspecified, never silently treated as free. Uploaded photos support JPG, PNG, WebP up to 5 MB. Hide old collections with Arsip; historical orders retain their original product data.

## Orders and reporting

Checkout asks for customer name and WhatsApp number, validates products and quantities, computes prices on the server, and saves a draft before navigating to a prefilled WhatsApp message. The customer must still press Send in WhatsApp. There is no webhook proving that a message was sent or received. Repeated submissions with the same request key return the same order.

Admin verifies the conversation/payment separately and sets a final total (including any shipping or negotiated prices), then marks the order paid. Only paid orders count toward received revenue. Unique customers are distinct normalized phone numbers across non-cancelled orders; these phone numbers are self-reported, not OTP-verified. This is a basic order ledger, not tax/accounting software.

Sessions expire after 8 hours and are revoked on logout. Passwords use salted scrypt hashes. Admin endpoints require a server session, mutation endpoints check Origin, cookies are HttpOnly/SameSite=Strict, and login/checkout attempts are rate limited. Production cookies also require HTTPS. Admin actions are recorded in the SQLite audit table. Rate limits currently live in one process and reset on restart; use an edge rate limiter for production and run one app instance with this SQLite deployment. MFA/password reset are not implemented.

## Deployment

Run `npm run build`, then start `server/index.mjs` with NODE_ENV=production and APP_ORIGIN set to the exact HTTPS public origin. Reverse-proxy that origin to 127.0.0.1:3001; the server serves dist and API from the same origin. Never expose `.env`, `server/`, or `data/` as a public document root. Configure HTTPS, process restart, and a persistent volume. Back up SQLite with its supported online backup tooling plus data/uploads; test restoration before launch. Do not copy an active WAL database as a single file.

No production deployment or real administrator credentials have been created by this change. Set the actual admin credentials and WhatsApp number before use.

## Checks

`npm run build`, `npm run lint`, `node --test server/integration.test.mjs`.
Integration tests use a new temporary database, not store data.
