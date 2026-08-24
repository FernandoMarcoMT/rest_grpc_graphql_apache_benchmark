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
        if (metrics.http_req_duration) {
            latencyAvg = metrics.http_req_duration.avg;
            latencyP95 = metrics.http_req_duration['p(95)'];
        } else if (metrics.grpc_req_duration) {
            latencyAvg = metrics.grpc_req_duration.avg;
            latencyP95 = metrics.grpc_req_duration['p(95)'];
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
            rps = tps; // Fallback to TPS if reqs rate not found
        }

        // Success Rate
        let passes = metrics.checks && metrics.checks.passes ? metrics.checks.passes : 0;
        let fails = metrics.checks && metrics.checks.fails ? metrics.checks.fails : 0;
        let successRate = 0;
        if (passes + fails > 0) {
            successRate = (passes / (passes + fails)) * 100;
        } else if (metrics.http_req_failed) {
            successRate = (1 - metrics.http_req_failed.value) * 100;
        } else {
            successRate = 100;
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
            successRate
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
    <title>Grafik Hasil Pengujian Skripsi</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600;700&display=swap" rel="stylesheet">
    <style>
        body { font-family: 'Inter', sans-serif; background-color: #0f172a; color: #f8fafc; }
        .glass-panel { background: rgba(30, 41, 59, 0.7); backdrop-filter: blur(12px); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 1rem; }
        .chart-container { position: relative; height: 350px; width: 100%; padding: 1rem; }
    </style>
</head>
<body class="p-8">
    <div class="max-w-7xl mx-auto">
        <header class="mb-10 text-center">
            <h1 class="text-4xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-500 mb-2">Dashboard Analisis Performa Microservices</h1>
            <p class="text-slate-400">Komparasi REST, GraphQL, dan gRPC (Plain vs Kafka)</p>
        </header>

        <!-- LOAD TEST SECTION -->
        <h2 class="text-2xl font-semibold mb-6 border-b border-slate-700 pb-2">1. Pengujian Beban (Load Test)</h2>
        
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-8 mb-12">
            <!-- RPS vs VUs -->
            <div class="glass-panel">
                <h3 class="text-center font-semibold pt-4 text-slate-200">Request per Second (RPS) per Virtual Users</h3>
                <div class="chart-container"><canvas id="rpsChart"></canvas></div>
            </div>

            <!-- TPS vs VUs -->
            <div class="glass-panel">
                <h3 class="text-center font-semibold pt-4 text-slate-200">Throughput (TPS) per Virtual Users</h3>
                <div class="chart-container"><canvas id="tpsChart"></canvas></div>
            </div>
            
            <!-- Latency vs VUs -->
            <div class="glass-panel">
                <h3 class="text-center font-semibold pt-4 text-slate-200">Average Latency (ms) per Virtual Users</h3>
                <div class="chart-container"><canvas id="latencyChart"></canvas></div>
            </div>
        </div>

        <!-- FAILOVER SECTION -->
        <h2 class="text-2xl font-semibold mb-6 border-b border-slate-700 pb-2">2. Pengujian Ketahanan (Failover Test - 100 VUs)</h2>
        <div class="grid grid-cols-1 xl:grid-cols-2 gap-8 mb-12">
            <div class="glass-panel">
                <h3 class="text-center font-semibold pt-4 text-slate-200">Success Rate (%) pada Kondisi Failover</h3>
                <div class="chart-container"><canvas id="failoverSuccessChart"></canvas></div>
            </div>
            <div class="glass-panel">
                <h3 class="text-center font-semibold pt-4 text-slate-200">Request per Second (RPS) pada Kondisi Failover</h3>
                <div class="chart-container"><canvas id="failoverRpsChart"></canvas></div>
            </div>
        </div>
    </div>

    <script>
        const rawData = ${JSON.stringify(data)};
        
        const colors = {
            'REST_PLAIN': 'rgba(239, 68, 68, 1)',   
            'REST_KAFKA': 'rgba(239, 68, 68, 0.5)', 
            'GRAPHQL_PLAIN': 'rgba(168, 85, 247, 1)', 
            'GRAPHQL_KAFKA': 'rgba(168, 85, 247, 0.5)',
            'GRPC_PLAIN': 'rgba(59, 130, 246, 1)',    
            'GRPC_KAFKA': 'rgba(59, 130, 246, 0.5)'
        };

        const loadTestData = rawData.filter(d => d.type === 'Load Test');
        const vusList = [20, 50, 100];
        const scenarios = ['REST_PLAIN', 'REST_KAFKA', 'GRAPHQL_PLAIN', 'GRAPHQL_KAFKA', 'GRPC_PLAIN', 'GRPC_KAFKA'];
        
        const generateDataset = (metricField) => {
            return scenarios.map(scenario => {
                const [proto, queue] = scenario.split('_');
                const dataPoints = vusList.map(vu => {
                    const match = loadTestData.find(d => d.protocol === proto && d.queue === queue && d.vus === vu);
                    return match ? match[metricField] : 0;
                });
                
                return {
                    label: scenario.replace('_', ' + '),
                    data: dataPoints,
                    borderColor: colors[scenario],
                    backgroundColor: colors[scenario],
                    borderWidth: 2,
                    tension: 0.3,
                    borderDash: queue === 'KAFKA' ? [5, 5] : []
                };
            });
        };

        new Chart(document.getElementById('rpsChart'), {
            type: 'line',
            data: { labels: ['20 VUs', '50 VUs', '100 VUs'], datasets: generateDataset('rps') },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.1)' } }, x: { grid: { color: 'rgba(255,255,255,0.1)' } } }, plugins: { legend: { labels: { color: '#fff' } } } }
        });

        new Chart(document.getElementById('tpsChart'), {
            type: 'line',
            data: { labels: ['20 VUs', '50 VUs', '100 VUs'], datasets: generateDataset('tps') },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.1)' } }, x: { grid: { color: 'rgba(255,255,255,0.1)' } } }, plugins: { legend: { labels: { color: '#fff' } } } }
        });

        new Chart(document.getElementById('latencyChart'), {
            type: 'line',
            data: { labels: ['20 VUs', '50 VUs', '100 VUs'], datasets: generateDataset('latencyAvg') },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.1)' } }, x: { grid: { color: 'rgba(255,255,255,0.1)' } } }, plugins: { legend: { labels: { color: '#fff' } } } }
        });

        const failoverData = rawData.filter(d => d.type === 'Failover');
        const getFailoverData = (metricField) => {
            return scenarios.map(scenario => {
                const [proto, queue] = scenario.split('_');
                const match = failoverData.find(d => d.protocol === proto && d.queue === queue);
                return match ? match[metricField] : 0;
            });
        };

        new Chart(document.getElementById('failoverSuccessChart'), {
            type: 'bar',
            data: {
                labels: scenarios.map(s => s.replace('_', ' + ')),
                datasets: [{
                    label: 'Success Rate (%)',
                    data: getFailoverData('successRate'),
                    backgroundColor: scenarios.map(s => colors[s]),
                    borderWidth: 1
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { max: 100, beginAtZero: true, grid: { color: 'rgba(255,255,255,0.1)' } }, x: { grid: { display: false } } }, plugins: { legend: { display: false } } }
        });

        new Chart(document.getElementById('failoverRpsChart'), {
            type: 'bar',
            data: {
                labels: scenarios.map(s => s.replace('_', ' + ')),
                datasets: [{
                    label: 'Request per Second (RPS)',
                    data: getFailoverData('rps'),
                    backgroundColor: scenarios.map(s => colors[s]),
                    borderWidth: 1
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.1)' } }, x: { grid: { display: false } } }, plugins: { legend: { display: false } } }
        });
    </script>
</body>
</html>
`;

fs.writeFileSync(path.join(dir, 'laporan_skripsi_grafik.html'), htmlContent);
console.log('Berhasil memperbarui laporan_skripsi_grafik.html dengan data RPS!');
