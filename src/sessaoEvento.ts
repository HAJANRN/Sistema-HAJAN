/** Evento do navegador que avisa o App de que a sessão deixou de valer (ou pede troca de senha). */
export const EVENTO_SESSAO = 'hajan:sessao';

/**
 * Chamadas que não disparam o aviso: as falhas de login e as da própria tela de troca de senha
 * fazem parte do fluxo normal e não podem recarregar a sessão em volta delas.
 */
export const CAMINHOS_SEM_AVISO_DE_SESSAO: readonly string[] = [
  '/api/entrada',
  '/api/entrada-firebase',
  '/api/saida',
  '/api/sessao',
  '/api/minha-senha',
];

/** Verdadeiro quando uma resposta de erro indica sessão vencida/encerrada ou troca de senha pendente. */
export function deveAvisarSessao(status: number, codigo: unknown, caminho: string): boolean {
  if (CAMINHOS_SEM_AVISO_DE_SESSAO.includes(caminho)) return false;
  return status === 401 || codigo === 'trocar-senha';
}

/** Caminho da requisição de uma resposta; vazio quando o navegador não informa a URL. */
export function caminhoDaResposta(response: Response): string {
  try {
    return new URL(response.url).pathname;
  } catch {
    return '';
  }
}

/**
 * O App só refaz a verificação quando há uma sessão normal em uso: na tela de login ou na de troca
 * obrigatória o estado já é conhecido e recarregar apagaria o que a pessoa digitou.
 */
export const deveAtualizarSessao = (autenticada: boolean, trocarSenha: boolean): boolean =>
  autenticada && !trocarSenha;

export function avisarSessao(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO_SESSAO));
}
