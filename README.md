# PKG Pulse — Sistem Absensi Multi-App & Cache Satset

Aplikasi absensi modern dengan 2 aplikasi terpisah yang terhubung secara real-time (SSE) dan dilapis multi-layer cache (**L1 Memory + L2 IndexedDB + Service Worker + Server Hot-Cache + SQLite WAL**).

## Aplikasi yang Tersedia

1. **App 1 — Terminal Absensi & Portal Pengolah Data** (`apps/admin-portal` — Port `5173`)
   - **Terminal Absensi (`/#/terminal`)**: Kiosk check-in/out layar penuh dengan jam digital real-time, **QR Code dinamis berotasi tiap 20 detik** (anti-titip absen), keypad NIK + PIN, scan kartu ID digital, dan kamera selfie/liveness.
   - **Portal Pengolah Data (`/#/portal`)**: Dashboard bento KPI, grafik tren 7 hari, live attendance feed, koreksi data absensi, manajemen karyawan & shift, approval pengajuan cuti/izin/lembur, pengaturan geofence, export CSV (Excel), dan telemetry cache.

2. **App 2 — Aplikasi Karyawan Mode Mobile** (`apps/mobile-karyawan` — Port `5174`)
   - Didesain khusus **Mobile-First PWA** (dengan bingkai perangkat mobile interaktif saat dibuka di desktop, dan layar penuh native di smartphone).
   - Fitur: Absen Masuk/Pulang GPS Geofence (WFO/WFH/Dinas), Scan QR dinamis Terminal (kamera + simulasi 1-tap), Riwayat & statistik pribadi, Pengajuan Cuti/Izin/Lembur, Kartu ID Digital ber-QR, serta antrean offline otomatis.

3. **Backend API & Hot-Cache** (`server/` — Port `4000`)
   - Express + `node:sqlite` (WAL mode) + In-Memory Hot-Cache + ETag 304 + SSE (`/api/events`).

## Cara Menjalankan

```bash
# Jalankan Backend + Portal/Terminal + Mobile Karyawan sekaligus
npm.cmd run dev
```

Lalu buka di browser:
- **Portal Admin & Terminal Absensi**: http://localhost:5173
- **Aplikasi Karyawan (Mobile Mode)**: http://localhost:5174

## Akun Demo Karyawan
- **NIK**: `PKG-001` s/d `PKG-008`
- **PIN Default**: `1234`
- Tersedia tombol **1-Tap Login Akun Demo** di layar login Aplikasi Mobile.
