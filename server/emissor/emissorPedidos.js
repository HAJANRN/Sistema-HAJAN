import fs from 'node:fs';
import { titulosEmAbertoPorGrupo } from '../abatimentos/titulosPorGrupo.js';
import path from 'node:path';
import express from 'express';
import { CLONES_DIR, DB_FILE, PDF_LOCAL_DIR } from '../config.js';
import { podeSubstituir, registrarAutor } from './autorDoPedido.js';
import { identidadeFirebaseDaSessao, papel, usuarioDaSessao } from '../usuarios/acesso.js';
import { gravar, ler, responderSemBanco } from './emissorBanco.js';
import { lerDestinatarios, prepararEmailCarro, salvarDestinatarios } from '../cadastros/emailCarroDestinatarios.js';
import { carteira } from './emissorCarteira.js';
import { cartoesParecidos, mensagemCartoesParecidos } from '../cargas/cartoesParecidos.js';
import { gerarPdf, paradasDe } from './emissorPdf.js';
import { normalizarClone } from './cloneAntigo.js';
import { versaoDaBase } from '../base/versaoBase.js';
import { categoriaDoClone, nomeArquivoClone } from './emissorIdentidade.js';
import { sincronizarCargas, temCartaoDoPedido, cadastro as cadastroDasCargas } from '../cargas/cargaDoPedido.js';
import { previsaoDoEmail } from '../email/previsaoDoEmail.js';
import { diferencaPedido, listarCorrecoes, registrarCorrecao } from '../cargas/correcoesPedido.js';
import { pedidosJaFeitos, proximosNumeros as calcularProximosNumeros } from './emissorJbs.js';
import { gravarTransporteDoPedido } from '../cargas/transporteInstrucao.js';
import { refreshAutoFields } from '../base/store.js';
import { emitidoDaLinha, emitidoDe, gravarAtomico, pastasDoPdf, pdfDoClone, pdfGuardado, retirarPdfs, siglaDaUnidade } from './gestaoEmitidos.js';
import {
  categoriasDoPedido,
  dataBr,
  ehEsc,
  linhasHistorico,
  nomeArquivoPdf,
  produtosForaDeCaixaria,
  resumoPedido,
} from './emissorRegras.js';

export const router = express.Router();

/**
 * Banco fora do ar vira 503 amigável (`responderSemBanco`); qualquer outro erro fica só no log
 * do servidor e vira JSON genérico — a página HTML do Express mostraria stack e caminho
 * absoluto. `mensagem` é o único texto que chega ao cliente; o detalhe pode conter caminho do SMB.
 */
function responderErro(res, erro, mensagem) {
  try {
    responderSemBanco(res, erro);
  } catch {
    console.error(`${mensagem}:`, erro);
    if (!res.headersSent) res.status(500).json({ error: mensagem });
  }
}

/** Só a versão da base: as telas de pedido abertas perguntam e, se mudou, releem a base. */
router.get('/base/versao', (req, res) => {
  res.json({ versao: versaoDaBase() });
});

router.get('/base', async (req, res) => {
  try {
    const db = ler();
    const clientes = db
      .prepare(
        `SELECT c.codigo, c.nome_formatado AS nome, COALESCE(c.cnpj,'') AS cnpj,
                COALESCE(c.prazo_padrao,'') AS prazo, COALESCE(c.cidade,'') AS cidade,
                COALESCE(c.uf,'') AS uf, COALESCE(c.status_cliente,'') AS statusCliente,
                COALESCE(c.codigo_centralizador,'') AS codigoCentralizador,
                COALESCE(l.centralizador,'') AS centralizador,
                COALESCE(l.limite,0) AS limite, COALESCE(l.disponivel,0) AS disponivel
           FROM emissor_clientes c
           LEFT JOIN emissor_limites_clientes l
             ON COALESCE(NULLIF(TRIM(c.codigo_centralizador),''), c.codigo) = l.codigo_centralizador
          ORDER BY c.nome_formatado COLLATE NOCASE`,
      )
      .all();

    const produtos = db
      .prepare(
        `SELECT codigo, descricao, COALESCE(unidade,'kg') AS unidade,
                COALESCE(peso,1) AS peso, COALESCE(categoria,'') AS categoria
           FROM emissor_produtos ORDER BY descricao COLLATE NOCASE`,
      )
      .all()
      .map((p) => ({ ...p, rotulo: `${p.codigo} - ${p.descricao}` }));

    const unidades = db
      .prepare('SELECT sigla, nome, COALESCE(critica,\'\') AS critica FROM emissor_unidades_carregamento ORDER BY sigla COLLATE NOCASE')
      .all()
      .map((u) => ({ ...u, rotulo: `${u.sigla} - ${u.nome}` }));

    const maior = db
      .prepare('SELECT MAX(CAST(numero AS INTEGER)) AS m FROM emissor_pedidos_semana')
      .get().m;

    // destinos da operação 3: todos os clientes, SEM DESTINO primeiro (listar_destinos_operacao_3)
    // o legado deduplica com `set`; cliente homônimo não pode aparecer duas vezes na lista
    const destinos = [...new Set(['SEM DESTINO', ...clientes.map((cliente) => cliente.nome)])];

    const titulos = titulosEmAbertoPorGrupo(db);
    const revision = String(fs.statSync(DB_FILE).mtimeMs);
    const sugestoesNumero = Object.fromEntries(await calcularProximosNumeros(['CXS', 'PÇS', 'CHQ', 'SPG']));
    res.json({
      revision,
      versao: versaoDaBase(),
      clientes,
      produtos,
      unidades,
      proximoNumero: String((maior ?? 0) + 1),
      proximosNumeros: sugestoesNumero,
      destinos,
      titulosEmAberto: titulos.grupos,
      posicaoTitulos: titulos.posicaoEm,
    });
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler a base do emissor');
  }
});

/** Destinatários fixos do e-mail do carro de peças. */
router.get('/email-carro', (req, res) => {
  try {
    res.json(lerDestinatarios(prepararEmailCarro(gravar())));
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler os destinatários');
  }
});

router.put('/email-carro', (req, res) => {
  try {
    res.json(salvarDestinatarios(prepararEmailCarro(gravar()), req.body ?? {}));
  } catch (erro) {
    if (erro?.status === 400) return res.status(400).json({ error: erro.message });
    responderErro(res, erro, 'não consegui gravar os destinatários');
  }
});

router.get('/carteira', (req, res) => {
  try {
    res.json(carteira());
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler a carteira de crédito');
  }
});

/** Número só entra em nome de arquivo com estes caracteres. */
function nomeSeguro(texto) {
  const nome = String(texto ?? '').trim();
  return /^[A-Za-z0-9._-]{1,40}$/.test(nome) ? nome : null;
}

router.get('/correcoes', (_req, res) => {
  try {
    res.json({ correcoes: listarCorrecoes(gravar()) });
  } catch (erro) {
    console.error('correções de pedido:', erro);
    res.status(500).json({ error: 'não consegui ler as correções' });
  }
});

router.get('/clones/:numero', (req, res) => {
  const numero = nomeSeguro(req.params.numero);
  if (!numero) return res.status(400).json({ error: 'número de pedido inválido' });
  const tipo = String(req.query.tipo ?? '').toUpperCase();
  if (tipo && !['CXS', 'PÇS', 'CHQ', 'SPG'].includes(tipo)) {
    return res.status(400).json({ error: 'categoria inválida' });
  }
  try {
    const db = ler();
    const registros = db
      .prepare('SELECT categoria, payload FROM emissor_pedidos_clonagem WHERE numero = ?')
      .all(numero);
    const candidatos = tipo
      ? registros.filter((linha) => String(linha.categoria).split('-').includes(tipo))
      : registros;
    const registro = candidatos.find((linha) => linha.categoria === tipo) ?? (candidatos.length === 1 ? candidatos[0] : null);
    if (registro) {
      try {
        // mesmo regime tolerante da rede: payload corrompido no banco cai para o arquivo
        // (legado `_carregar_clone_banco` devolve None e segue para `_carregar_clone_rede`)
        const payload = JSON.parse(registro.payload);
        return res.json({ encontrado: true, fonte: 'banco', payload: normalizarClone(payload) });
      } catch {
        console.warn(`payload de clonagem inválido para o pedido nº ${numero}, tentando a rede`);
      }
    }

    let nomeRede = tipo ? nomeArquivoClone(numero, tipo) : `${numero}.json`;
    if (tipo && !fs.existsSync(path.join(CLONES_DIR, nomeRede))) {
      try {
        const sufixo = `-${numero}.json`;
        const candidatosRede = fs.readdirSync(CLONES_DIR).filter((nome) => {
          if (!nome.endsWith(sufixo)) return false;
          const categoriasArquivo = nome.slice(0, -sufixo.length).split('-');
          return (
            categoriasArquivo.length > 1 &&
            categoriasArquivo.includes(tipo) &&
            categoriasArquivo.every((categoria) => ['CXS', 'PÇS', 'CHQ', 'SPG'].includes(categoria))
          );
        });
        if (candidatosRede.length === 1) nomeRede = candidatosRede[0];
      } catch {
        // A pasta de clones pode estar indisponível; o banco e o histórico continuam consultáveis.
      }
    }
    const arquivo = path.join(CLONES_DIR, nomeRede);
    if (fs.existsSync(arquivo)) {
      try {
        const payload = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
        if (!tipo || categoriaDoClone(payload).split('-').includes(tipo)) {
          return res.json({
            encontrado: true,
            fonte: 'rede',
            payload: normalizarClone(payload),
          });
        }
      } catch {
        // JSON corrompido na rede: segue para o histórico
      }
    }

    // Clones antigos em disco eram nomeados somente pelo número.
    const legado = path.join(CLONES_DIR, `${numero}.json`);
    if (legado !== arquivo && fs.existsSync(legado)) {
      try {
        const payload = JSON.parse(fs.readFileSync(legado, 'utf8'));
        if (!tipo || categoriaDoClone(payload).split('-').includes(tipo)) {
          return res.json({
            encontrado: true,
            fonte: 'rede',
            payload: normalizarClone(payload),
          });
        }
      } catch {
        // JSON corrompido na rede: segue para o histórico
      }
    }

    const categorias = [
      ...registros.map((linha) => linha.categoria),
      ...db
      .prepare('SELECT DISTINCT categoria FROM emissor_pedidos_semana WHERE numero = ?')
      .all(numero)
      .map((linha) => linha.categoria),
    ];
    const outraCategoria = categorias
      .flatMap((categoria) => String(categoria ?? '').split('-'))
      .find((categoria) => categoria !== tipo);
    if (tipo && outraCategoria) {
      return res.json({ encontrado: false, outroTipo: outraCategoria });
    }
    res.json({ encontrado: false });
  } catch (erro) {
    responderErro(res, erro, 'não consegui ler o clone do pedido');
  }
});

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const NOME_PDF = /^[^<>:"/\\|?*\u0000-\u001f]{1,180}\.pdf$/;

const erro400 = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });

/**
 * Dados que vieram do PDF da JBS (importação do Novo pedido). Vão para o clone no mesmo
 * formato do Emissor Local: é por `pedido_jbs` e `inst_filial` que a importação reconhece
 * os grupos/instruções que já têm pedido HAJAN.
 */
const CAMPOS_JBS = ['pedido_jbs', 'inst_filial', 'instrucao', 'transportadora', 'placa', 'motorista', 'cliente_jbs', 'cidade', 'uf'];

function camposJbs(entrega) {
  const origem = entrega?.jbs && typeof entrega.jbs === 'object' ? entrega.jbs : {};
  const campos = {};
  for (const campo of CAMPOS_JBS) {
    const valor = String(origem[campo] ?? '').trim().slice(0, 200);
    if (valor) campos[campo] = valor;
  }
  return campos;
}

router.post('/pedidos', async (req, res) => {
  const avisos = [];
  try {
    const bruto = req.body ?? {};
    const numero = String(bruto.numero ?? '').trim();
    if (!/^\d{1,10}$/.test(numero)) throw erro400('informe o número do pedido (só dígitos)');
    for (const [campo, chave] of [['emissão', 'dataEmissao'], ['embarque', 'dataEmbarque'], ['entrega', 'dataEntrega']]) {
      if (!ISO.test(String(bruto[chave] ?? ''))) throw erro400(`data de ${campo} inválida`);
    }
    const entregasBrutas = Array.isArray(bruto.entregas) ? bruto.entregas : [];
    if (entregasBrutas.length === 0) throw erro400('inclua pelo menos uma entrega');

    const db = gravar();
    // a situação mostrada na tela pode ser antiga: a instrução não ganha um segundo pedido sem o operador
    // confirmar (`emitirMesmoAssim`); o lote (`semDuplicar`) não tem confirmação. No formulário o próprio
    // número fica de fora: reemitir o mesmo número é tratado mais abaixo ("já existe o pedido"). Corrigir um pedido
    // (`substituir`) já foi confirmado pelo operador e a instrução pode ter dois pedidos legítimos.
    if (bruto.semDuplicar === true || (bruto.emitirMesmoAssim !== true && bruto.substituir !== true)) {
      const todos = await pedidosJaFeitos(entregasBrutas);
      // o lote não tem "já existe o pedido" depois: lá o próprio número também conta
      const feitos = bruto.semDuplicar === true ? todos : todos.filter((feito) => feito !== numero);
      if (feitos.length) {
        return res.status(409).json({ error: `a instrução já tem o pedido nº ${feitos.join(', ')}`, duplicado: true, numeros: feitos });
      }
    }
    const catalogo = new Map(
      db
        .prepare('SELECT codigo, descricao, unidade, peso, categoria FROM emissor_produtos')
        .all()
        .map((p) => [String(p.codigo), p]),
    );
    const clientesPorNome = new Map(
      db
        .prepare(
          `SELECT nome_formatado AS nome, COALESCE(cnpj,'') AS cnpj, COALESCE(cidade,'') AS cidade,
                  COALESCE(uf,'') AS uf, COALESCE(prazo_padrao,'') AS prazo_padrao
             FROM emissor_clientes`,
        )
        .all()
        .map((c) => [c.nome, c]),
    );

    const entregas = entregasBrutas.map((entrega, indice) => {
      const cliente = String(entrega.cliente ?? '').trim();
      if (!cliente) throw erro400(`entrega ${indice + 1}: informe o cliente`);
      const destino = String(entrega.destino ?? '').trim();
      const operacao = Number(entrega.operacao) === 9 ? 9 : 3;
      const dadosCliente = clientesPorNome.get(cliente);
      const esc = ehEsc(cliente) || ehEsc(destino);

      if (esc) {
        const pesoManual = Number(entrega.pesoManual);
        if (!Number.isFinite(pesoManual) || pesoManual <= 0) {
          throw erro400(`entrega ${indice + 1}: ESC exige peso manual maior que zero`);
        }
        return {
          cliente,
          operacao,
          destino,
          pesoManual,
          peso: pesoManual,
          prazo: dadosCliente?.prazo_padrao ?? '',
          produtos: [],
          jbs: camposJbs(entrega),
        };
      }

      const produtos = (Array.isArray(entrega.produtos) ? entrega.produtos : []).map((produto) => {
        const codigo = String(produto.codigo ?? '').trim();
        const doCatalogo = catalogo.get(codigo);
        const qtd = Number(produto.qtd);
        if (!codigo || !Number.isFinite(qtd) || qtd < 1) {
          throw erro400(`entrega ${indice + 1}: produto com código ou quantidade inválida`);
        }
        const unidade = String(produto.unidade ?? doCatalogo?.unidade ?? 'kg');
        const categoriaInformada = String(produto.categoria ?? '').trim() || String(doCatalogo?.categoria ?? '').trim();
        return {
          // sem categoria cai em PÇS (pedido só de PÇS); o marcador deixa recusar isso em pedido de caixaria
          semCategoria: !categoriaInformada,
          codigo,
          descricao: String(produto.descricao ?? doCatalogo?.descricao ?? '').trim(),
          qtd,
          unidade,
          // Produto do cadastro vendido em peça/caixa pode ir em kg: aí a quantidade já é o peso.
          peso: doCatalogo && unidade.trim().toLowerCase() === 'kg' ? 1 : Number(doCatalogo?.peso ?? produto.peso ?? 1) || 1,
          preco: Number(produto.preco ?? 0) || 0,
          prazo: String(produto.prazo ?? dadosCliente?.prazo_padrao ?? ''),
          // categoria vazia conta como ausente: cai na do catálogo e, sem ela, em PÇS — o mesmo
          // padrão que `categoriasDoPedido` usa quando nenhum produto tem categoria; sem isso o
          // pedido sairia com histórico PÇS e nenhuma linha dentro.
          categoria:
            String(produto.categoria ?? '').trim() ||
            String(doCatalogo?.categoria ?? '').trim() ||
            'PÇS',
        };
      });
      if (produtos.length === 0) throw erro400(`entrega ${indice + 1}: inclua ao menos um produto`);

      const peso = produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0);
      return {
        cliente,
        operacao,
        destino,
        pesoManual: null,
        peso,
        prazo: dadosCliente?.prazo_padrao ?? '',
        produtos,
        jbs: camposJbs(entrega),
      };
    });

    // a instrução e a Inst. Filial sempre saem no PDF: sem elas, o pedido sai mesmo assim, mas com o aviso
    entregas.forEach((entrega, indice) => {
      const faltam = [!entrega.jbs?.instrucao && 'a instrução', !entrega.jbs?.inst_filial && 'a Inst. Filial'].filter(Boolean);
      if (faltam.length) avisos.push(`entrega ${indice + 1} (${entrega.cliente}) está sem ${faltam.join(' e ')}: o PDF sai com "—"`);
    });

    // produto sem categoria cairia em PÇS e o pedido de caixaria ganharia um cartão PÇS com o mesmo número
    const fora = produtosForaDeCaixaria(entregas);
    if (fora.length) {
      const lista = fora.map((item) => `${item.codigo} – ${item.descricao} (entrega ${item.entrega})`).join('; ');
      throw erro400(`produto(s) fora de caixaria: ${lista}. Ajuste a categoria no cadastro antes de emitir.`);
    }

    const resumo = resumoPedido({ entregas });
    const categoriaPedido = resumo.categorias;
    // A sequência pertence à categoria: um número igual em outra categoria é outro pedido.
    const anterior = emitidoDe(db, numero, categoriaPedido);
    // quem é, só pelo que o servidor conferiu na sessão: o nome do registro de atividades pode ser digitado
    const equipe = papel(req);
    const conta = usuarioDaSessao(req);
    const uid = identidadeFirebaseDaSessao(req);
    const quem = conta !== null ? `conta:${conta}` : uid ? `firebase:${uid}` : null;
    const semPermissao = () =>
      [...new Set([...categoriasDoPedido(entregas), ...(emitidoDe(db, numero, categoriaPedido)?.categorias ?? [])])].some((categoria) => {
        const existente = emitidoDe(db, numero, categoria);
        return existente && !podeSubstituir(db, { papel: equipe, quem, numero, categorias: existente.categorias });
      });
    const recusar = () => res.status(403).json({ error: `já existe o pedido ${numero}. Para substituir, peça a TI ou a Administração` });
    if (semPermissao()) return recusar();
    if (anterior && bruto.substituir !== true) {
      return res.status(409).json({ error: `já existe o pedido ${numero} na categoria ${categoriaPedido}`, existe: true });
    }
    const sigla = siglaDaUnidade(bruto.unidade);
    // a mesma carga já pode existir como cartão sem instrução (planilha ou digitação): pergunta antes de emitir outra
    if (/CXS/.test([].concat(categoriaPedido).join(',')) && (bruto.semDuplicar === true || (bruto.emitirMesmoAssim !== true && bruto.substituir !== true))) {
      const parecidos = cartoesParecidos(db, { sigla, embarque: bruto.dataEmbarque, numero });
      if (parecidos.length) return res.status(409).json({ error: mensagemCartoesParecidos(parecidos), parecidos: true, cartoes: parecidos });
    }
    const pedidoPdf = {
      numero,
      sigla,
      categorias: resumo.categorias,
      atencao: String(bruto.atencao ?? ''),
      local: String(bruto.local ?? ''),
      unidade: String(bruto.unidade ?? ''),
      observacao: String(bruto.observacao ?? ''),
      dataEmissao: bruto.dataEmissao,
      dataEmbarque: bruto.dataEmbarque,
      dataEntrega: bruto.dataEntrega,
      pesoTotal: resumo.pesoTotal,
      veiculo: resumo.veiculo,
      nfsRemessa: resumo.nfsRemessa,
      entregas,
    };

    const buffer = await gerarPdf(pedidoPdf, { clientes: clientesPorNome });
    // enquanto o PDF era montado outro envio pode ter ficado com o número; daqui ao COMMIT não há espera
    if (semPermissao()) return recusar();
    if (!anterior && bruto.substituir !== true && emitidoDe(db, numero, categoriaPedido)) {
      return res.status(409).json({ error: `já existe o pedido ${numero} na categoria ${categoriaPedido}`, existe: true });
    }
    const arquivo = nomeArquivoPdf({
      numero,
      categorias: resumo.categorias,
      sigla,
      dataEmbarque: bruto.dataEmbarque,
    });

    const salvoEm = [];
    for (const pasta of pastasDoPdf()) {
      try {
        gravarAtomico(path.join(pasta, arquivo), buffer);
        salvoEm.push(pasta);
      } catch {
        avisos.push(`não foi possível gravar em ${pasta}`);
      }
    }
    if (salvoEm.length === 0) throw new Error('nenhuma pasta de PDF disponível');

    const categoriasHistorico = categoriasDoPedido(entregas);
    const agora = new Date().toISOString();
    let registradoNoHistorico = false;
    const payloadClone = {
      numero,
      categoria: categoriaPedido,
      atencao: pedidoPdf.atencao,
      local: pedidoPdf.local,
      unidade: pedidoPdf.unidade,
      observacao: pedidoPdf.observacao,
      data_pedido: dataBr(bruto.dataEmissao),
      data_embarque: dataBr(bruto.dataEmbarque),
      data_entrega: dataBr(bruto.dataEntrega),
      entregas: entregas.map((e) => ({
        cliente: e.cliente,
        destino: e.destino,
        operacao: e.operacao,
        ...(e.pesoManual != null ? { peso_manual: e.pesoManual } : {}),
        ...e.jbs,
        produtos: e.produtos.map((p) => ({
          codigo: p.codigo,
          descricao: p.descricao,
          qtd: p.qtd,
          unidade: p.unidade,
          peso: p.peso,
          preco: p.preco,
          prazo: p.prazo,
          categoria: p.categoria,
        })),
      })),
    };

    // O número é ocupado numa única transação: histórico e clone entram juntos ou não
    // entram. `BEGIN IMMEDIATE` pega o lock de escrita antes de qualquer INSERT, então
    // duas máquinas digitando o mesmo número não se intercalam.
    db.exec('BEGIN IMMEDIATE');
    try {
      // substituindo: o pedido novo pode ter outras categorias, e as antigas não podem sobrar
      if (anterior) {
        const categoriasAnteriores = anterior.categorias;
        const parametros = categoriasAnteriores.map(() => '?').join(', ');
        db.prepare(`DELETE FROM emissor_pedidos_semana WHERE numero = ? AND categoria IN (${parametros})`)
          .run(numero, ...categoriasAnteriores);
      }
      if (categoriasHistorico.length > 0) {
        const inserir = db.prepare(
          `INSERT OR REPLACE INTO emissor_pedidos_semana
             (numero, categoria, sigla, data_embarque, data_entrega, criado_em, linhas)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const categoria of categoriasHistorico) {
          const linhas = JSON.stringify(linhasHistorico(entregas, clientesPorNome, categoria));
          inserir.run(numero, categoria, sigla, bruto.dataEmbarque, bruto.dataEntrega, agora, linhas);
        }
        registradoNoHistorico = true;
      }
      db.prepare(
        'INSERT OR REPLACE INTO emissor_pedidos_clonagem (numero, categoria, criado_em, payload) VALUES (?, ?, ?, ?)',
      ).run(numero, categoriaPedido, agora, JSON.stringify(payloadClone));
      registrarAutor(db, { numero, categorias: [categoriaPedido, ...categoriasHistorico], quem });
      db.exec('COMMIT');
    } catch (erro) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // transação já desfeita pelo SQLite: nada a fazer
      }
      throw erro;
    }

    try {
      fs.mkdirSync(CLONES_DIR, { recursive: true });
      gravarAtomico(path.join(CLONES_DIR, nomeArquivoClone(numero, categoriaPedido)), JSON.stringify(payloadClone, null, 2));
    } catch {
      avisos.push(`não foi possível gravar o clone em ${CLONES_DIR}`);
    }

    avisos.push(...retirarPdfs(anterior, arquivo));

    // o pedido gerado já aparece em Cargas, sem esperar a planilha
    let cartaoAtualizado = false;
    try {
      const daPlanilha = sincronizarCargas(db, payloadClone, {
        pedidoNovo: !anterior,
        gerado: true,
        assumirPlanilha: Boolean(anterior),
      });
      if (anterior && daPlanilha.length) avisos.push('a carga deste pedido veio de uma planilha do S: e não foi alterada');
      // sem unidade, ou com o cartão excluído em Cargas, não há o que atualizar
      cartaoAtualizado = !daPlanilha.length && temCartaoDoPedido(db, payloadClone);
    } catch (erro) {
      console.error(`carga do pedido ${numero}:`, erro);
      avisos.push('o pedido foi gerado, mas não entrou em Cargas');
    }

    // Inst. Filial, placa, motorista e transportadora do PDF vão para a carga de caixaria
    try {
      if (gravarTransporteDoPedido(db, payloadClone)) refreshAutoFields();
    } catch (erro) {
      console.error(`transporte do pedido ${numero}:`, erro);
      avisos.push('o pedido foi gerado, mas a carga não recebeu placa e instrução');
    }

    // gerou de novo com o mesmo número: guarda o que mudou, para a tela mostrar que a correção valeu
    let correcao = null;
    if (anterior) {
      try {
        const mudancas = anterior.clone
          ? diferencaPedido(normalizarClone(anterior.clone), payloadClone)
          : ['Não havia a versão anterior guardada para comparar'];
        correcao = { mudancas, cartao: cartaoAtualizado };
        registrarCorrecao(db, { numero, categoria: categoriaPedido, ...correcao }, agora);
      } catch (erro) {
        console.error(`correção do pedido ${numero}:`, erro);
        avisos.push('o pedido foi corrigido, mas a lista do que mudou não foi guardada');
      }
    }

    // a previsão só enfeita o e-mail: se falhar, o pedido já está gerado
    let previsao = [];
    if (resumo.categorias.includes('PÇS')) {
      try {
        previsao = previsaoDoEmail(payloadClone, cadastroDasCargas(db));
      } catch (erro) {
        console.error(`previsão do pedido ${numero}:`, erro);
      }
    }

    res.json({
      ok: true,
      correcao,
      pedido: {
        categorias: resumo.categorias,
        pesoTotal: resumo.pesoTotal,
        valor: resumo.valor,
        veiculo: resumo.veiculo,
        // em PÇS o e-mail do carro fala em paradas, não em notas
        entregas: resumo.categorias.includes('PÇS') ? paradasDe(entregas).length : resumo.entregas,
        nfsRemessa: resumo.nfsRemessa,
        registradoNoHistorico,
        previsao,
      },
      arquivo,
      salvoEm,
      download: `/api/emissor/pedidos/pdf/${encodeURIComponent(arquivo)}`,
      avisos,
    });
  } catch (erro) {
    if (erro?.status) return res.status(erro.status).json({ error: erro.message });
    responderErro(res, erro, 'não consegui gerar o pedido');
  }
});

/**
 * PDF pelo número, para o Histórico de pedidos: o arquivo emitido; se ele não está nesta máquina,
 * um refeito pelo clone com o cadastro de hoje, marcado no nome e sem gravar nada.
 */
router.get('/pedidos/:numero/pdf', async (req, res) => {
  const numero = String(req.params.numero ?? '');
  if (!/^\d{1,10}$/.test(numero)) return res.status(400).json({ error: 'número de pedido inválido' });
  // vazios valem "não informado"
  const sigla = String(req.query.sigla ?? '');
  const embarque = String(req.query.embarque ?? '');
  if (!/^[A-Za-z0-9]{0,8}$/.test(sigla) || !/^(\d{4}-\d{2}-\d{2})?$/.test(embarque)) {
    return res.status(400).json({ error: 'unidade ou embarque inválido' });
  }
  try {
    const db = ler();
    const categoria = String(req.query.categoria ?? '');
    const registro = emitidoDaLinha(db, numero, sigla, embarque, categoria);
    const guardado = pdfGuardado(registro);
    let nome = guardado?.nome;
    let buffer = guardado ? fs.readFileSync(guardado.caminho) : null;
    if (!buffer && registro.clone) {
      const refeito = await pdfDoClone(db, registro.clone, registro.categoria);
      nome = refeito.arquivo.replace(/\.pdf$/, ' (refeito com o cadastro atual).pdf');
      buffer = refeito.buffer;
    }
    if (!buffer) return res.status(404).json({ error: 'PDF não encontrado para este pedido' });
    res.attachment(nome).type('application/pdf').send(buffer);
  } catch (erro) {
    if (erro?.status) return res.status(erro.status).json({ error: erro.message });
    responderErro(res, erro, 'não consegui ler o PDF do pedido');
  }
});

router.get('/pedidos/pdf/:arquivo', (req, res) => {
  const nome = String(req.params.arquivo ?? '');
  if (!NOME_PDF.test(nome) || path.basename(nome) !== nome) {
    return res.status(400).json({ error: 'nome de arquivo inválido' });
  }
  // `sendFile` com callback: arquivo apagado (ou pasta fora do ar) entre a checagem e a leitura
  // cai no callback como ENOENT e vira o mesmo JSON de erro. Sem o callback o Express responde
  // a página HTML dele, com stack e caminho absoluto.
  res.sendFile(nome, { root: PDF_LOCAL_DIR }, (erro) => {
    if (!erro) return;
    if (res.headersSent) {
      console.error('falha ao enviar o PDF do pedido (resposta já iniciada):', erro);
      return;
    }
    if (erro.code === 'ENOENT' || erro.code === 'ENOTDIR') {
      return res.status(404).json({ error: 'PDF não encontrado nesta máquina' });
    }
    responderErro(res, erro, 'não consegui ler o PDF do pedido');
  });
});
