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
const query = `
  mutation($input: CreateOrderInput!) {
    createOrder(input: $input) {
      orderId
      status
    }
  }
`;
const variables = {
  input: {
    userId: "usr_123",
    itemId: "itm_456",
    quantity: 2,
    totalAmount: 150000.0,
    shippingAddress: "Jl. Pegangsaan Timur No. 56",
    payloadPadding: padding
  }
};
const payload = JSON.stringify({ query, variables });

export default function () {
  const res = http.post('http://localhost:8082/query', payload, {
    headers: { 'Content-Type': 'application/json' },
  });
  check(res, { 'status is 200': (r) => r.status === 200 });
}
