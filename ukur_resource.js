/**
 * ukur_resource.js — mengukur peak CPU & memori tiap skenario benchmark.
 *
 * Cara pakai (jalankan SETELAH `docker compose up -d` dengan SCENARIO yang benar):
 *   node ukur_resource.js <NAMA_SKENARIO> <VUS> <path_skrip_k6>
 *
 * Contoh:
 *   set SCENARIO=REST_PLAIN
 *   docker compose up -d
 *   node ukur_resource.js REST_PLAIN 20 tests/k6/scenario1_rest_plain.js
 *
 * Hasil ditambahkan ke resource_summary.csv
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');

const [, , SKENARIO, VUS, SKRIP] = process.argv;
if (!SKENARIO || !VUS || !SKRIP) {
  console.error('Pemakaian: node ukur_resource.js <NAMA_SKENARIO> <VUS> <path_skrip_k6>');
  process.exit(1);
}
const ITERASI = process.env.ITERATIONS || '5000';
const PROM = 'http://localhost:9090';
const LAYANAN = ['order-service', 'payment-service', 'notification-service'];
const CSV = 'resource_summary.csv';
const BATAS_CPU = 0.5;                    // sesuai limit di docker-compose.yml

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

  // --- 2. jalankan k6 ---
  const t0 = Math.floor(Date.now() / 1000);
  console.log(`[JALAN] k6  skenario=${SKENARIO}  VUS=${VUS}  iterasi=${ITERASI}`);
  const json = `hasil_${SKENARIO.toLowerCase()}_${VUS}.json`;
  const r = spawnSync('k6', ['run', '-e', `VUS=${VUS}`, '-e', `ITERATIONS=${ITERASI}`,
                             `--summary-export=${json}`, SKRIP],
                      { stdio: 'inherit', shell: true });
  if (r.status !== 0) { console.error('[GAGAL] k6 keluar dengan kode ' + r.status); process.exit(1); }
  const t1 = Math.floor(Date.now() / 1000);
  const fromMs = (t0 - 5) * 1000, toMs = (t1 + 10) * 1000;

  // --- 3. tunggu scrape terakhir masuk ---
  console.log('[TUNGGU] 8 detik agar scrape terakhir tercatat...');
  await tidur(8000);

  // --- 4. ambil puncak per layanan ---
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

  // --- 5. tulis CSV ---
  if (!fs.existsSync(CSV))
    fs.writeFileSync(CSV, 'Skenario,VU,Layanan,PeakCPU_core,PeakCPU_persen_dari_0.5core,PeakMemori_MB,Durasi_detik,From_epoch_ms,To_epoch_ms\n');
  for (const b of baris)
    fs.appendFileSync(CSV, `${SKENARIO},${VUS},${b.job},${b.cpu},${b.pct},${b.mem},${t1 - t0},${fromMs},${toMs}\n`);
  console.log(`\n[SIMPAN] ditambahkan ke ${CSV}`);
  console.log(`[SIMPAN] ringkasan k6 di ${json}`);
  console.log('\n[PENTING] jangan `docker compose down` sebelum baris di atas muncul.');
})();
