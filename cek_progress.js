/**
 * cek_progress.js — melihat sampai mana pengujian sudah berjalan, lalu mencetak
 * perintah untuk melanjutkan dari titik terakhir. Aman dijalankan kapan saja.
 *
 *   node cek_progress.js
 */
const fs = require('fs');
const SK = [
  ['REST_PLAIN',    'tests/k6/scenario1_rest_plain.js'],
  ['REST_KAFKA',    'tests/k6/scenario2_rest_kafka.js'],
  ['GRAPHQL_PLAIN', 'tests/k6/scenario3_graphql_plain.js'],
  ['GRAPHQL_KAFKA', 'tests/k6/scenario4_graphql_kafka.js'],
  ['GRPC_PLAIN',    'tests/k6/scenario5_grpc_plain.js'],
  ['GRPC_KAFKA',    'tests/k6/scenario6_grpc_kafka.js'],
];
const baca = (f) => fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
const csvBeban = baca('resource_summary.csv');
const csvFail  = baca('failover_summary.csv');
const png = fs.existsSync('grafik_resource') ? fs.readdirSync('grafik_resource') : [];

const adaBaris = (csv, sk, vu) => csv.split('\n').some(l => {
  const c = l.split(',');
  return c[0] === sk && (vu === undefined || c[1] === String(vu));
});
const adaPng = (nama) => png.some(f => f === nama && fs.statSync('grafik_resource/' + f).size > 10240);

console.log('\n================ KEMAJUAN PENGUJIAN ================\n');
console.log('  Skenario         20VU 50VU 100VU  FAIL   PNG(5)  status');
let lanjutDari = null;
for (const [sk, skrip] of SK) {
  const b = [20, 50, 100].map(v => adaBaris(csvBeban, sk, v));
  const f = adaBaris(csvFail, sk);
  const p = [`${sk}_beban_cpu.png`, `${sk}_beban_memori.png`, `${sk}_100vu_cpu.png`,
             `${sk}_failover_cpu.png`, `${sk}_failover_memori.png`].filter(adaPng).length;
  const utuh = b.every(Boolean) && f && p === 5;
  const kosong = !b.some(Boolean) && !f && p === 0;
  const status = utuh ? 'SELESAI' : (kosong ? 'belum' : '>>> BELUM TUNTAS <<<');
  if (!utuh && !lanjutDari) lanjutDari = [sk, skrip, b, f, p];
  console.log('  %s  %s  %s   %s   %s   %s/5     %s',
    sk.padEnd(15), b[0] ? ' OK ' : ' -  ', b[1] ? ' OK ' : ' -  ',
    b[2] ? ' OK ' : ' -  ', f ? ' OK ' : ' -  ', p, status);
}
console.log('\n  Berkas k6 : %d/18 hasil_*.json, %d/6 failover_*.json',
  fs.readdirSync('.').filter(f => /^hasil_.*\.json$/.test(f)).length,
  fs.readdirSync('.').filter(f => /^failover_.*\.json$/.test(f)).length);
console.log('  PNG       : %d/30', png.filter(f => f.endsWith('.png')).length);
console.log('  Arsip lama: %s', fs.existsSync('hasil_lama') ? 'ADA' : '*** BELUM DIBUAT ***');

if (!lanjutDari) {
  console.log('\n  >>> SEMUA SKENARIO TUNTAS. Tidak ada yang perlu diulang. <<<\n');
} else {
  const [sk, skrip, b, f, p] = lanjutDari;
  console.log('\n================ LANJUTKAN DARI SINI ================\n');
  console.log('  Skenario berikutnya: %s\n', sk);
  const sebagian = b.some(Boolean) || f || p > 0;
  if (sebagian) {
    console.log('  PERHATIAN: skenario ini setengah jalan. Hapus dulu baris %s di kedua CSV,', sk);
    console.log('             lalu hapus PNG %s_*.png, dan ulangi skenario ini dari awal.\n', sk);
  }
  console.log('  set SCENARIO=%s', sk);
  console.log('  docker compose up -d --build');
  console.log('  timeout /t 20');
  console.log('  node ukur_resource.js %s 20  %s', sk, skrip);
  console.log('  node ukur_resource.js %s 50  %s', sk, skrip);
  console.log('  node ukur_resource.js %s 100 %s', sk, skrip);
  console.log('  REM  --> ambil PNG beban dulu, baru:');
  console.log('  docker compose down & timeout /t 30\n');
  console.log('  set SCENARIO=%s', sk);
  console.log('  docker compose up -d');
  console.log('  timeout /t 20');
  console.log('  node ukur_failover.js %s %s', sk, skrip);
  console.log('  REM  --> ambil PNG failover dulu, baru:');
  console.log('  docker compose down & timeout /t 30\n');
}
