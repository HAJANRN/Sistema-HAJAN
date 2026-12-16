import { baixarPlanilhaPronta, request, requestPlanilha } from '../api';
import type { Painel, Pedido, Selecao, TipoPlanilha } from './tipos';

const BASE = '/api/anomalias/abatimentos';

export const abatimentosApi = {
  painel: () => request<Painel>(BASE),
  enviarPlanilha: (tipo: TipoPlanilha, arquivo: File) =>
    requestPlanilha<{ total: number; descartadas: number }>(`${BASE}/planilha/${tipo}`, arquivo, 'PUT'),
  criarPedido: (selecao: Selecao) => request<Pedido>(`${BASE}/pedidos`, { method: 'POST', body: JSON.stringify(selecao) }),
  marcarEntrou: (id: number) => request<Pedido>(`${BASE}/pedidos/${id}/entrou`, { method: 'POST' }),
  cancelarPedido: (id: number) => request<Pedido>(`${BASE}/pedidos/${id}/cancelar`, { method: 'POST' }),
  formulario: (dados: Selecao & { cnpj?: string; solicitante: string }) => baixarPlanilhaPronta(`${BASE}/formulario`, dados),
};
