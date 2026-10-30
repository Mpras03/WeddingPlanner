-- Dibutuhkan oleh fitur batas waktu konfirmasi customer (auto-complete 7 hari setelah vendor menandai selesai).
-- Jalankan sebelum deploy backend versi ini, karena TypeORM berjalan dengan synchronize: false.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP NULL;

-- Order yang saat ini sudah menunggu konfirmasi customer: pakai waktu perubahan status terakhir
-- sebagai patokan awal hitungan 7 hari (fallback ke created_at).
UPDATE public.orders
   SET delivered_at = COALESCE(modified_at, created_at)
 WHERE status = 'WAITING_CUSTOMER_CONFIRMATION'
   AND delivered_at IS NULL;
