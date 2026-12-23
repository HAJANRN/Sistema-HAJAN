import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { after, test } from 'node:test';
import { DESENHO_FALSO, ESTILOS_FALSOS, IMAGEM_FALSA, modeloFalso } from './fixturaFormulario.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-formulario-'));
process.env.FRIBOI_DATA_DIR = dir;
process.env.FRIBOI_DB = path.join(dir, 'formulario.db');
process.env.FRIBOI_SENHA_ARQUIVO = path.join(dir, 'senha-admin.txt');
process.env.FRIBOI_SENHA = 'senha-de-teste';
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-sessoes-formulario';
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
process.env.FRIBOI_MODELO_PRORROGACAO = path.join(dir, 'modelo.xlsx');
delete process.env.FRIBOI_AUTH;

type Parcela = { nota: string; valor: number; vencimento: string; dias: number; novaData: string };
type Dados = { data: string; unidade: string; cliente: string; divisao: number; parcelas: Parcela[] };
const formulario = await import('../server/faturamento/formularioProrrogacao.js' as string);
const acesso = await import('../server/usuarios/acesso.js' as string);
const usuarios = await import('../server/usuarios/usuarios.js' as string);
const sessoes = await import('../server/usuarios/sessoes.js' as string);
const banco = await import('../server/emissor/emissorBanco.js' as string);
const rotas = await import('../server/faturamento/prorrogacoesRoutes.js' as string);

const parcela = (nota: string, valor: number): Parcela => ({ nota, valor, vencimento: '2026-12-20', dias: 10, novaData: '2026-12-30' });
const dadosBase = (parcelas: Parcela[] = [parcela('3001', 1234.5), parcela('3002', 99)]): Dados => ({
  data: '2026-12-15',
  unidade: 'Unidade Teste',
  cliente: 'Cliente Teste Ltda',
  divisao: 12,
  parcelas,
});

const serial = (iso: string) => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);
const planilha = (bytes: Uint8Array) => Buffer.from(unzipSync(bytes)['xl/worksheets/sheet1.xml']).toString('utf8');
function celula(xml: string, ref: string): string {
  const achada = xml.match(new RegExp(`<c r="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`));
  assert.ok(achada, `célula ${ref} existe`);
  return achada[0];
}

test('preenche as células e mantém o resto byte a byte', () => {
  assert.equal(serial('1899-12-30'), 0);
  assert.equal(serial('1900-01-01'), 2);
  const modelo = modeloFalso();
  const pronto = formulario.preencherFormulario(modelo, dadosBase());
  const antes = unzipSync(modelo);
  const depois = unzipSync(pronto);
  assert.deepEqual(Object.keys(depois), Object.keys(antes));
  for (const nome of Object.keys(antes).filter((n) => n !== 'xl/worksheets/sheet1.xml')) {
    assert.deepEqual(depois[nome], antes[nome], nome);
  }
  assert.deepEqual(depois['xl/media/imagem.png'], IMAGEM_FALSA);
  assert.equal(Buffer.from(depois['xl/drawings/drawing1.xml']).toString(), DESENHO_FALSO);
  assert.equal(Buffer.from(depois['xl/styles.xml']).toString(), ESTILOS_FALSOS);
  const xml = planilha(pronto);
  assert.equal(celula(xml, 'C6'), `<c r="C6" s="26"><v>${serial('2026-12-15')}</v></c>`);
  assert.match(celula(xml, 'G6'), /^<c r="G6" s="4" t="inlineStr"><is><t[^>]*>Unidade Teste<\/t><\/is><\/c>$/);
  assert.match(celula(xml, 'C8'), /s="22" t="inlineStr"><is><t[^>]*>Cliente Teste Ltda</);
  assert.equal(celula(xml, 'G8'), '<c r="G8" s="6"><v>12</v></c>');
  assert.match(celula(xml, 'C16'), /^<c r="C16" s="17" t="inlineStr"><is><t[^>]*>3001<\/t>/);
  assert.equal(celula(xml, 'D16'), '<c r="D16" s="20"><v>1234.5</v></c>');
  assert.equal(celula(xml, 'E16'), `<c r="E16" s="18"><v>${serial('2026-12-20')}</v></c>`);
  assert.equal(celula(xml, 'F16'), '<c r="F16" s="16"><v>10</v></c>');
  assert.equal(celula(xml, 'G16'), `<c r="G16" s="15"><v>${serial('2026-12-30')}</v></c>`);
  assert.match(celula(xml, 'C17'), />3002</);
  assert.equal(celula(xml, 'H16'), '<c r="H16" s="7"/>');
});

test('escapa & < e > no cliente', () => {
  const pronto = formulario.preencherFormulario(modeloFalso(), { ...dadosBase(), cliente: 'A & B <Comércio> "Ltda"' });
  const xml = planilha(pronto);
  assert.match(celula(xml, 'C8'), />A &amp; B &lt;Comércio&gt; "Ltda"</);
  assert.doesNotMatch(xml, /A & B/);
});

test('aceita nova data editada quando o prazo enviado corresponde à data', () => {
  const parcelaEditada: Parcela = {
    nota: '1',
    valor: 10,
    vencimento: '2026-12-05',
    dias: 41,
    novaData: '2027-01-15',
  };
  assert.doesNotThrow(() => formulario.preencherFormulario(modeloFalso(), dadosBase([parcelaEditada])));
});

test('remove caracteres inválidos em XML do cliente', () => {
  const xml = planilha(formulario.preencherFormulario(modeloFalso(), { ...dadosBase(), cliente: 'A\u0000B\u0001C\uffffD\ufffeE' }));
  assert.match(celula(xml, 'C8'), />ABCDE</);
});

test('rejeita data inexistente, NaN, valor negativo, dias, nova data que não confere e divisão inválidos', () => {
  const com = (extra: Partial<Parcela>) => dadosBase([{ ...parcela('1', 1), ...extra }]);
  const casos: Dados[] = [
    { ...dadosBase(), data: '2026-02-31' },
    com({ vencimento: '2026-02-31' }),
    com({ valor: Number.NaN }),
    com({ valor: -1 }),
    com({ dias: 0 }),
    com({ dias: 1.5 }),
    com({ novaData: '2026-12-31' }),
    { ...dadosBase(), divisao: 0 },
    { ...dadosBase(), divisao: 2.5 },
  ];
  for (const caso of casos) {
    assert.throws(() => formulario.preencherFormulario(modeloFalso(), caso), (erro: { status?: number }) => erro.status === 400);
  }
  assert.throws(() => formulario.preencherFormulario(modeloFalso({ semCelula: 'F17' }), dadosBase()), (erro: { status?: number }) => erro.status === 400);
});

test('nomeDoArquivo limita cada parte e aceita surrogate solto', () => {
  const nome = formulario.nomeDoArquivo({ nota: '1', tipo: 'CHQ', numero: '2', unidade: 'x'.repeat(500), cliente: '\ud800' + 'y'.repeat(500) });
  assert.ok(nome.length < 300, String(nome.length));
  assert.doesNotThrow(() => encodeURIComponent(nome));
});

test('limpa as linhas sem parcela', () => {
  const xml = planilha(formulario.preencherFormulario(modeloFalso(), dadosBase([parcela('3001', 10)])));
  for (const linha of [17, 18]) {
    for (const coluna of ['C', 'D', 'E', 'F', 'G']) {
      assert.match(celula(xml, `${coluna}${linha}`), new RegExp(`^<c r="${coluna}${linha}" s="\\d+"/>$`));
    }
  }
  assert.match(celula(xml, 'C16'), />3001</);
});

test('recusa 0 e 4 parcelas', () => {
  const quatro = [parcela('1', 1), parcela('2', 2), parcela('3', 3), parcela('4', 4)];
  for (const parcelas of [[], quatro]) {
    assert.throws(() => formulario.preencherFormulario(modeloFalso(), dadosBase(parcelas)), (erro: { status?: number }) => erro.status === 400);
  }
  assert.throws(
    () => formulario.preencherFormulario(modeloFalso(), { ...dadosBase(), data: '15/12/2026' }),
    (erro: { status?: number }) => erro.status === 400,
  );
});

test('validarModelo recusa arquivo que não é xlsx e planilha sem o layout', () => {
  const recusa = (bytes: Uint8Array) => assert.throws(() => formulario.validarModelo(bytes), (erro: { status?: number }) => erro.status === 400);
  formulario.validarModelo(modeloFalso());
  formulario.validarModelo(modeloFalso({ rotulosInline: true }));
  recusa(strToU8('isto não é um zip'));
  recusa(zipSync({ 'qualquer.txt': strToU8('x') }));
  recusa(modeloFalso({ semCelula: 'E17' }));
  recusa(modeloFalso({ semCelula: 'G8' }));
  const semRotulo = unzipSync(modeloFalso());
  semRotulo['xl/sharedStrings.xml'] = strToU8(Buffer.from(semRotulo['xl/sharedStrings.xml']).toString().replace('Data Vencimento', 'Outra coisa'));
  recusa(zipSync(semRotulo));
});

test('nomeDoArquivo troca caracteres proibidos', () => {
  const nome = formulario.nomeDoArquivo({ nota: '3001', tipo: 'CHQ', numero: '7001', unidade: 'U/1', cliente: 'A\\B:C*D?E"F<G>H|I' });
  assert.equal(nome, 'FORMULARIO PRORROGACAO NF JBS 3001 Pedido Hajan CHQ 7001 U-1 - A-B-C-D-E-F-G-H-I.XLSX');
  assert.doesNotMatch(nome, /[\\/:*?"<>|]/);
});

test('sem modelo gravado dá 409; guardar e ler devolve os mesmos bytes', () => {
  const caminho = path.join(dir, 'outro-modelo.xlsx');
  assert.equal(formulario.modeloExiste(caminho), false);
  assert.throws(() => formulario.lerModelo(caminho), (erro: { status?: number }) => erro.status === 409);
  const modelo = modeloFalso();
  formulario.guardarModelo(modelo, caminho);
  assert.equal(formulario.modeloExiste(caminho), true);
  assert.deepEqual(new Uint8Array(formulario.lerModelo(caminho)), modelo);
  assert.throws(() => formulario.guardarModelo(strToU8('lixo'), path.join(dir, 'ruim.xlsx')), (erro: { status?: number }) => erro.status === 400);
  assert.equal(fs.existsSync(path.join(dir, 'ruim.xlsx')), false);
});

const db = banco.gravar();
usuarios.prepararUsuarios(db);
const gestor = usuarios.criarUsuario(db, { usuario: 'ti.form', nome: 'Gestor Teste', senha: 'senha-forte-123', papel: 'administracao' });
const vendedor = usuarios.criarUsuario(db, { usuario: 'vendas.form', nome: 'Vendedor Teste', senha: 'senha-forte-123', papel: 'vendas' });
const armazem = sessoes.criarArmazemDeSessoes(db);
acesso.definirArmazemDeSessoes(() => armazem);
acesso.definirResolvedorUsuario((id: number) => usuarios.buscarAtivo(db, id));
const cookieDe = (usuario: { id: number }) =>
  acesso.headerCookieSessaoLocal(armazem.criar({ usuarioId: usuario.id, trocarSenha: false })).split(';')[0];
const cookieGestor = cookieDe(gestor);
const cookieVendedor = cookieDe(vendedor);

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use('/api/prorrogacoes', rotas.router);
const servidor = app.listen(0, '127.0.0.1');
await new Promise<void>((resolver) => servidor.once('listening', resolver));
const url = `http://127.0.0.1:${(servidor.address() as { port: number }).port}/api/prorrogacoes`;

after(async () => {
  servidor.closeAllConnections();
  await new Promise<void>((resolver, rejeitar) => {
    servidor.close((erro: Error | undefined) => (erro ? rejeitar(erro) : resolver()));
  });
  banco.fechar();
  fs.rmSync(dir, { recursive: true, force: true });
});

const enviarModelo = (cookie: string, corpo: Uint8Array) =>
  fetch(`${url}/formulario/modelo`, { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/octet-stream' }, body: corpo });
const pedirFormulario = (corpo: unknown) =>
  fetch(`${url}/formulario`, { method: 'POST', headers: { Cookie: cookieVendedor, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
const corpoDoPedido = () => ({ ...dadosBase(), tipo: 'CHQ', numero: '7001', nota: '3001' });

test('GET modelo informa existe e podeEnviar', async () => {
  const antes = await (await fetch(`${url}/formulario/modelo`, { headers: { Cookie: cookieVendedor } })).json();
  assert.deepEqual(antes, { existe: false, podeEnviar: false });
  const gestorAntes = await (await fetch(`${url}/formulario/modelo`, { headers: { Cookie: cookieGestor } })).json();
  assert.deepEqual(gestorAntes, { existe: false, podeEnviar: true });
  assert.equal((await pedirFormulario(corpoDoPedido())).status, 409);
});

test('PUT do modelo por administração grava; por vendas dá 403', async () => {
  const negado = await enviarModelo(cookieVendedor, modeloFalso());
  assert.equal(negado.status, 403);
  assert.equal(formulario.modeloExiste(), false);
  assert.equal((await enviarModelo(cookieGestor, strToU8('não é planilha'))).status, 400);
  const aceito = await enviarModelo(cookieGestor, modeloFalso());
  assert.equal(aceito.status, 200);
  assert.deepEqual(await aceito.json(), { existe: true });
  assert.equal(formulario.modeloExiste(), true);
  const depois = await (await fetch(`${url}/formulario/modelo`, { headers: { Cookie: cookieVendedor } })).json();
  assert.deepEqual(depois, { existe: true, podeEnviar: false });
});

test('POST devolve xlsx que o próprio validarModelo aceita', async () => {
  await enviarModelo(cookieGestor, modeloFalso());
  const resposta = await pedirFormulario({ ...corpoDoPedido(), cliente: 'Ação/Café: Ltda' });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const disposicao = resposta.headers.get('content-disposition') ?? '';
  assert.match(disposicao, /^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''[A-Za-z0-9%._~!-]+$/);
  assert.ok(disposicao.includes('A%C3%A7%C3%A3o-Caf%C3%A9-%20Ltda.XLSX'), disposicao);
  assert.doesNotMatch(disposicao, /[\\/]/);
  formulario.validarModelo(new Uint8Array(await resposta.arrayBuffer()));
  assert.equal((await pedirFormulario({ ...corpoDoPedido(), parcelas: [] })).status, 400);
});

test('emoji na fronteira do corte do nome não derruba a rota', async () => {
  await enviarModelo(cookieGestor, modeloFalso());
  const cliente = 'a'.repeat(69) + '\u{1F600}';
  const resposta = await pedirFormulario({ ...corpoDoPedido(), cliente });
  assert.equal(resposta.status, 200);
  const disposicao = resposta.headers.get('content-disposition') ?? '';
  assert.match(disposicao, /^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''[A-Za-z0-9%._~!-]+$/);
  const nome = formulario.nomeDoArquivo({ ...corpoDoPedido(), cliente });
  assert.ok(nome.split(' - ')[1].replace('.XLSX', '').length <= 70);
});
