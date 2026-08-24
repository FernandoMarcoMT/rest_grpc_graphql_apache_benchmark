import http from 'k6/http';
import { check } from 'k6';

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    shared_iter_scenario: {
      executor: 'shared-iterations',
      vus: __ENV.VUS ? parseInt(__ENV.VUS) : 20,
      iterations: __ENV.ITERATIONS ? parseInt(__ENV.ITERATIONS) : 5000,
      maxDuration: '10m',
    },
  },
};

const padding = "x".repeat(900);
const payload = JSON.stringify({
  user_id: "usr_123",
  item_id: "itm_456",
  quantity: 2,
  total_amount: 150000.0,
  shipping_address: "Jl. Pegangsaan Timur No. 56",
  payload_padding: padding
});

export default function () {
  const res = http.post('http://localhost:8081/order', payload, {
    headers: { 'Content-Type': 'application/json' },
  });
  check(res, { 'status is 200': (r) => r.status === 200 });
}
