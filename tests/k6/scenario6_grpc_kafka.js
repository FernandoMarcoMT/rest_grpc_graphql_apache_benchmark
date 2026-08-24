import grpc from 'k6/net/grpc';
import { check } from 'k6';

const client = new grpc.Client();
client.load(['../../pb'], 'service.proto');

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

export default function () {
  if (!client.isConnected) {
    client.connect('localhost:8083', { plaintext: true });
  }

  const data = {
    user_id: "usr_123",
    item_id: "itm_456",
    quantity: 2,
    total_amount: 150000.0,
    shipping_address: "Jl. Pegangsaan Timur No. 56",
    payload_padding: padding
  };

  const response = client.invoke('pb.OrderService/CreateOrder', data);

  check(response, {
    'status is OK': (r) => r && r.status === grpc.StatusOK,
  });
}
