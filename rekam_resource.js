const { execSync } = require('child_process');
const fs = require('fs');

// Nama file CSV yang akan dihasilkan
const filename = `resource_usage_log.csv`;

// Tulis header (Hanya jika file baru)
fs.writeFileSync(filename, "Timestamp,Container,CPU_Percent,Memory_Usage,Network_IO\n");

console.log(`\x1b[32m[START]\x1b[0m Memulai monitoring Docker Stats...`);
console.log(`Data raw akan disimpan secara real-time ke dalam file: \x1b[33m${filename}\x1b[0m`);
console.log(`Tekan \x1b[31mCtrl + C\x1b[0m untuk berhenti mencatat.\n`);

// Looping setiap 2 detik
setInterval(() => {
    try {
        // Eksekusi docker stats tanpa streaming, ambil format raw
        const output = execSync('docker stats --no-stream --format "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.NetIO}}"').toString();
        const timestamp = new Date().toISOString();
        const lines = output.trim().split('\n');
        
        lines.forEach(line => {
            if (line) {
                // Pecah menggunakan pemisah pipe (|) untuk menghindari bentrok koma
                const parts = line.split('|');
                if (parts.length === 4) {
                    const container = parts[0].trim();
                    const cpu = parts[1].trim();
                    const memory = parts[2].trim();
                    const network = parts[3].trim();
                    
                    // Format ke standar CSV
                    const csvLine = `${timestamp},${container},${cpu},"${memory}","${network}"\n`;
                    fs.appendFileSync(filename, csvLine);
                }
            }
        });
    } catch (e) {
        // Abaikan error (biasanya karena container sedang proses down/up)
    }
}, 2000); // 2000 ms = 2 detik
