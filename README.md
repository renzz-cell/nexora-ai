# Nexora

Asisten AI hologram 3D ala Jarvis untuk live TikTok. Dikembangkan oleh Renzz.

- Otak: Gemini lewat API key Google AI Studio
- Wajah: hologram 3D kelinci orisinal (three.js) dengan telinga bergerak, bicara, berkedip, dan bereaksi pada gift
- Live: membaca komentar dan gift dari halaman live TikTok (login lewat WebView)
- Suara: Android Text-to-Speech (bahasa Indonesia)

## Build APK (GitHub)

1. Buat repo GitHub baru, upload semua isi zip ini ke root repo (tanpa folder pembungkus).
2. Buka tab **Actions** > **Build Nexora APK** > **Run workflow** (atau otomatis tiap push).
3. Setelah hijau, unduh artifact **Nexora-APK** berisi `Nexora.apk`.

## Cara pakai

1. Buka Nexora, masukkan API key dari https://aistudio.google.com/apikey, ketuk **Tes koneksi**.
2. Di bagian TikTok: **Login TikTok**, lalu isi username akun yang akan live.
3. Tekan **Mulai live**. Komentar dan gift muncul di layar, Nexora menjawab dengan suara.
4. Ketuk hologram untuk mode bersih (sembunyikan tombol) saat rekam layar / mirroring.

## Mode overlay (satu HP)

1. Isi API key, login TikTok, dan isi username akun yang akan live.
2. Ketuk ikon jendela di pojok kanan atas (atau Pengaturan > Mode overlay). Izinkan "Tampil di atas aplikasi lain".
3. Hologram Nexora mengambang dan terus berjalan di latar belakang. Buka TikTok, mulai live dengan berbagi layar, dan overlay ikut tertangkap.
4. Di bilah atas jendela: tahan untuk menggeser, **Live** untuk sambung/putus, **Ukuran** untuk S/M/L, **Tutup** untuk keluar.

## Jika komentar tidak terbaca

TikTok sering mengubah tampilan webnya. Ada dua cara memperbaiki:

- Pengaturan > Tampilan > Lanjutan: isi selector CSS chat/gift yang baru (tanpa build ulang).
- Edit daftar selector di bagian atas `app/src/main/assets/tiktok/inject.js`.

Tombol **Lihat halaman live** menampilkan halaman TikTok yang sedang dibaca (berguna untuk captcha atau cek login).

## Struktur

- `app/src/main/java/com/renzz/nexora/` - Kotlin: `Brain` (Gemini), `Engine` (antrean live), `Voice` (TTS), `LiveLink` + `TikTokLoginActivity` (TikTok), `MainActivity`
- `app/src/main/assets/ui/` - tampilan HTML/CSS/JS: `holo.js` (hologram), `app.js` (HUD), `style.css`
- `app/src/main/assets/tiktok/inject.js` - pembaca komentar & gift
- `.github/workflows/build.yml` - build APK otomatis

## Lisensi pihak ketiga

three.js (MIT) dan font Chakra Petch (SIL OFL) disertakan di `app/src/main/assets/ui/`.
