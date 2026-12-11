# Fulltime

Mobile soccer scoring. Viewers can open fixtures, live scores, scorers, and cards without an account. Admins sign in to create tournaments, generate fixtures, whistle matches, and record goals and cards.

## Run locally

```bash
npm install
cp .env.example .env.local
```

Fill `.env.local` with `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Put `SUPABASE_SECRET_KEY` in that same file only for the local API process. Do not commit it.

```bash
npm run dev
```

Open http://127.0.0.1:5173 on a phone-sized window. The API listens on http://127.0.0.1:8787 and Vite proxies `/api`.

## Roles

- Anyone can read tournaments, fixtures, and scores.
- Email sign-up creates a viewer. Viewers can log in and log out, and they cannot write.
- Admins are marked with `app_metadata.role = admin` in Supabase Auth. The app never trusts `user_metadata` for that.
