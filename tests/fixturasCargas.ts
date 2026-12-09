import type { Delivery, Order } from '../src/types.ts';

/** Entrega mínima válida: pendente, sem agendamento. */
export function entrega(parcial: Partial<Delivery> = {}): Delivery {
  return {
    seq: 1,
    name: 'CLIENTE TESTE',
    city: 'NATAL',
    uf: 'RN',
    weightKg: null,
    status: 'pendente',
    note: null,
    observation: null,
    statusAt: null,
    scheduledAt: null,
    reason: null,
    resale: null,
    resaleDate: null,
    lombador: null,
    ...parcial,
  };
}

/** Pedido mínimo válido: caixaria, sem entregas. */
export function pedido(parcial: Partial<Order> = {}): Order {
  return {
    id: 'p1',
    type: 'CXS',
    number: 1,
    revision: 'A',
    route: '',
    shipDate: null,
    deliveryDate: null,
    client: null,
    totalKg: null,
    sourceFile: null,
    pdfFile: null,
    plates: null,
    branchInstruction: null,
    updatedAt: '2026-12-09T08:00:00.000Z',
    deliveries: [],
    ...parcial,
  };
}
