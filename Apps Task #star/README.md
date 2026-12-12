# Task List Per Divisi & Dashboard Leader/SPV (Fase 1)

Aplikasi manajemen tugas operasional per divisi berbasis RBAC dengan 2 role ketat (`LEADER_SPV` dan `STAFF`), dibangun menggunakan Next.js 15 (App Router + TypeScript + `output: standalone`), Tailwind CSS, PostgreSQL 16 + Prisma ORM, serta autentikasi `bcryptjs` + `jose` JWT HttpOnly cookie.

## Cakupan Fase 1
- Struktur proyek Next.js 15 + TypeScript + Tailwind CSS (`output: "standalone"`).
- Skema database Prisma lengkap (6 model: `Division`, `User`, `TaskTemplate`, `Task`, `TaskChecklist`, `TaskAuditLog`) + migrasi SQL awal + `prisma/seed.ts`.
- Autentikasi login `username` + `password` (`POST /api/auth/login`, `POST /api/auth/logout`) dengan JWT HttpOnly cookie (`SameSite=Lax`).
- Middleware pemisah akses 2 role (`src/middleware.ts`):
  - `/login` -> redirect otomatis ke `/dashboard` (`LEADER_SPV`) atau `/my-tasks` (`STAFF`) jika sudah login.
  - `/dashboard/*` -> khusus `LEADER_SPV` (`STAFF` otomatis diarahkan ke `/my-tasks`).
  - `/my-tasks/*` -> dapat diakses oleh `STAFF` dan `LEADER_SPV`.
- Halaman placeholder `/dashboard` dan `/my-tasks` untuk verifikasi alur auth & logout.
- Konfigurasi Docker multi-stage (`Dockerfile`), `docker-compose.yml` (`app` + `postgres:16-alpine`), dan `.env.example`.

---

## 1. Menjalankan Secara Lokal (Development)

### Prasyarat
- Node.js 20+ dan npm
- PostgreSQL 16 aktif di lokal (atau jalankan service `db` saja dari Docker)

### Langkah-langkah
1. Salin `.env.example` menjadi `.env`:
   ```bash
   cp .env.example .env
   ```
2. Sesuaikan `.env` untuk lokal:
   - Ubah host `DATABASE_URL` dari `@db:5432` menjadi `@localhost:5432` (sesuai kredensial PostgreSQL lokal Anda).
   - Isi `JWT_SECRET` minimal 32 karakter acak.
   - Atur `SEED_ADMIN_USERNAME` dan `SEED_ADMIN_PASSWORD`.
3. Install dependensi:
   ```bash
   npm install
   ```
4. Generate Prisma Client, jalankan migrasi database, dan isi data awal (divisi + akun `LEADER_SPV`):
   ```bash
   npx prisma generate
   npx prisma migrate deploy
   npx prisma db seed
   ```
5. Jalankan development server:
   ```bash
   npm run dev
   ```
6. Buka `http://localhost:3000` (akan otomatis diarahkan ke `/login`), lalu login menggunakan `SEED_ADMIN_USERNAME` dan `SEED_ADMIN_PASSWORD`.

---

## 2. Deployment dengan Docker Compose di VPS Debian

### Prasyarat di VPS Debian
- Docker Engine & Docker Compose plugin (`docker compose version`)
- Reverse proxy (Nginx / Caddy / Cloudflare Tunnel) yang meneruskan trafik HTTPS ke `http://127.0.0.1:3000`

### Langkah-langkah
1. Upload/clone proyek ke VPS Debian, lalu masuk ke direktori proyek.
2. Buat file `.env` dari `.env.example`:
   ```bash
   cp .env.example .env
   nano .env
   ```
   Pastikan:
   - `POSTGRES_PASSWORD` kuat dan sama dengan password di `DATABASE_URL` (host tetap `@db:5432`).
   - `JWT_SECRET` diisi string acak kuat (bisa generate lewat `openssl rand -base64 48`).
   - `NEXT_PUBLIC_APP_URL` diisi domain HTTPS Anda (mis. `https://tasks.domainanda.com`) agar cookie otomatis memakai flag `Secure`.
   - `SEED_ADMIN_USERNAME` dan `SEED_ADMIN_PASSWORD` diisi sesuai keinginan.
3. Siapkan folder persistent uploads dengan hak akses UID `1001` (user `nextjs` di container):
   ```bash
   mkdir -p ./data/uploads/proofs
   sudo chown -R 1001:1001 ./data/uploads
   ```
4. Build dan jalankan container:
   ```bash
   docker compose up -d --build
   ```
5. Jalankan migrasi database dan seed akun awal `LEADER_SPV`:
   ```bash
   docker compose exec app npx prisma migrate deploy && docker compose exec app npx prisma db seed
   ```
6. Verifikasi container dan port lokal:
   ```bash
   docker compose ps
   curl -I http://127.0.0.1:3000/login
   ```
   Port `app` hanya ter-bind ke `127.0.0.1:3000`, dan port PostgreSQL `db` tidak diekspos ke publik. Arahkan reverse proxy / Cloudflare Tunnel ke `http://127.0.0.1:3000`.
