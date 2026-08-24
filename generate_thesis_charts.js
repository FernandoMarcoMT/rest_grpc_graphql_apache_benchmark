const fs = require('fs');
const path = require('path');

const dir = __dirname;
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json') && (f.startsWith('hasil_') || f.startsWith('failover_')));

const data = [];

files.forEach(file => {
    try {
        const content = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));

        let type = 'Load Test';
        let protocol = '';
        let queue = '';
        let vus = 0;

        let nameWithoutExt = file.replace('.json', '');
        let parts = nameWithoutExt.split('_');

        if (parts[0] === 'hasil') {
            protocol = parts[1].toUpperCase();
            queue = parts[2].toUpperCase();
            vus = parseInt(parts[3]);
        } else if (parts[0] === 'failover') {
            type = 'Failover';
            protocol = parts[1].toUpperCase();
            queue = parts[2].toUpperCase();
            vus = 100; // Failover is 100 VUs
        }

        const metrics = content.metrics;

        // Latency
        let latencyAvg = 0;
        let latencyP95 = 0;
        let latencyMax = 0;

        if (metrics.http_req_duration) {
            latencyAvg = metrics.http_req_duration.avg || 0;
            latencyP95 = metrics.http_req_duration['p(95)'] || 0;
            latencyMax = metrics.http_req_duration.max || 0;
        } else if (metrics.grpc_req_duration) {
            latencyAvg = metrics.grpc_req_duration.avg || 0;
            latencyP95 = metrics.grpc_req_duration['p(95)'] || 0;
            latencyMax = metrics.grpc_req_duration.max || 0;
        }

        // Throughput (TPS - Iterations)
        let tps = metrics.iterations ? metrics.iterations.rate : 0;

        // Request per Second (RPS)
        let rps = 0;
        if (metrics.http_reqs) {
            rps = metrics.http_reqs.rate;
        } else if (metrics.grpc_reqs) {
            rps = metrics.grpc_reqs.rate;
        } else {
            rps = tps;
        }

        // Success / Error Rate
        let passes = metrics.checks && metrics.checks.passes ? metrics.checks.passes : 0;
        let fails = metrics.checks && metrics.checks.fails ? metrics.checks.fails : 0;
        let successRate = 0;
        let errorRate = 0;
        if (passes + fails > 0) {
            successRate = (passes / (passes + fails)) * 100;
            errorRate = (fails / (passes + fails)) * 100;
        } else if (metrics.http_req_failed) {
            successRate = (1 - metrics.http_req_failed.value) * 100;
            errorRate = metrics.http_req_failed.value * 100;
        } else if (metrics.grpc_req_failed) {
            successRate = (1 - metrics.grpc_req_failed.value) * 100;
            errorRate = metrics.grpc_req_failed.value * 100;
        } else {
            successRate = 100;
            errorRate = 0;
        }

        if (type === 'Failover' && metrics.checks) {
            errorRate = (fails / (passes + fails)) * 100;
        }

        data.push({
            file,
            type,
            protocol,
            queue,
            vus,
            tps,
            rps,
            latencyAvg,
            latencyP95,
            latencyMax,
            errorRate
        });
    } catch (e) {
        console.error("Error parsing", file, e.message);
    }
});

const htmlContent = `
<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Grafik Skripsi Lengkap</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
    <style>
        body { font-family: 'Inter', sans-serif; background-color: #ffffff; color: #1e293b; }
        .chart-container { position: relative; height: 400px; width: 100%; padding: 1rem; border: 1px solid #e2e8f0; border-radius: 8px; background: #fff; margin-bottom: 2rem; }
        .chart-title { text-align: center; font-weight: bold; font-size: 1.1rem; margin-bottom: 1rem; color: #0f172a; }
    </style>
</head>
<body class="p-8 max-w-5xl mx-auto">

    <div class="mb-12">
        <div class="chart-title">Gambar 4.1 Grafik Perbandingan Request Per Second (RPS) pada Beban 20, 50, dan 100 VU</div>
        <div class="chart-container">
            <canvas id="chart4_1"></canvas>
        </div>
    </div>

    <div class="mb-12">
        <div class="chart-title">Gambar 4.2 Grafik Perbandingan Latency Rata-rata (Average) pada Beban 20, 50, dan 100 VU</div>
        <div class="chart-container">
            <canvas id="chart4_2"></canvas>
        </div>
    </div>

    <div class="mb-12">
        <div class="chart-title">Gambar 4.3 Grafik Perbandingan Latency P95 pada Beban 20, 50, dan 100 VU</div>
        <div class="chart-container">
            <canvas id="chart4_3"></canvas>
        </div>
    </div>

    <div class="mb-12">
        <div class="chart-title">Gambar 4.4 Grafik Perbandingan Overhead Latency gRPC terhadap REST dan GraphQL (Skenario Sinkron)</div>
        <div class="chart-container">
            <canvas id="chart4_4"></canvas>
        </div>
    </div>

    <div class="mb-12">
        <div class="chart-title">Gambar 4.5 Grafik Tren Throughput Skenario Kafka terhadap Peningkatan VU (Efek Producer Batching)</div>
        <div class="chart-container">
            <canvas id="chart4_5"></canvas>
        </div>
    </div>

    <div class="mb-12">
        <div class="chart-title">Gambar 4.6 Grafik Perbandingan Error Rate saat Failover Test pada Keenam Skenario</div>
        <div class="chart-container">
            <canvas id="chart4_6"></canvas>
        </div>
    </div>

    <div class="mb-12">
        <div class="chart-title">Gambar 4.7 Grafik Perbandingan Latency P95 dan Maksimum saat Failover Test</div>
        <div class="chart-container">
            <canvas id="chart4_7"></canvas>
        </div>
    </div>

    <script>
        const rawData = ${JSON.stringify(data)};
        
        // Colors for each protocol/queue
        const colors = {
            'REST_PLAIN': '#ef4444',   // Red
            'REST_KAFKA': '#f87171',   // Light Red (dashed)
            'GRAPHQL_PLAIN': '#a855f7', // Purple
            'GRAPHQL_KAFKA': '#c084fc', // Light Purple (dashed)
            'GRPC_PLAIN': '#3b82f6',    // Blue
            'GRPC_KAFKA': '#60a5fa'     // Light Blue (dashed)
        };

        const vusList = [20, 50, 100];
        const allScenarios = ['REST_PLAIN', 'REST_KAFKA', 'GRAPHQL_PLAIN', 'GRAPHQL_KAFKA', 'GRPC_PLAIN', 'GRPC_KAFKA'];
        
        const loadTestData = rawData.filter(d => d.type === 'Load Test');
        const failoverData = rawData.filter(d => d.type === 'Failover');

        Chart.defaults.font.family = "'Inter', sans-serif";
        Chart.defaults.color = '#334155';

        // Helper to generate line datasets for all 6 scenarios
        function generateAllScenariosDataset(metricField) {
            return allScenarios.map(scenario => {
                const [proto, queue] = scenario.split('_');
                return {
                    label: scenario.replace('_', ' + '),
                    data: vusList.map(vu => {
                        const match = loadTestData.find(d => d.protocol === proto && d.queue === queue && d.vus === vu);
                        return match ? match[metricField] : 0;
                    }),
                    borderColor: colors[scenario],
                    backgroundColor: colors[scenario],
                    borderWidth: 3,
                    pointRadius: 5,
                    tension: 0.3,
                    borderDash: queue === 'KAFKA' ? [5, 5] : []
                };
            });
        }

        // ---------------------------------------------------------
        // Gambar 4.1: RPS Semua Skenario
        // ---------------------------------------------------------
        new Chart(document.getElementById('chart4_1'), {
            type: 'line',
            data: {
                labels: ['20 VUs', '50 VUs', '100 VUs'],
                datasets: generateAllScenariosDataset('rps')
            },
            options: { 
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'top' }, tooltip: { mode: 'index', intersect: false } },
                scales: { 
                    y: { beginAtZero: true, title: { display: true, text: 'Request Per Second (RPS)' } },
                    x: { title: { display: true, text: 'Virtual Users (VU)' } }
                } 
            }
        });

        // ---------------------------------------------------------
        // Gambar 4.2: Latency Rata-rata Semua Skenario
        // ---------------------------------------------------------
        new Chart(document.getElementById('chart4_2'), {
            type: 'line',
            data: {
                labels: ['20 VUs', '50 VUs', '100 VUs'],
                datasets: generateAllScenariosDataset('latencyAvg')
            },
            options: { 
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'top' }, tooltip: { mode: 'index', intersect: false } },
                scales: { 
                    y: { beginAtZero: true, title: { display: true, text: 'Average Latency (ms)' } },
                    x: { title: { display: true, text: 'Virtual Users (VU)' } }
                } 
            }
        });

        // ---------------------------------------------------------
        // Gambar 4.3: Latency P95 Semua Skenario
        // ---------------------------------------------------------
        new Chart(document.getElementById('chart4_3'), {
            type: 'line',
            data: {
                labels: ['20 VUs', '50 VUs', '100 VUs'],
                datasets: generateAllScenariosDataset('latencyP95')
            },
            options: { 
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'top' }, tooltip: { mode: 'index', intersect: false } },
                scales: { 
                    y: { beginAtZero: true, title: { display: true, text: 'Latency P95 (ms)' } },
                    x: { title: { display: true, text: 'Virtual Users (VU)' } }
                } 
            }
        });


        // ---------------------------------------------------------
        // Gambar 4.4: Latency Skenario Sinkron (REST_PLAIN, GRAPHQL_PLAIN, GRPC_PLAIN)
        // ---------------------------------------------------------
        const syncScenarios = ['REST_PLAIN', 'GRAPHQL_PLAIN', 'GRPC_PLAIN'];
        new Chart(document.getElementById('chart4_4'), {
            type: 'bar',
            data: {
                labels: ['20 VUs', '50 VUs', '100 VUs'],
                datasets: syncScenarios.map(scenario => {
                    const [proto, queue] = scenario.split('_');
                    return {
                        label: proto,
                        data: vusList.map(vu => {
                            const match = loadTestData.find(d => d.protocol === proto && d.queue === queue && d.vus === vu);
                            return match ? match.latencyAvg : 0;
                        }),
                        backgroundColor: colors[scenario],
                        borderWidth: 1
                    };
                })
            },
            options: { 
                responsive: true, 
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'top' },
                    tooltip: { mode: 'index', intersect: false }
                },
                scales: { 
                    y: { 
                        beginAtZero: true, 
                        title: { display: true, text: 'Average Latency (ms)' }
                    },
                    x: {
                        title: { display: true, text: 'Virtual Users (VU)' }
                    }
                } 
            }
        });

        // ---------------------------------------------------------
        // Gambar 4.5: Throughput Skenario Kafka (REST_KAFKA, GRAPHQL_KAFKA, GRPC_KAFKA)
        // ---------------------------------------------------------
        const kafkaScenarios = ['REST_KAFKA', 'GRAPHQL_KAFKA', 'GRPC_KAFKA'];
        new Chart(document.getElementById('chart4_5'), {
            type: 'line',
            data: {
                labels: ['20 VUs', '50 VUs', '100 VUs'],
                datasets: kafkaScenarios.map(scenario => {
                    const [proto, queue] = scenario.split('_');
                    return {
                        label: proto + ' + KAFKA',
                        data: vusList.map(vu => {
                            const match = loadTestData.find(d => d.protocol === proto && d.queue === queue && d.vus === vu);
                            return match ? match.tps : 0;
                        }),
                        borderColor: colors[scenario],
                        backgroundColor: colors[scenario],
                        borderWidth: 3,
                        pointRadius: 5,
                        tension: 0.3
                    };
                })
            },
            options: { 
                responsive: true, 
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'top' },
                    tooltip: { mode: 'index', intersect: false }
                },
                scales: { 
                    y: { 
                        beginAtZero: true, 
                        title: { display: true, text: 'Throughput (TPS)' }
                    },
                    x: {
                        title: { display: true, text: 'Virtual Users (VU)' }
                    }
                } 
            }
        });

        // ---------------------------------------------------------
        // Gambar 4.6: Error Rate Failover Test
        // ---------------------------------------------------------
        new Chart(document.getElementById('chart4_6'), {
            type: 'bar',
            data: {
                labels: allScenarios.map(s => s.replace('_', ' ')),
                datasets: [{
                    label: 'Error Rate (%)',
                    data: allScenarios.map(scenario => {
                        const [proto, queue] = scenario.split('_');
                        const match = failoverData.find(d => d.protocol === proto && d.queue === queue);
                        return match ? match.errorRate : 0;
                    }),
                    backgroundColor: allScenarios.map(s => colors[s]),
                    borderWidth: 1
                }]
            },
            options: { 
                responsive: true, 
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false }
                },
                scales: { 
                    y: { 
                        beginAtZero: true,
                        max: 100,
                        title: { display: true, text: 'Error Rate (%)' }
                    }
                } 
            }
        });

        // ---------------------------------------------------------
        // Gambar 4.7: Latency P95 dan Maksimum Failover Test
        // ---------------------------------------------------------
        new Chart(document.getElementById('chart4_7'), {
            type: 'bar',
            data: {
                labels: allScenarios.map(s => s.replace('_', ' ')),
                datasets: [
                    {
                        label: 'Latency P95 (ms)',
                        data: allScenarios.map(scenario => {
                            const [proto, queue] = scenario.split('_');
                            const match = failoverData.find(d => d.protocol === proto && d.queue === queue);
                            return match ? match.latencyP95 : 0;
                        }),
                        backgroundColor: '#f59e0b', // Amber
                        borderWidth: 1
                    },
                    {
                        label: 'Latency Maksimum (ms)',
                        data: allScenarios.map(scenario => {
                            const [proto, queue] = scenario.split('_');
                            const match = failoverData.find(d => d.protocol === proto && d.queue === queue);
                            return match ? match.latencyMax : 0;
                        }),
                        backgroundColor: '#ef4444', // Red
                        borderWidth: 1
                    }
                ]
            },
            options: { 
                responsive: true, 
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'top' },
                    tooltip: { mode: 'index', intersect: false }
                },
                scales: { 
                    y: { 
                        beginAtZero: true, 
                        title: { display: true, text: 'Latency (ms)' }
                    }
                } 
            }
        });
    </script>
</body>
</html>
`;

fs.writeFileSync(path.join(dir, 'hasil_grafik_skripsi.html'), htmlContent);
console.log('Berhasil mengenerate hasil_grafik_skripsi.html');
