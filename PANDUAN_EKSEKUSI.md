# Panduan Personal Eksekusi Skripsi

Halo! Karena Anda menyebutkan bahwa saat ini **hanya terinstal Go Lang** di laptop Anda, panduan ini saya susun secara khusus (*step-by-step*) dari titik nol.

Sistem skripsi Anda ini melibatkan **10 aplikasi berbeda** yang harus berjalan bersamaan (3 Microservices Go, 3 Database Postgres, 1 Kafka, 1 Zookeeper, 1 Prometheus, dan 1 Grafana). Menjalankan ke-10 aplikasi ini secara manual (satu per satu) di Windows sangatlah mustahil dan akan merusak keadilan (*fairness*) dari riset Anda. 

Oleh karena itu, kita akan menggunakan **Docker**. Berikut adalah alur kerja utuhnya:

---

## TAHAP 1: Instalasi Software Wajib (Hanya Sekali Saja)

Karena Anda sudah punya Go, Anda wajib menginstal dua *software* tambahan berikut:

### 1. Docker Desktop (Wajib Mutlak)
Docker adalah "mesin" yang akan membungkus dan menjalankan ke-10 aplikasi Anda di atas secara otomatis dengan 1 *command*.
- **Download**: Buka [https://www.docker.com/products/docker-desktop/](https://www.docker.com/products/docker-desktop/) dan unduh versi Windows.
- **Install**: Jalankan *installer*. Pastikan opsi **"Use WSL 2 instead of Hyper-V"** tercentang (jika ditanya).
- **Restart PC**: Setelah selesai, biasanya minta restart.
- **Jalankan Docker**: Buka aplikasi "Docker Desktop" dari Start Menu Windows. Tunggu sampai ikon paus di kiri bawah berwarna hijau (artinya mesin Docker sudah menyala).

### 2. k6 (Wajib Mutlak)
k6 adalah alat untuk menembakkan ribuan *request* ke aplikasi Anda untuk mengukur performa.
- **Download**: Buka [https://dl.k6.io/msi/k6-latest-amd64.msi](https://dl.k6.io/msi/k6-latest-amd64.msi)
- **Install**: *Next-next* saja sampai selesai.
- **Verifikasi**: Buka aplikasi *Command Prompt* (CMD) baru, lalu ketik `k6 version`. Jika muncul versinya, berarti berhasil.

---

## TAHAP 2: Memahami Apa Saja yang Harus di-Test

Dalam skripsi ini, Anda bertugas mencatat hasil dari kombinasi **6 Skenario** dan **3 Beban Uji**.

**Daftar 6 Skenario:**
1. REST Biasa (`REST_PLAIN`)
2. REST dengan Kafka (`REST_KAFKA`)
3. GraphQL Biasa (`GRAPHQL_PLAIN`)
4. GraphQL dengan Kafka (`GRAPHQL_KAFKA`)
5. gRPC Biasa (`GRPC_PLAIN`)
6. gRPC dengan Kafka (`GRPC_KAFKA`)

**Daftar 3 Beban Uji (k6) untuk Setiap Skenario:**
- **20 VU** (Virtual Users) dengan 5.000 request total.
- **50 VU** dengan 5.000 request total.
- **100 VU** dengan 5.000 request total.

Berarti Anda akan menjalankan k6 sebanyak **18 kali** (6 skenario x 3 beban uji).

---

## TAHAP 3: Cara Eksekusi Lengkap (Contoh untuk Skenario 1: REST Biasa)

Mari kita lakukan simulasinya secara berurutan. Semua perintah ini Anda ketik di **Command Prompt (CMD)** atau **PowerShell** di dalam folder `d:\Kuliah\Skripsi\program`.

### Langkah 1: Nyalakan Mesin Skenario 1
Ketik 2 perintah ini di PowerShell:
```powershell
$env:SCENARIO="REST_PLAIN"
docker compose up -d
```

### Langkah 2: Tembak dengan Beban 20 VU
```powershell
k6 run --vus 20 --iterations 5000 --summary-export=hasil_rest_plain_20.json tests/k6/scenario1_rest_plain.js
```

### Langkah 3: Tembak dengan Beban 50 VU
```powershell
k6 run --vus 50 --iterations 5000 --summary-export=hasil_rest_plain_50.json tests/k6/scenario1_rest_plain.js
```

### Langkah 4: Tembak dengan Beban 100 VU
```powershell
k6 run --vus 100 --iterations 5000 --summary-export=hasil_rest_plain_100.json tests/k6/scenario1_rest_plain.js
```

### Langkah 5: Hancurkan Mesin Skenario 1 (WAJIB DILAKUKAN)
Agar memori laptop Anda kembali bersih dan tidak merusak hasil pengujian berikutnya, Anda WAJIB mematikan sistem:
```cmd
docker compose down -v
```
*Tunggu sekitar 30 detik untuk membiarkan memori RAM laptop Anda "bernapas" lega.*

---

## TAHAP 4: Mengulangi untuk Skenario Lainnya

Setelah Anda mematikan sistem di Langkah 5, ulangi **Langkah 1 sampai 5** di atas untuk Skenario 2 (REST KAFKA). 

**Contoh untuk Skenario 2:**
```cmd
set SCENARIO=REST_KAFKA
docker compose up -d --build
```
Lalu tembak k6 menggunakan file: `tests/k6/scenario2_rest_kafka.js`

Lakukan terus pola ini hingga keenam file *script javascript* k6 Anda selesai dieksekusi.

---

## TAHAP 5: Failover Test (Tahap Terakhir Khusus Pembuktian Kafka)

Setelah ke-18 tes di atas selesai, Anda perlu membuktikan kepada dosen bahwa Kafka bisa menahan "mati lampu". Caranya:

1. Nyalakan skenario Kafka (Misal: REST KAFKA).
   ```cmd
   set SCENARIO=REST_KAFKA
   docker compose up -d --build
   ```
2. Jalankan K6 khusus beban 100:
   ```cmd
   set VUS=100
   set ITERATIONS=5000
   k6 run tests/k6/scenario2_rest_kafka.js
   ```
3. **Tepat di detik ke-5 saat k6 berjalan**, buka jendela CMD **Baru**, lalu ketik:
   ```cmd
   docker stop program-notification-service-1
   ```
4. K6 harusnya tetap sukses 100% dan *error rate* 0%. 
5. **Tepat di detik ke-15**, nyalakan lagi *notification* nya:
   ```cmd
   docker start program-notification-service-1
   ```
   *Layanan akan memproses pesan yang tertunda dari Kafka, buktikan ini di sidang!*
6. **PENTING UNTUK GRAPHQL**: Karena GraphQL selalu mengembalikan status HTTP 200 OK (Passed) meskipun terjadi kegagalan di *backend*, maka metrik k6 tidak bisa diandalkan sepenuhnya. Buktikan keberhasilan *failover* GraphQL dengan men-*screenshot* jumlah data riil yang masuk ke *database* di akhir pengujian (harus mencapai utuh 5000):
   ```cmd
   docker exec program-postgres-notification-1 psql -U user -d notification_db -c "SELECT count(*) FROM notification_logs;"
   ```

---

> [!TIP]
> **Cara Melihat Grafik CPU & Memory:**
> Setiap kali `docker compose up` berjalan, Anda bisa buka browser web (Google Chrome) lalu ketik: `http://localhost:3000`. Ini akan membuka **Grafana**. Di sinilah Anda bisa men-*screenshot* grafik grafik indah bergaris untuk ditaruh di Bab 4 Skripsi Anda.
