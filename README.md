# Dokumentasi Implementasi Skripsi: Analisis Komparatif Kinerja Microservices

## 1. Project Overview

Proyek ini dibangun secara khusus sebagai objek pengujian untuk penelitian skripsi yang bertujuan membandingkan performa antar-protokol komunikasi pada arsitektur *microservices*.

**Enam Skenario Benchmark:**
1. REST
2. REST + Kafka
3. GraphQL
4. GraphQL + Kafka
5. gRPC
6. gRPC + Kafka

**Parameter yang Diukur:**
- Latency (P50, P95, P99)
- Throughput
- Error Rate
- CPU Usage
- Memory Usage
- Network Usage

*(Seluruh logika bisnis dibuat seminimal mungkin agar hasil pengujian murni berfokus pada kecepatan dan keandalan protokol komunikasi serta efek dari penggunaan Apache Kafka).*

---

## 2. Architecture

Sistem terdiri dari tiga layanan independen (*Order Service*, *Payment Service*, *Notification Service*).

### Komunikasi Tanpa Kafka (Sinkron)
Seluruh *request* dari Client akan dilanjutkan secara berantai menggunakan protokol komunikasi sinkron (REST, GraphQL, atau gRPC) yang sama.
`Client` → `Order Service` → `Payment Service` → `Notification Service`

### Komunikasi Dengan Kafka (Asinkron)
Komunikasi dari Order ke Payment menggunakan protokol sinkron. Namun, Payment Service tidak memanggil Notification secara langsung, melainkan melempar pesan (*publish event*) ke Kafka. Notification Service akan bertindak sebagai *consumer*.
`Client` → `Order Service` → `Payment Service` → `Apache Kafka` → `Notification Service`

```mermaid
sequenceDiagram
    participant C as Client (k6)
    participant O as Order Service
    participant P as Payment Service
    participant K as Apache Kafka
    participant N as Notification Service

    C->>O: CreateOrder
    O->>P: ProcessPayment
    
    alt Skenario Tanpa Kafka
        P->>N: SendNotification (Sync)
        N-->>P: Status OK
    else Skenario Dengan Kafka
        P->>K: Publish 'payment.completed' (Async)
        K-->>N: Consume Event
    end
    
    P-->>O: Payment Response
    O-->>C: Order Response
```

---

## 3. Tech Stack

Daftar teknologi dan spesifikasi versi yang diimplementasikan pada proyek ini:

| Teknologi | Versi | Fungsi Utama |
|---|---|---|
| **Go** | 1.22 | Bahasa pemrograman inti untuk seluruh *microservices*. |
| **Gin** | 1.10 | *Framework* HTTP untuk melayani *endpoint* REST. |
| **gqlgen** | 0.17 | Pembentuk (*generator*) server GraphQL dari skema `schema.graphql`. |
| **gRPC** | 1.64 | *Framework* Remote Procedure Call dengan basis Protobuf (`pb`). |
| **Kafka** | bitnami/kafka:3.7 | *Message Broker* untuk skenario asinkron (*Event-driven*). |
| **PostgreSQL** | 15-alpine | RDBMS (*Database*) untuk masing-masing layanan. |
| **GORM** | 1.25 | ORM Go untuk mengotomatisasi interaksi dengan PostgreSQL. |
| **Docker** | 26+ | Wadah kontainerisasi (*engine*) seluruh infrastruktur. |
| **Docker Compose** | 2.27+ | Orkestrator *multi-container* lokal. |
| **Prometheus** | latest | Sistem pengumpul metrik dari aplikasi Go (*scraping metrics*). |
| **Grafana** | latest | Antarmuka visual untuk menampilkan metrik (*dashboard*). |
| **k6** | 0.50+ | *Load Testing tool* yang menembak langsung ke Order Service. |

---

## 4. Prerequisites

Sebelum menjalankan pengujian, *environment* Anda harus sudah menginstal pustaka perangkat lunak di bawah ini.

1. **Git** (Min v2.30): [Download Resmi](https://git-scm.com/downloads)
2. **Go** (Min v1.22): [Download Resmi](https://go.dev/dl/)
3. **Docker Desktop** (Min v4.20) dengan WSL 2 aktif: [Download Resmi](https://www.docker.com/products/docker-desktop/)
4. **k6** (Min v0.45): [Download Resmi](https://k6.io/docs/get-started/installation/) *(Instalasi via MSI atau choco)*

**Cara Verifikasi Instalasi (Jalankan di Command Prompt / PowerShell):**
```bash
go version
docker --version
docker compose version
k6 version
git --version
```

---

## 5. Clone Project

Gunakan *command line* untuk mengunduh proyek ke *local machine* Anda:
```bash
git clone https://github.com/username/skripsi-microservices-benchmark.git
cd skripsi-microservices-benchmark
```
*(Catatan: URL GitHub bisa disesuaikan dengan milik Anda).*

---

## 6. Environment Configuration

Seluruh pengaturan disuplai melalui file `docker-compose.yml` via *Environment Variables* agar tidak ada data *hardcoded*.

- `SCENARIO`: Mode pengujian protokol (`REST_PLAIN`, `REST_KAFKA`, `GRAPHQL_PLAIN`, `GRAPHQL_KAFKA`, `GRPC_PLAIN`, `GRPC_KAFKA`).
- `KAFKA_BROKERS`: Alamat host Kafka dari sisi *container* internal (Nilai: `kafka:9092`).
- `PAYMENT_SERVICE_URL`: URL internal Payment yang dipanggil Order (Nilai: `payment-service`).
- `NOTIFICATION_SERVICE_URL`: URL internal Notification yang dipanggil Payment (Nilai: `notification-service`).
- `DB_HOST`: Alamat database lokal *container* (Contoh: `postgres-order`).
- `DB_USER` / `DB_PASS` / `DB_NAME`: Kredensial masuk PostgreSQL (`user`, `password`, `[service]_db`).

---

## 7. Cara Menjalankan Project

Ikuti perintah berurutan berikut untuk menjalankan ekosistem sistem. Semua dijalankan di *root directory* proyek.

1. **Membangun (*Build*) Image dan Menjalankan Seluruh Container**
   ```bash
   docker compose up -d --build
   ```
2. **Melihat Status Container (Memastikan Semua *Up*)**
   ```bash
   docker ps
   ```
3. **Melihat Log Aplikasi untuk Memastikan Kesiapan**
   ```bash
   docker compose logs -f
   ```
4. **Mematikan Container (*Teardown*) Setelah Pengujian**
   ```bash
   docker compose down
   ```

---

## 8. Struktur Project

- `order/`: Sumber kode spesifik untuk Order Service beserta file `Dockerfile`.
- `payment/`: Sumber kode spesifik untuk Payment Service, dilengkapi logika *Kafka Publisher*.
- `notification/`: Sumber kode spesifik untuk Notification Service, dilengkapi logika *Kafka Consumer*.
- `graphql/`: Menyimpan skema `schema.graphql` sebagai acuan *generator* GraphQL.
- `pb/`: Berisi `service.proto` dan *compiled code* Golang untuk implementasi gRPC.
- `tests/k6/`: Menyimpan enam varian *script load testing* siap pakai untuk k6.
- `prometheus/`: Pengaturan (`prometheus.yml`) untuk proses *scraping* `/metrics` aplikasi Go.
- `grafana/`: Pengaturan penyediaan (*provisioning*) data *source* Grafana otomatis.

---

## 9. Database

Proyek secara kaku mengimplementasikan pola **Database-per-Service**. Tiap *service* memiliki mesin (container) Postgres sendiri untuk mencegah persilangan (*coupling*).
- `order_db`
- `payment_db`
- `notification_db`

### ERD Logikal
*(Tidak ada Foreign Key fisik antar tabel. Relasi adalah relasi bayangan / logikal di level arsitektur)*

```mermaid
erDiagram
    orders ||--o{ payments : "1 to 1 (Logical)"
    payments ||--o{ notification_logs : "1 to 1 (Logical)"

    orders {
        string id PK "UUID"
        string user_id
        string item_id
        int32 quantity
        float64 total_amount
        string shipping_address
        string status
    }

    payments {
        string id PK "UUID"
        string order_id FK "Logical"
        string user_id
        float64 amount
        string payment_method
        string status
    }

    notification_logs {
        uint id PK "BigSerial"
        string payment_id FK "Logical"
        string order_id FK "Logical"
        string user_id
        string status
        string message
    }
```

**Alasan Tipe Data:**
- `UUID`: Digunakan di `orders` dan `payments` untuk meniadakan ketergantungan urutan sentral (terdistribusi mandiri).
- `BigSerial`: Digunakan di `notification_logs` karena log notifikasi bersifat beruntun dan masif. *BigSerial* (Integer Auto-increment) mempercepat I/O *insert* Postgres saat menerima tembakan K6 dan Kafka.
- **AutoMigrate**: Skema di atas diinisialisasi secara mutlak menggunakan fitur `AutoMigrate()` dari `GORM` ketika fungsi `db.Connect` berjalan di dalam `main.go`.

---

## 10. Menjalankan Keenam Skenario

Terdapat 6 skenario. Command di bawah disesuaikan untuk OS Windows (PowerShell/CMD).

### 1. REST
- **SCENARIO**: `REST_PLAIN`
- **Command**:
  ```bash
  set SCENARIO=REST_PLAIN
  docker compose up -d
  k6 run --vus 20 --iterations 5000 --summary-export=hasil_rest_plain_20.json tests/k6/scenario1_rest_plain.js
  # (Beban bertingkat lainnya: --vus 50, --vus 100)
  ```
- **Endpoint**: `http://localhost:8081/order` (HTTP POST)
- **Alur**: K6 → Order → Payment → Notification

### 2. REST + Kafka
- **SCENARIO**: `REST_KAFKA`
- **Command**:
  ```bash
  set SCENARIO=REST_KAFKA
  docker compose up -d
  k6 run --vus 20 --iterations 5000 --summary-export=hasil_rest_kafka_20.json tests/k6/scenario2_rest_kafka.js
  # (Beban bertingkat lainnya: --vus 50, --vus 100)
  ```
- **Endpoint**: `http://localhost:8081/order` (HTTP POST)
- **Alur**: K6 → Order → Payment → Kafka → Notification

### 3. GraphQL
- **SCENARIO**: `GRAPHQL_PLAIN`
- **Command**:
  ```bash
  set SCENARIO=GRAPHQL_PLAIN
  docker compose up -d
  k6 run --vus 20 --iterations 5000 --summary-export=hasil_graphql_plain_20.json tests/k6/scenario3_graphql_plain.js
  # (Beban bertingkat lainnya: --vus 50, --vus 100)
  ```
- **Endpoint**: `http://localhost:8082/query` (HTTP POST - JSON Body)
- **Alur**: K6 → Order → Payment → Notification

### 4. GraphQL + Kafka
- **SCENARIO**: `GRAPHQL_KAFKA`
- **Command**:
  ```bash
  set SCENARIO=GRAPHQL_KAFKA
  docker compose up -d
  k6 run --vus 20 --iterations 5000 --summary-export=hasil_graphql_kafka_20.json tests/k6/scenario4_graphql_kafka.js
  # (Beban bertingkat lainnya: --vus 50, --vus 100)
  ```
- **Endpoint**: `http://localhost:8082/query` (HTTP POST - JSON Body)
- **Alur**: K6 → Order → Payment → Kafka → Notification

### 5. gRPC
- **SCENARIO**: `GRPC_PLAIN`
- **Command**:
  ```bash
  set SCENARIO=GRPC_PLAIN
  docker compose up -d
  k6 run --vus 20 --iterations 5000 --summary-export=hasil_grpc_plain_20.json tests/k6/scenario5_grpc_plain.js
  # (Beban bertingkat lainnya: --vus 50, --vus 100)
  ```

### 6. gRPC + Kafka
- **SCENARIO**: `GRPC_KAFKA`
- **Command**:
  ```bash
  set SCENARIO=GRPC_KAFKA
  docker compose up -d
  k6 run --vus 20 --iterations 5000 --summary-export=hasil_grpc_kafka_20.json tests/k6/scenario6_grpc_kafka.js
  # (Beban bertingkat lainnya: --vus 50, --vus 100)
  ```
- **Endpoint**: `http://localhost:8082/query` (HTTP POST - JSON Body)
- **Alur**: K6 → Order → Payment → Kafka → Notification

### 5. gRPC
- **SCENARIO**: `GRPC_PLAIN`
- **Command**:
  ```bash
  set SCENARIO=GRPC_PLAIN
  docker compose up -d --build
  k6 run -e VUS=20 -e ITERATIONS=5000 tests/k6/scenario5_grpc_plain.js
  ```
- **Endpoint**: `localhost:8083` (Protobuf Stream)
- **Alur**: K6 → Order → Payment → Notification

### 6. gRPC + Kafka
- **SCENARIO**: `GRPC_KAFKA`
- **Command**:
  ```bash
  set SCENARIO=GRPC_KAFKA
  docker compose up -d --build
  k6 run -e VUS=20 -e ITERATIONS=5000 tests/k6/scenario6_grpc_kafka.js
  ```
- **Endpoint**: `localhost:8083` (Protobuf Stream)
- **Alur**: K6 → Order → Payment → Kafka → Notification

---

## 11. Pengujian

Rancangan metodologi eksperimen diimplementasikan dalam 4 tahap untuk mendeteksi kinerja saat normal hingga sistem tumbang:

1. **Baseline Load Test (20 Virtual Users, 5000 Request)**
   - *Tujuan*: Mengukur pergerakan normal (*baseline*) latensi dan konsumsi CPU saat sistem berjalan sehat.
2. **Incremental Load Test (50 Virtual Users, 5000 Request)**
   - *Tujuan*: Memaksa sistem bekerja sedikit lebih berat. Protobuf (gRPC) biasanya akan menunjukkan *CPU efficiency* yang sangat kental pada tahapan ini dibanding JSON (REST/GraphQL).
3. **Stress Test (100 Virtual Users, 5000 Request)**
   - *Tujuan*: Mengetes beban jenuh. Menguji toleransi antrean jaringan, batas *pool* koneksi, dan mengukur lonjakan drastis (*spike*) *Error Rate*.
4. **Failover Test**
   - *Tujuan*: Memvalidasi ketahanan antrean ketika layanan Notification mati. Khusus Kafka, skenario diharapkan berhasil (Pesan ditahan di dalam broker Kafka).

---

## 12. Cara Menjalankan Benchmark

Untuk mereplikasi penelitian dengan hasil yang valid dan bersih dari memori *cache*, ikuti petunjuk ketat ini secara bertahap:

1. Jalankan `set SCENARIO=REST_PLAIN` (Contoh).
2. Jalankan `docker compose up -d --build`.
3. Tunggu ±10 detik hingga seluruh *service healthy* (`docker ps`).
4. Jalankan skrip k6 (Tahap 1, misal: `k6 run -e VUS=20 -e ITERATIONS=5000 ...`).
5. Simpan log k6 ke dalam file eksternal (lihat Bab 13).
6. Ulangi instruksi nomor 4 untuk tahap beban 50 dan 100 VU.
7. Jalankan perintah pembersihan penuh: `docker compose down`.
8. Tunggu minimal 30 detik untuk me-reset alokasi memori sistem host.
9. Lanjutkan ke Skenario berikutnya (Ulangi kembali dari tahap 1).

---

## 13. Menyimpan Hasil Benchmark

Script k6 dapat dimintakan untuk mengekspor data komprehensif ke format JSON agar lebih mudah diimpor ke aplikasi Analisis Statistik (misal: Excel/SPSS). 

Tambahkan ekstensi `--summary-export` saat memanggil K6:
```bash
# Simpan hasil untuk VUS 20 pada REST PLAIN
k6 run -e VUS=20 -e ITERATIONS=5000 --summary-export=hasil_rest_plain_20vu.json tests/k6/scenario1_rest_plain.js
```
File `hasil_rest_plain_20vu.json` akan otomatis disimpan di root folder dan memuat rekapan dari metrik: `http_req_duration` (P50, P95, P99), `http_req_failed` (Error Rate), dan iterasi *throughput* total.

---

## 14. Monitoring

### Docker Stats (Command Line CLI)
Jalankan satu tab *command prompt* terpisah untuk memantau konsumsi sumber daya *container* per sepersekian detik:
```bash
docker stats --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}"
```

### Grafana & Prometheus (Visual)
Setiap aplikasi (Order, Payment, Notification) mengekspor `/metrics` pada port `9091`. Data tersebut dikeruk (`scrape`) oleh Prometheus setiap 5 detik.

- Akses Antarmuka Grafana: Buka browser dan arahkan ke `http://localhost:3000` (Masuk otomatis tanpa akun, datasource `Prometheus` sudah *pre-provisioned*).
- **Query Prometheus** (Ketikkan ke dalam panel Grafana untuk divisualisasi):
  - **CPU Usage:** `rate(process_cpu_seconds_total{job="order-service"}[1m])`
  - **Memory Usage:** `process_resident_memory_bytes{job="order-service"}`
  - **Network Usage:** (Untuk network dari luar kontainer, disarankan menarik dari cadvisor jika dikonfigurasi, atau metrik golang internal).

---

## 15. Failover Test

Pengujian failover ditujukan untuk membuktikan fungsi toleransi kegagalan Kafka secara nyata (Sesuai Tahap 4 Metodologi).

1. Jalankan `docker compose up -d` dengan opsi SCENARIO berbasis KAFKA (Contoh: `REST_KAFKA`).
2. Mulai eksekusi k6 secara terus-menerus (Contoh: 100 VUs).
3. **Tepat di detik ke-5 saat k6 berjalan**, matikan *Notification Service*:
   ```bash
   docker stop program-notification-service-1
   ```
4. **Tepat di detik ke-15**, nyalakan kembali *Notification Service*:
   ```bash
   docker start program-notification-service-1
   ```
5. **Kondisi yang Diharapkan**:
   - Skrip k6 harusnya **tidak menghasilkan Error / 0% Fail**. Ini dikarenakan *Payment Service* tetap sukses melempar *request* tersebut dan Kafka menyimpan pesannya dengan aman di dalam *broker*. Layanan *Notification Service* yang baru saja dihidupkan ulang akan seketika menyedot sisa pesan yang tertunda (tidak ada data yang hilang).
6. **PENTING UNTUK GRAPHQL**: Karena spesifikasi standar GraphQL yang **selalu** mengembalikan respons HTTP 200 OK (Passed) meskipun *backend* sedang mati/error, hasil ekspor *summary* k6 tidak dapat diandalkan untuk membaca metrik kegagalan secara akurat. Oleh karena itu, validasi utama untuk skenario *failover GraphQL* di sidang harus dilampirkan menggunakan *screenshot* total perhitungan *database* akhir yang mencapai jumlah utuh 5000 data:
   ```bash
   docker exec program-postgres-notification-1 psql -U user -d notification_db -c "SELECT count(*) FROM notification_logs;"
   ```
7. Pada skenario polos (Tanpa Kafka), k6 akan langsung mendeteksi lonjakan drastis *Error Rate* (kecuali GraphQL yang akan terlihat *passed* 100% padahal 2.000+ data lenyap di *database*) karena *Payment Service* gagal melakukan RPC/HTTP *call* langsung ke *Notification Service* yang sedang dimatikan.

---

## 16. Validasi Sebelum Benchmark

Pastikan seluruh kriteria ini disilang (*checked*) sebelum mengambil hasil rekaman metrik:
- [x] Seluruh *container* berstatus Up (10 layanan total).
- [x] Database kosong/ter-reset (terjadi jika selalu men-*down* cluster di akhir pengujian).
- [x] Kafka Connected tanpa berulang kali *Restart*.
- [x] Prometheus Connected, *Target Endpoint* `9091` berstatus *UP*.
- [x] Grafana Connected.
- [x] Endpoint utama (Order Service) dapat diakses dan merespons.
- [x] Payload 100% identik di keenam skenario (*padding* ±900 Bytes).
- [x] Logika internal (*Business logic*) identik.
- [x] Parameter *timeout* seragam di semua titik (5 Detik).
- [x] Kebijakan panggil ulang (*Retry Policy*) seragam (Di-set `MaxAttempts: 1` alias Tidak Ada Retry).
- [x] Jumlah *Query* ke Database sama pada setiap protokol.

---

## 17. Replikasi Penelitian

Bagi dosen pembimbing, penguji, maupun peneliti lanjutan yang berencana mereplikasi hasil eksperimen secara independen:
1. Jalankan *tools* monitoring dan siapkan *spreadsheet* kosong.
2. Atur lingkungan ke skenario 1 (`REST_PLAIN`).
3. Lakukan tembakan k6 untuk konfigurasi beban `VUS=20`. Simpan (Export JSON) dan catat *Latency*, CPU, Memory di *spreadsheet*.
4. Lakukan hal yang sama untuk konfigurasi `VUS=50` dan `VUS=100`.
5. Sangat disarankan **mengulang setiap tes sebanyak tiga (3) kali (Trial 1, 2, 3)** lalu menarik nilai Rata-Rata Tengah untuk mereduksi efek bias latar belakang sistem OS Windows.
6. Hancurkan kontainer, lalu pidah ke skenario 2, 3, 4, 5, 6 dengan prosedur nomor 3-5 yang sama.
7. Analisis hasil di bagian akhir dan tarik perbandingan secara deskriptif komparatif.

---

## 18. Troubleshooting

Jika menemui kegagalan saat menjalankan langkah-langkah instalasi atau eksekusi:

- **Docker gagal build**: Kemungkinan isu akses. Pastikan `Docker Desktop` aktif, `wsl --update` sudah dijalankan, dan Anda memiliki akses admin.
- **Kafka tidak connect / Crash terus**: Mesin WSL2 Windows kehabisan RAM. Buat file `.wslconfig` dan atur memori alokasi minimum ke `4GB` atau `8GB`.
- **PostgreSQL belum siap (K6 terlanjur jalan)**: PostgreSQL butuh ~5 detik inisialisasi awal. Biasakan beri jarak ±10 detik dari `docker compose up` ke `k6 run`.
- **Port sudah digunakan (Address already in use)**: Port `8080`, `5432`, dll sudah dipakai proses lain. Matikan proses tersebut atau pastikan Anda menjalankan `docker compose down` sebelum berganti skenario.
- **Container restart terus**: Cek langsung log kontainer bermasalah (misal: `docker compose logs order-service`). Kemungkinan isu koneksi *database* akibat salah *Environment Variable*.
- **k6 tidak ditemukan**: Pastikan binary k6 sudah diregistrasi ke `PATH` Windows. Restart terminal setelah *install*.
- **Grafana tidak dapat diakses**: Grafana butuh waktu memuat web server internalnya. Tunggu ±5 detik.
- **Prometheus tidak mengumpulkan metric**: Buka konfigurasi `prometheus.yml` dan pastikan nama `host` yang dilacak adalah `order-service:9091`, bukan `localhost:9091` karena ia di dalam *network bridge* docker.

---

<br>

# 19. Laporan Audit Implementasi Metodologi (System Generated)
*Sebagai bentuk pertanggungjawaban penyelarasan implementasi sesuai kaidah keadilan (fairness) benchmark, berikut hasil audit menyeluruh antara README.md dan kode dasar:*

**A. Ketidaksesuaian yang Ditemukan (Sebelum Audit)**
1. **Script k6 kaku (hardcoded)**: Skrip lama menekan target konstan di `100 VUs` sehingga tidak mendukung metodologi (20 VU, 50 VU, 100 VU) secara dinamis.
2. **Standardisasi Penyimpanan Metrik**: Tidak ada argumen `--summary-export` pada dokumentasi, yang mempersulit dosen/penguji melakukan proses verifikasi data ekspor (hanya *screenshot* semata).
3. **Ketidakseragaman Ekspor Metrik**: Monitoring CPU dan Memory sangat bergantung pada *cAdvisor* yang kurang merepresentasikan interaksi "Go Routine" internal dari setiap protokol.
4. **Timeout Tidak Konsisten**: Komunikasi REST, GraphQL, dan gRPC internal Go sebelumnya dijalankan menggunakan pengaturan *default* HTTP yang berisiko membuat permintaan menggantung berlama-lama tanpa interupsi, merusak data error rate.

**B. Perubahan yang Dilakukan (Resolusi)**
1. Merombak *source code* keenam skrip k6 untuk membaca *Environment Variables* (`__ENV.VUS` & `__ENV.ITERATIONS`).
2. Menambahkan fitur `--summary-export` pada bagian tutorial k6 di `README.md`.
3. Merefaktor aplikasi Golang `main.go` di seluruh *service* dengan menyuntikkan `promhttp` dan membuka *endpoint* `/metrics` (Port `9091`) untuk dipantau secara langsung oleh *Prometheus*.
4. Menerapkan *explicit Timeout limit* (5 Detik) pada setiap komponen *http.Client*, *grpc.Context*, dan *kafka.Writer* (Beserta setelan percobaan maksimum `MaxAttempts=1`).
5. Merombak file `README.md` secara radikal agar mencakup 18 bab deskriptif metodologis secara presisi sesuai kondisi perombakan kode terbaru.

**C. Bagian yang Perlu Perhatian Khusus**
- Metode GraphQL membutuhkan paket variabel *camelCase* secara idiomatis (e.g., `paymentId`) di *resolver*-nya, sedangkan gRPC/REST menggunakan *snake_case* (e.g., `payment_id`). Namun hal ini sepenuhnya wajar karena yang diukur dalam *benchmark* (lewat *network usage*) adalah efisiensi algoritma pengkodingan protokol tersebut secara absolut. *Payload string bytes* di semua sisi sudah disamakan rata lewat injeksi `payload_padding` ±900 Bytes.
- Disarankan untuk menjalankan pengujian di perangkat keras (Laptop/PC) yang tidak sedang membuka beban sekunder (Browser/Aplikasi berat) karena limitasi OS Windows dalam penjadwalan *Thread* dapat mengganggu latensi *P99* pada *Microservices*.
