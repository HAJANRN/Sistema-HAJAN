import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const { criarBuscadorDeAnexos } = await import('../server/email/anexosGmail.js' as string);
const { prepararEntradas, estadoDasEntradas } = await import('../server/email/entradasEmail.js' as string);
const { REGRAS } = await import('../server/email/anexosRegras.js' as string);

const AUTENTICADA =
  'Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@friboi.com.br header.s=s1;\r\n       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=friboi.com.br';
const SENHA = 'senha-de-app-inventada';
const HOJE = new Date('2026-12-21T15:00:00Z');

const mensagem = (extra: Record<string, unknown> = {}) => ({
  chave: 'm1', uid: 1, de: 'Preços <precos@friboi.com.br>', assunto: 'Tabela', recebidaEm: new Date('2026-12-21T10:00:00Z'),
  autenticacao: AUTENTICADA, anexos: [{ parte: '2', nome: 'TABELA 21 a 25.12.xlsx', tamanho: 4000 }], ...extra,
});

function montar(opcoes: { mensagens?: unknown[]; falhaDaBusca?: Error; falhaDoDownload?: Error; entregar?: (tipo: string) => unknown; usuario?: string | null } = {}) {
  const db = prepararEntradas(new DatabaseSync(':memory:'));
  const avisos: { titulo: string; mensagem: string; chave: string; equipes: string[] }[] = [];
  const contagem = { aberturas: 0, fechadas: 0, baixados: [] as string[], entregues: [] as string[] };
  const abrirCaixa = async () => {
    contagem.aberturas += 1;
    return {
      anexosDesde: async () => {
        if (opcoes.falhaDaBusca) throw opcoes.falhaDaBusca;
        return (opcoes.mensagens ?? []) as never;
      },
      baixarAnexo: async (m: { uid: number }, parte: string) => {
        contagem.baixados.push(`${m.uid}:${parte}`);
        if (opcoes.falhaDoDownload) throw opcoes.falhaDoDownload;
        return Buffer.from('conteudo');
      },
      fechar: async () => { contagem.fechadas += 1; },
    };
  };
  const entregar = (tipo: string, ...resto: unknown[]) => {
    contagem.entregues.push(tipo);
    return opcoes.entregar ? opcoes.entregar(tipo) : { resultado: 'ok', detalhe: resto.length ? {} : {} };
  };
  const usuario = opcoes.usuario === undefined ? 'conta@example.com' : opcoes.usuario;
  const buscador = criarBuscadorDeAnexos({
    db, usuario, senha: SENHA, abrirCaixa: usuario ? abrirCaixa : undefined,
    notificar: (aviso: { chave: string; titulo: string; mensagem: string; equipes: string[] }) => { if (!avisos.some((a) => a.chave === aviso.chave)) avisos.push(aviso); },
    entregar, agora: () => HOJE, intervaloMs: 600_000,
  });
  return { db, avisos, contagem, buscador };
}

test('um anexo válido entra uma vez; a segunda rodada não reenvia', async () => {
  const { db, contagem, buscador } = montar({ mensagens: [mensagem()] });
  await buscador.rodarUmaVez();
  await buscador.rodarUmaVez();
  assert.deepEqual(contagem.entregues, ['precos']);
  assert.equal(contagem.fechadas, 2);
  const precos = estadoDasEntradas(db, REGRAS, HOJE).find((l: { tipo: string }) => l.tipo === 'precos');
  assert.equal(precos.resultado, 'ok');
  assert.equal(precos.atrasado, false);
});

test('remetente sem autenticação do Gmail não entra', async () => {
  const { contagem, buscador } = montar({ mensagens: [mensagem({ autenticacao: '' })] });
  await buscador.rodarUmaVez();
  assert.deepEqual(contagem.entregues, []);
  assert.deepEqual(contagem.baixados, []);
});

test('dois e-mails do mesmo tipo: só o mais recente é entregue', async () => {
  const velha = mensagem({ chave: 'velha', uid: 1, recebidaEm: new Date('2026-12-18T10:00:00Z') });
  const nova = mensagem({ chave: 'nova', uid: 2, recebidaEm: new Date('2026-12-21T10:00:00Z') });
  const { contagem, buscador } = montar({ mensagens: [velha, nova] });
  await buscador.rodarUmaVez();
  assert.deepEqual(contagem.baixados, ['2:2']);
});

test('arquivo recusado é tentado até 3 vezes e avisa uma única vez', async () => {
  const recusa = () => { throw Object.assign(new Error('a tabela não tem a aba NE'), { status: 400 }); };
  const { db, contagem, avisos, buscador } = montar({ mensagens: [mensagem()], entregar: recusa });
  for (let i = 0; i < 5; i += 1) await buscador.rodarUmaVez();
  assert.equal(contagem.entregues.length, 3);
  const erros = avisos.filter((a) => a.titulo.includes('recusad'));
  assert.equal(erros.length, 1);
  assert.deepEqual(erros[0].equipes, ['administracao', 'ti']);
  assert.match(erros[0].mensagem, /aba NE/);
  const precos = estadoDasEntradas(db, REGRAS, HOJE).find((l: { tipo: string }) => l.tipo === 'precos');
  assert.equal(precos.resultado, 'erro');
});

test('tipo que nunca chegou avisa uma vez, não a cada rodada', async () => {
  const { avisos, buscador } = montar({ mensagens: [] });
  await buscador.rodarUmaVez();
  await buscador.rodarUmaVez();
  const atrasos = avisos.filter((a) => a.titulo.includes('nenhum'));
  assert.equal(atrasos.length, REGRAS.length);
});

test('falha da busca guarda o erro sem a senha, fecha a caixa e não lança', async () => {
  const { contagem, buscador } = montar({ falhaDaBusca: new Error(`login falhou com ${SENHA}`) });
  await buscador.rodarUmaVez();
  assert.equal(contagem.fechadas, 1);
  const { ultimoErro } = buscador.estado();
  assert.ok(ultimoErro && !ultimoErro.includes(SENHA));
});

test('sem credenciais do Gmail fica desligado e não abre a caixa', async () => {
  const { contagem, buscador } = montar({ usuario: null });
  await buscador.rodarUmaVez();
  assert.equal(buscador.estado().ligado, false);
  assert.equal(contagem.aberturas, 0);
});

test('falha de rede ao baixar não gasta tentativa nem avisa que o arquivo foi recusado', async () => {
  const { db, contagem, avisos, buscador } = montar({ mensagens: [mensagem()], falhaDoDownload: new Error('Connection not available') });
  for (let i = 0; i < 5; i += 1) await buscador.rodarUmaVez();
  assert.deepEqual(contagem.entregues, []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entradas_email').get().n, 0);
  assert.equal(avisos.filter((a) => a.titulo.includes('recusad')).length, 0);
  assert.match(buscador.estado().ultimoErro ?? '', /Connection not available/);
});

test('e-mail mais antigo que o último que entrou é ignorado e não sobrescreve', async () => {
  const nova = mensagem({ chave: 'nova', recebidaEm: new Date('2026-12-21T10:00:00Z') });
  const velha = mensagem({ chave: 'velha', uid: 2, recebidaEm: new Date('2026-12-18T10:00:00Z') });
  const caixa = { mensagens: [nova] as unknown[] };
  const { db, contagem, buscador } = montar({ get mensagens() { return caixa.mensagens; } } as never);
  await buscador.rodarUmaVez();
  caixa.mensagens = [velha]; // o e-mail novo saiu da caixa de entrada
  await buscador.rodarUmaVez();
  assert.deepEqual(contagem.entregues, ['precos']);
  const linhas = db.prepare('SELECT chave, resultado FROM entradas_email ORDER BY id').all().map((l: { chave: string; resultado: string }) => [l.chave.split('|')[0], l.resultado]);
  assert.deepEqual(linhas, [['nova', 'ok'], ['velha', 'ignorado']]);
});
