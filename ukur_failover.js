/**
 * ukur_failover.js — pengujian failover: matikan notification-service pada
 * detik ke-5 setelah k6 mulai, nyalakan lagi pada detik ke-15, lalu
 * verifikasi jumlah baris notification_logs di DB setelah consumer Kafka
 * (kalau ada) menyelesaikan antrean.
 *
 * Cara pakai (jalankan SETELAH `docker compose up -d` dengan SCENARIO yang benar):
 *   node ukur_failover.js <NAMA_SKENARIO> <path_skrip_k6>
 *
 * VU tetap 100, iterasi tetap 5000 (desain pengujian failover).
 * Hasil ditambahkan ke failover_summary.csv, ringkasan k6 disimpan ke
 * failover_<skenario>.json
 */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const http = require('http');

const [, , SKENARIO, SKRIP] = process.argv;
if (!SKENARIO || !SKRIP) {
  console.error('Pemakaian: node ukur_failover.js <NAMA_SKENARIO> <path_skrip_k6>');
  process.exit(1);
}
const VUS = '100';
const ITERASI = process.env.ITERATIONS || '5000';
const PROM = 'http://localhost:9090';
const LAYANAN = ['order-service', 'payment-service', 'notification-service'];
const CSV = 'failover_summary.csv';
const BATAS_CPU = 0.5; // sesuai limit di docker-compose.yml

const get = (url) => new Promise((res, rej) => {
  http.get(url, (r) => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); })
      .on('error', rej);
});

const puncak = async (promql, t0, t1) => {
  const url = `${PROM}/api/v1/query_range?query=${encodeURIComponent(promql)}` +
              `&start=${t0}&end=${t1}&step=1`;
  const j = await get(url);
  if (j.status !== 'success' || !j.data.result.length) return null;
  let max = 0, ada = false;
  for (const s of j.data.result)
    for (const [, v] of s.values) {
      const n = parseFloat(v);
      if (!isNaN(n)) { ada = true; if (n > max) max = n; }
    }
  return ada ? max : null;
};

const tidur = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  // --- 1. pastikan Prometheus siap dan target UP ---
  let tgt;
  try { tgt = await get(`${PROM}/api/v1/targets`); }
  catch { console.error('[GAGAL] Prometheus tidak terjangkau di ' + PROM); process.exit(1); }
  const aktif = tgt.data.activeTargets.filter(t => LAYANAN.includes(t.labels.job));
  const mati = aktif.filter(t => t.health !== 'up').map(t => t.labels.job);
  console.log(`[CEK] target layanan UP: ${aktif.length - mati.length}/${LAYANAN.length}`);
  if (mati.length) { console.error('[GAGAL] target belum UP: ' + mati.join(', ')); process.exit(1); }

  // --- 2. cari container notification-service & postgres-notification ---
  let notifContainer, notifDbContainer;
  try {
    notifContainer = execSync('docker compose ps -q notification-service').toString().trim();
    notifDbContainer = execSync('docker compose ps -q postgres-notification').toString().trim();
  } catch (e) { console.error('[GAGAL] tidak bisa mencari container: ' + e.message); process.exit(1); }
  if (!notifContainer || !notifDbContainer) {
    console.error('[GAGAL] container notification-service/postgres-notification tidak ditemukan (pastikan docker compose up -d sudah jalan)');
    process.exit(1);
  }

  // --- 3. kosongkan notification_logs supaya hitungan akhir bersih ---
  try {
    execSync(`docker exec ${notifDbContainer} psql -U user -d notification_db -c "TRUNCATE TABLE notification_logs;"`, { stdio: 'inherit' });
  } catch (e) {
    console.error('[GAGAL] tidak bisa TRUNCATE notification_logs: ' + e.message);
    process.exit(1);
  }

  // --- 4. jalankan k6 sambil menjadwalkan gangguan pada notification-service ---
  const t0 = Math.floor(Date.now() / 1000);
  console.log(`[JALAN] k6 failover  skenario=${SKENARIO}  VUS=${VUS}  iterasi=${ITERASI}`);
  const json = `failover_${SKENARIO.toLowerCase()}.json`;

  const timerMati = setTimeout(() => {
    console.log('[GANGGUAN] detik ke-5: notification-service DIMATIKAN');
    try { execSync(`docker stop ${notifContainer}`, { stdio: 'inherit' }); }
    catch (e) { console.error('[GAGAL] docker stop: ' + e.message); }
  }, 5000);
  const timerNyala = setTimeout(() => {
    console.log('[PULIH]    detik ke-15: notification-service DINYALAKAN');
    try { execSync(`docker start ${notifContainer}`, { stdio: 'inherit' }); }
    catch (e) { console.error('[GAGAL] docker start: ' + e.message); }
  }, 15000);

  const kode = await new Promise((resolve) => {
    const p = spawn('k6', ['run', '-e', `VUS=${VUS}`, '-e', `ITERATIONS=${ITERASI}`,
                           `--summary-export=${json}`, SKRIP],
                    { stdio: 'inherit', shell: true });
    p.on('exit', (code) => resolve(code));
  });
  clearTimeout(timerMati);
  clearTimeout(timerNyala);
  // jaga-jaga: kalau k6 selesai sebelum detik ke-15, pastikan tetap dinyalakan lagi
  try { execSync(`docker start ${notifContainer}`, { stdio: 'ignore' }); } catch { /* sudah nyala */ }

  if (kode !== 0) console.log(`[PERINGATAN] k6 keluar dengan kode ${kode} (wajar kalau ini skenario PLAIN yang memang gagal saat gangguan; lanjut)`);
  const t1 = Math.floor(Date.now() / 1000);
  const fromMs = (t0 - 5) * 1000, toMs = (t1 + 10) * 1000;

  // --- 5. tunggu consumer Kafka (kalau ada) menyelesaikan antrean + scrape terakhir ---
  console.log('[TUNGGU] 15 detik agar consumer Kafka & scrape terakhir tercatat...');
  await tidur(15000);

  // --- 6. hitung baris notification_logs akhir ---
  let jumlahDb = '-';
  try {
    const out = execSync(`docker exec ${notifDbContainer} psql -U user -d notification_db -t -c "SELECT count(*) FROM notification_logs;"`).toString();
    jumlahDb = out.trim();
  } catch (e) {
    console.error('[GAGAL] tidak bisa menghitung notification_logs: ' + e.message);
  }
  const dataHilang = jumlahDb === '-' || isNaN(parseInt(jumlahDb)) ? '-' : (parseInt(ITERASI) - parseInt(jumlahDb));
  console.log(`[DB] baris notification_logs = ${jumlahDb}  (data hilang = ${dataHilang})`);

  // --- 7. ambil peak CPU/memori per layanan dari Prometheus ---
  const baris = [];
  console.log(`\n[WAKTU] from=${fromMs}  to=${toMs}   <-- pakai angka ini untuk render PNG Grafana`);
  console.log(`[HASIL] jendela ukur ${t1 - t0} detik\n`);
  console.log('  layanan                 peak CPU (core)   % dari 0,5 core   peak memori (MB)');
  for (const job of LAYANAN) {
    const cpu = await puncak(`rate(process_cpu_seconds_total{job="${job}"}[15s])`, t0, t1);
    const mem = await puncak(`process_resident_memory_bytes{job="${job}"}`, t0, t1);
    const cpuS = cpu === null ? '-' : cpu.toFixed(4);
    const pctS = cpu === null ? '-' : (cpu / BATAS_CPU * 100).toFixed(1);
    const memS = mem === null ? '-' : (mem / 1048576).toFixed(2);
    console.log(`  ${job.padEnd(22)} ${cpuS.padStart(13)} ${pctS.padStart(17)} ${memS.padStart(18)}`);
    baris.push({ job, cpu: cpuS, pct: pctS, mem: memS });
  }

  // --- 8. ambil error rate dari ringkasan k6 ---
  let errorRate = '-', avg = '-', p95 = '-', p99 = '-', max = '-';
  try {
    const summary = JSON.parse(fs.readFileSync(json, 'utf8'));
    const c = summary.metrics.checks;
    if (c) errorRate = (c.fails / (c.passes + c.fails) * 100).toFixed(2);
    const dur = summary.metrics.http_req_duration || summary.metrics.grpc_req_duration;
    if (dur) {
      avg = dur.avg?.toFixed(2) ?? '-';
      p95 = dur['p(95)']?.toFixed(2) ?? '-';
      p99 = dur['p(99)']?.toFixed(2) ?? '-';
      max = dur.max?.toFixed(2) ?? '-';
    }
  } catch (e) { console.error('[PERINGATAN] tidak bisa membaca ringkasan k6: ' + e.message); }

  // --- 9. tulis CSV ---
  if (!fs.existsSync(CSV))
    fs.writeFileSync(CSV, 'Skenario,VU,Layanan,PeakCPU_core,PeakCPU_persen_dari_0.5core,PeakMemori_MB,ErrorRate_persen,Avg_ms,P95_ms,P99_ms,Max_ms,NotifLogs_DB,DataHilang,Durasi_detik,From_epoch_ms,To_epoch_ms\n');
  for (const b of baris)
    fs.appendFileSync(CSV, `${SKENARIO},${VUS},${b.job},${b.cpu},${b.pct},${b.mem},${errorRate},${avg},${p95},${p99},${max},${jumlahDb},${dataHilang},${t1 - t0},${fromMs},${toMs}\n`);
  console.log(`\n[SIMPAN] ditambahkan ke ${CSV}`);
  console.log(`[SIMPAN] ringkasan k6 di ${json}`);
  console.log('\n[PENTING] jangan `docker compose down` sebelum baris di atas muncul.');
})();
