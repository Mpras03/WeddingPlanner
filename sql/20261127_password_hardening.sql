-- Hardening password & sesi (jalankan SEBELUM deploy backend versi ini; TypeORM berjalan dengan synchronize: false).
--
-- password_hash        : sekarang berisi bcrypt (cost 12). Hash lama (AES, format "iv:cipher") tetap bisa dipakai
--                        login dan otomatis di-upgrade saat login berhasil (lazy migration), atau sekaligus lewat
--                        scripts/migrate-passwords.ts.
-- password_encrypted   : escrow RSA-OAEP-SHA256 dari password (public key di env PASSWORD_ESCROW_PUBLIC_KEY,
--                        private key hanya dipegang pemilik sistem, tidak ada di server).
-- password_changed_at  : token login yang diterbitkan sebelum waktu ini tidak berlaku lagi.
ALTER TABLE master.users
  ADD COLUMN IF NOT EXISTS password_encrypted text NULL,
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz NULL;

-- Kolom otp_code sekarang menyimpan digest HMAC-SHA256 (hex 64 karakter), bukan kode 6 digit.
-- Kolom yang ada (varchar(100)) sudah cukup. OTP aktif yang dibuat sebelum deploy otomatis tidak valid lagi;
-- user cukup meminta kirim ulang OTP.

-- Login sekarang MENOLAK akun yang email-nya belum diverifikasi. Cek dampaknya sebelum deploy:
--   SELECT count(*) FROM master.users WHERE is_email_verified = false;
-- Akun admin/seed yang dibuat langsung di database dan belum terverifikasi akan tidak bisa login.
-- Bila perlu, tandai terverifikasi secara eksplisit (sesuaikan kondisinya; JANGAN dijalankan tanpa dicek):
--   UPDATE master.users u SET is_email_verified = true
--    WHERE u.is_email_verified = false
--      AND EXISTS (SELECT 1 FROM master.user_roles ur JOIN master.roles r ON r.id = ur.role_id
--                   WHERE ur.user_id = u.id AND lower(r.role_name) IN ('admin', 'administrator'));
--
-- Admin sekarang dikenali dari nama role PERSIS 'admin' / 'administrator' (tanpa peka huruf besar/kecil),
-- bukan lagi regex /admin/. Pastikan nama role admin Anda salah satu dari itu:
--   SELECT id, role_name FROM master.roles;
