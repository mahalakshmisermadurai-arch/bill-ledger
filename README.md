# Bill Ledger

A small web app that replaces the Google Sheet + Apps Script workflow with
logins for three roles:

- **Manager** — enters new bills (category + batch/reference no.), manages
  staff accounts and daily attendance.
- **Validation staff** — sees only the bills auto-assigned to them, enters
  the amount to validate.
- **Cheque staff** — sees only bills that have been validated and assigned
  to them, enters the document number to mark them paid.

Assignment is automatic and round-robin, same idea as the old script: when
a bill is entered it goes to the next *present* validation staff member in
that category's pool; once validated it goes to the next *present* cheque
staff member in that category's pool.

No external services, accounts, or `npm install` required — it only uses
Node's built-in modules, so it will run anywhere Node is installed.

## Run it locally

```bash
node server.js
```

Then open `http://localhost:3000`. On first run it seeds one manager login:

```
username: admin
password: admin123
```

**Sign in and change this immediately** (add a new manager user with a real
password from the Manager dashboard, then you can leave `admin` unused or
keep it as a backup with a password only you know — there's no self-service
password change screen yet, so to change a password today you'd add a
replacement user).

Data is stored in `data/db.json`. Back that file up regularly — it's the
entire database.

## Deploying so real users can reach it

Any host that runs Node.js works (Render, Railway, Fly.io, a small VPS,
your office server, etc.). Steps are the same everywhere:

1. Upload/clone this folder to the server.
2. Run `node server.js` (or use a process manager like `pm2` or a systemd
   service so it restarts automatically and survives reboots).
3. Put it behind HTTPS — either the host's built-in HTTPS (Render/Railway
   do this automatically) or a reverse proxy like Caddy/nginx with a free
   Let's Encrypt certificate if you're running your own server. Logins
   send passwords over the connection, so this isn't optional for a
   real deployment.
4. Point your domain/subdomain at it.

The app reads the `PORT` environment variable if your host requires a
specific port (`PORT=8080 node server.js`).

## How categories map to staff pools

Each category has a **validation pool** and a **cheque pool**. A staff
member is tagged with the pool(s) they belong to when the manager creates
their account, and only *present* staff in the matching pool are eligible
for round-robin assignment.

| Category    | Validation pool | Cheque pool |
|-------------|------------------|-------------|
| BPS         | bps              | common      |
| ENG         | eng              | eng         |
| Electricity | common           | common      |
| Telephone   | common           | common      |
| EMD         | common           | common      |
| Pension     | common           | pension     |

This mirrors the grouping in the original script (`valType` / `chqType` in
`CONFIG`). **Not carried over**: the original script's hard-coded special
cases — routing `TTDEPF`/`TTDGRA` BPS and Pension batches to a specific
named employee, and a separate GPF-only pool for Pension cheque work. If
you need those exact rules back, they're straightforward to add in
`lib/logic.js` (`pickNextStaff`) — just say the word and tell me the rule.

## Project layout

```
server.js         HTTP server + all API routes
lib/store.js       reads/writes data/db.json
lib/auth.js         password hashing (scrypt) + session cookies
lib/logic.js        category config + round-robin picker
public/*.html        the four pages (login, manager, validation, cheque)
public/app.js        shared client-side helpers
public/style.css      shared styling
data/db.json           the database (created automatically on first run)
```

## Known limitations (fine for a first version, worth knowing)

- Single JSON file as the database — comfortable for tens of users and a
  few thousand bills, not built for heavy concurrent load. If this grows
  a lot, moving `lib/store.js` to a real database (e.g. SQLite/Postgres)
  is a contained change — nothing else needs to know the difference.
- No password-reset flow yet — a manager re-creating a user is the current
  workaround for a forgotten password.
- No audit trail beyond `updatedAt` on each bill (who changed what, when).
- Only one manager attendance toggle per person ("present today") — it
  doesn't reset automatically at midnight, so attendance should be set
  each morning.
