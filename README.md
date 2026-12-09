# Portfolio Backend — Messages + Orders

Backend for Abdullah Saeed's portfolio. It saves **contact-form messages** and
**order requests** to MongoDB, and Abdullah views/manages them on a private
admin page. Same stack as BidBazaar: **Node + Express + MongoDB (Mongoose)**,
free on **Render**, frontend on **Netlify**.

> **No online payment yet.** An order here is only a request. Abdullah
> contacts the client, agrees scope and price, and takes the **50% advance
> separately** (his selling rule) before starting work.

## Endpoints

| Method | Route | Who | Purpose |
|---|---|---|---|
| GET | `/api/health` | public | `{ ok, db }` status check |
| POST | `/api/messages` | public | Save a contact message |
| POST | `/api/orders` | public | Save an order request |
| POST | `/api/admin/login` | Abdullah | `{ password }` → JWT token (12h) |
| GET | `/api/messages` | admin | List messages (newest first) |
| PATCH | `/api/messages/:id/read` | admin | Mark read (`{ "read": false }` = unread) |
| DELETE | `/api/messages/:id` | admin | Delete a message |
| GET | `/api/orders` | admin | List orders (newest first) |
| PATCH | `/api/orders/:id/status` | admin | Set status (see below) |
| DELETE | `/api/orders/:id` | admin | Delete an order |
| GET | `/admin` | Abdullah | Admin page (Messages + Orders tabs) |

Admin routes need the header `Authorization: Bearer <token>`.
There is **no user registration** — one admin password only.

### Message fields (POST /api/messages)
`name` (required), `email` (required), `subject` (optional),
`message` (required), `website` (honeypot — hidden field, must stay empty).

### Order fields (POST /api/orders)
`name` (required), `email` (required), `phone` (WhatsApp/phone, optional),
`service` (required — one of `Website Development`, `E-Commerce Store`,
`Web App`, `Other`), `details` (required), `budget` (optional range text,
e.g. `$150-$300`), `deadline` (optional text/date),
`website` (honeypot — hidden field, must stay empty).

Order statuses: `new` → `contacted` → `in-progress` → `completed`
(or `cancelled`).

Spam protection: validation on every field, rate limit
(5 messages / 5 orders per 15 minutes per visitor, 10 login tries),
and the honeypot field (bots that fill it get a fake success, nothing saved).

## Environment variables

| Name | Value |
|---|---|
| `MONGODB_URI` | Atlas connection string. Same cluster as BidBazaar is fine — put `/portfolio` as the database name, e.g. `mongodb+srv://user:pass@cluster.mongodb.net/portfolio` |
| `JWT_SECRET` | Any long random string (signs the admin token) |
| `ADMIN_PASSWORD` | Password Abdullah types on `/admin` — he chooses and types it himself |
| `CLIENT_ORIGIN` | Portfolio site origin, e.g. `https://abdullah-saeed-portfolio.netlify.app` (comma-separated for several) |
| `PORT` | Do **not** set on Render — Render provides it. Local default 5000 |

## Deploy on Render (exact steps)

1. Put this `portfolio-backend` folder in a GitHub repo
   (either its own repo, or inside an existing repo).
2. Render dashboard → **New +** → **Web Service** → connect the GitHub repo.
3. Settings:
   - **Name:** `portfolio-backend` (the URL becomes
     `https://portfolio-backend-xxxx.onrender.com`)
   - **Root Directory:** `portfolio-backend`
     *(leave blank only if the repo root itself is this folder)*
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. **Environment** tab → add the four variables from the table above.
   Abdullah types `MONGODB_URI`, `JWT_SECRET` and `ADMIN_PASSWORD` himself —
   never share them in chat or commit them to GitHub.
   `CLIENT_ORIGIN` = the portfolio's Netlify URL once it is deployed
   (can be added/updated later; redeploy after changing).
5. **Create Web Service** and wait for "Live".
6. Check `https://<your-service>.onrender.com/api/health` —
   it should show `"ok": true` and `"db": "connected"`.
   - If `db` is not connected: check `MONGODB_URI` (no `< >` brackets left
     around the password) and Atlas → Network Access → `0.0.0.0/0` allowed
     (already set up for BidBazaar on the same cluster).
7. Atlas note: reuse the BidBazaar cluster (free M0) with database name
   `portfolio` in the connection string — no new cluster needed.

Free-tier note: Render free services sleep after ~15 minutes idle, so the
first message/order/admin load can take ~1 minute to wake up. That is normal.

## Viewing messages and orders (admin page)

Open `https://<your-service>.onrender.com/admin`, type the `ADMIN_PASSWORD`,
and use the **Messages** / **Orders** tabs:

- Messages: newest first, NEW badge on unread, Mark read/unread, Delete.
- Orders: client name, email, WhatsApp/phone, service, details, budget,
  deadline, and a **status dropdown** (new / contacted / in-progress /
  completed / cancelled), plus Delete.

The login token is kept in the browser tab only (sessionStorage) and
expires after 12 hours.

## Connecting the portfolio frontend (Netlify)

Point the contact form and order form at the Render URL. Example:

```js
const API = 'https://<your-service>.onrender.com';

// Contact message
await fetch(API + '/api/messages', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name, email, subject, message, website: '' }),
});

// Order request
await fetch(API + '/api/orders', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name, email, phone,
    service,           // 'Website Development' | 'E-Commerce Store' | 'Web App' | 'Other'
    details, budget, deadline,
    website: '',       // honeypot — keep a hidden input named "website", always empty
  }),
});
```

Both return `{ ok: true, message: '...' }` on success, or
`{ ok: false, error: '...' }` with a message safe to show the visitor.
Remember `CLIENT_ORIGIN` on Render must match the portfolio's Netlify origin
exactly (https, no trailing slash), or the browser will block the request.

## Run locally

```bash
cd portfolio-backend
npm install
# create a .env file using .env.example as the template (real values, never commit)
npm start
# http://localhost:5000/api/health  and  http://localhost:5000/admin
```

Without `MONGODB_URI` the server still starts: `/api/health` reports
`"db": "not configured"` and message/order submissions return 503 until
the database is connected.

## Files

```
portfolio-backend/
  server.js            all routes (messages, orders, admin login, health)
  models/Message.js    contact message schema
  models/Order.js      order schema + service/status lists
  middleware/auth.js   admin JWT guard
  public/admin.html    admin page (dark emerald, Messages/Orders tabs)
  package.json         start script: node server.js
  render.yaml          Render blueprint (optional; dashboard steps above also work)
  .env.example         env var names only — no real secrets
```
