import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Download, FileText, Search, X } from 'lucide-react';
import { api } from '../api';
import { diasValidos, listaDeNotas, MAX_DIAS, MAX_PARCELAS, montarChamado, somarDias, unidadeDoPedido, type NotaChamado } from '../cargas/chamadoProrrogacao';
import { clientesDoPedido } from '../cargas/emailAtraso';
import { buscaNoGmail, htmlDaMensagem, respostaRegistrada, type Autorizacao } from '../cargas/conversaProrrogacao';
import { casamentosDasNotas, escolherLoja, notasDoPedido, type Loja } from '../cargas/emailProrrogacao';
import { linkGmail } from '../emissor/emailCarro';
import type { Order, Prorrogacao } from '../types';
import { ChamadoParcelas, linhasVazias, notaCompleta, parcelasDe, type LinhaParcela } from './ChamadoParcelas';
import { PreviaDoChamado } from './PreviaDoChamado';
import '../chamado.css';

const CHAVE_PARA = 'hajan-chamado-para';
const CHAVE_ASSINATURA = 'hajan-chamado-assinatura';
const CHAVE_DIVISAO = 'hajan-chamado-divisao';
const CHAVE_UNIDADE = 'hajan-prorrogacao-unidade';
const chaveLoja = (cliente: string) => `hajan-prorrogacao-loja-${cliente}`;

type Estado = 'carregando' | 'sem-modelo' | 'pronto';
interface Modelo {
  estado: Estado;
  podeEnviar: boolean;
}

const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const REVOGAR_URL_MS = 1000;

function baixarArquivo(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  // o navegador ainda lê o endereço depois do clique: revoga só um pouco depois
  window.setTimeout(() => URL.revokeObjectURL(url), REVOGAR_URL_MS);
}

interface PedidoDeFormulario {
  order: Order;
  nomeDoCliente: string;
  unidade: string;
  divisao: number;
  dias: number;
  nota: string;
  parcelas: NotaChamado['parcelas'];
}

/** O formulário de uma nota. */
async function baixarFormulario({ order, nomeDoCliente, unidade, divisao, dias, nota, parcelas }: PedidoDeFormulario) {
  const { blob, nome } = await api.baixarFormulario({
    data: hojeIso(),
    unidade: unidade.trim(),
    cliente: nomeDoCliente,
    divisao,
    tipo: order.type,
    numero: String(order.number),
    nota,
    parcelas: parcelas.map((p) => ({
      nota,
      valor: p.valor,
      vencimento: p.vencimento,
      dias: p.dias ?? dias,
      novaData: p.novaData || somarDias(p.vencimento, p.dias ?? dias),
    })),
  });
  baixarArquivo(blob, nome);
}

/** Aviso de modelo ausente, com o envio para quem pode. */
function AvisoModelo({ modelo, onEnviar }: { modelo: Modelo; onEnviar: (arquivo: File | undefined) => void }) {
  if (modelo.estado !== 'sem-modelo') return null;
  return (
    <p className="hint" role="status">
      O modelo do formulário ainda não foi enviado.
      {modelo.podeEnviar && (
        <label className="btn ghost chamado-modelo">
          Enviar modelo (.xlsx)
          <input
            type="file"
            accept=".xlsx"
            className="chat-sr-only"
            onChange={(event) => {
              const arquivo = event.target.files?.[0];
              event.target.value = '';
              onEnviar(arquivo);
            }}
          />
        </label>
      )}
    </p>
  );
}

/** Botão da tela do pedido de charque, SPG e caixaria: segundo passo da prorrogação. */
export function BotaoChamadoProrrogacao({ order, aoMudar }: { order: Order; aoMudar?: () => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" className="order-open botao-atraso botao-prorrogacao" onClick={() => setAberto(true)}>
        <FileText size={16} aria-hidden="true" />
        Abrir chamado
      </button>
      {aberto && <ChamadoProrrogacao order={order} aoMudar={aoMudar} onFechar={() => setAberto(false)} />}
    </>
  );
}

/** Lojas do cadastro com o nome do cliente: é de lá que sai o código. */
function useLojas(apelido: string, codigoDaNota: string, nomeDoCliente: string) {
  const [lojas, setLojas] = useState<Loja[]>([]);
  const [lojaId, setLojaId] = useState('');
  const [aviso, setAviso] = useState('');
  useEffect(() => {
    let ativo = true;
    setLojas([]);
    setLojaId('');
    setAviso('');
    if (!apelido) return;
    api
      .cadastrosListar('lojas', { q: codigoDaNota || apelido, limite: 50 })
      .then(({ itens }) => {
        if (!ativo) return;
        const achadas = itens.map((i) => ({ id: Number(i.id), codigo: String(i.codigo ?? ''), nome: String(i.nome ?? ''), cnpj: String(i.cnpj ?? '') }));
        const escolhida = escolherLoja(achadas, codigoDaNota, localStorage.getItem(chaveLoja(nomeDoCliente)));
        setLojas(achadas);
        setLojaId(escolhida ? String(escolhida.id) : '');
        setAviso(achadas.length ? '' : 'Cliente não achado no cadastro: digite o código.');
      })
      .catch(() => {
        if (ativo) setAviso('Não consegui buscar o cadastro: digite o código.');
      });
    return () => {
      ativo = false;
    };
  }, [apelido, codigoDaNota, nomeDoCliente]);
  return { lojas, lojaId, setLojaId, aviso };
}

/** Estado do modelo do formulário e o envio dele (só a gestão envia). */
function useModelo() {
  const [modelo, setModelo] = useState<Modelo>({ estado: 'carregando', podeEnviar: false });
  const [erro, setErro] = useState('');
  useEffect(() => {
    api
      .estadoModeloFormulario()
      .then(({ existe, podeEnviar }) => setModelo({ estado: existe ? 'pronto' : 'sem-modelo', podeEnviar }))
      .catch(() => setErro('Não consegui verificar o modelo do formulário.'));
  }, []);
  const enviar = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    try {
      await api.enviarModeloFormulario(arquivo);
      setModelo((m) => ({ ...m, estado: 'pronto' }));
      setErro('');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui enviar o modelo.');
    }
  };
  return { modelo, erro, enviar };
}

/** Respostas já registradas deste pedido; sem elas o chamado sai sem citar quem autorizou. */
function useRegistros(order: Order) {
  const [registros, setRegistros] = useState<Prorrogacao[]>([]);
  useEffect(() => {
    let ativo = true;
    api
      .prorrogacoesDoPedido(order.type, order.number, order.route)
      .then(({ itens }) => ativo && setRegistros(itens))
      .catch(() => ativo && setRegistros([]));
    return () => {
      ativo = false;
    };
  }, [order.type, order.number, order.route]);
  return registros;
}

/** Copia com a tabela formatada; navegador sem suporte copia só o texto. */
async function copiarMensagem(corpo: string) {
  if (typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(corpo);
  await navigator.clipboard.write([
    new ClipboardItem({
      'text/html': new Blob([htmlDaMensagem(corpo)], { type: 'text/html' }),
      'text/plain': new Blob([corpo], { type: 'text/plain' }),
    }),
  ]);
}

function ChamadoProrrogacao({ order, onFechar, aoMudar }: { order: Order; onFechar: () => void; aoMudar?: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const clientes = clientesDoPedido(order);
  const [indice, setIndice] = useState(0);
  const [dias, setDias] = useState('');
  const [codigoDigitado, setCodigoDigitado] = useState<string | null>(null);
  const [notas, setNotas] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<Record<string, LinhaParcela[]>>({});
  const [avisosTitulos, setAvisosTitulos] = useState<Record<string, string>>({});
  const [notasAcimaLimite, setNotasAcimaLimite] = useState<string[]>([]);
  const [carregandoTitulos, setCarregandoTitulos] = useState(false);
  const [unidade, setUnidade] = useState(() => unidadeDoPedido(order.type, order.route, localStorage.getItem(CHAVE_UNIDADE)));
  const [divisao, setDivisao] = useState(() => localStorage.getItem(CHAVE_DIVISAO) ?? '1');
  const [para, setPara] = useState(() => localStorage.getItem(CHAVE_PARA) ?? '');
  const [assinatura, setAssinatura] = useState(() => localStorage.getItem(CHAVE_ASSINATURA) ?? '');
  const [avisoAcao, setAvisoAcao] = useState('');
  const [copiado, setCopiado] = useState(false);
  /** Sem assinatura guardada, o bloco dela já vem aberto. */
  const [abrirExtras] = useState(() => !localStorage.getItem(CHAVE_ASSINATURA));
  /** Texto mexido à mão; volta a acompanhar os campos quando um deles muda. */
  const [editado, setEditado] = useState<{ assunto?: string; corpo?: string }>({});
  const { modelo, erro: erroModelo, enviar } = useModelo();

  const cliente = clientes[indice] ?? { apelido: '', cliente: '', codigo: '', notas: [] };
  const { apelido, codigo: codigoDaNota, cliente: nomeDoCliente } = cliente;
  const { lojas, lojaId, setLojaId, aviso: avisoLoja } = useLojas(apelido, codigoDaNota, nomeDoCliente);

  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  const loja = lojas.find((l) => String(l.id) === lojaId);
  const codigo = codigoDigitado ?? (codigoDaNota || (loja?.codigo ?? ''));
  const sugeridas = clientes.length === 1 ? notasDoPedido(order) : cliente.notas;
  const textoNotas = notas ?? sugeridas.join(' / ');
  const listaNotas = listaDeNotas(textoNotas);
  const chaveListaNotas = listaNotas.join('|');
  const usaFaturamento = Boolean(order.billing?.invoices?.length);
  const casamentos = useMemo(
    () =>
      casamentosDasNotas(
        order,
        chaveListaNotas.split('|').filter(Boolean),
        usaFaturamento ? codigoDaNota : '',
        usaFaturamento ? nomeDoCliente : '',
      ),
    [order, chaveListaNotas, usaFaturamento, codigoDaNota, nomeDoCliente],
  );
  const registros = useRegistros(order);
  const resposta = respostaRegistrada(registros, listaNotas);
  const [autorizacao, setAutorizacao] = useState<Autorizacao | null>(null);
  const linhasDa = (nota: string) => linhas[nota] ?? linhasVazias();
  const diasNum = Number(dias);

  useEffect(() => {
    const controlador = new AbortController();
    let ativo = true;
    const numeros = chaveListaNotas.split('|').filter(Boolean);
    setAvisosTitulos({});
    setNotasAcimaLimite([]);
    setLinhas({});
    if (!numeros.length) {
      setCarregandoTitulos(false);
      return () => controlador.abort();
    }
    if (!casamentos.length) {
      setAvisosTitulos({ _geral: 'Não encontrei o vínculo destas notas com o pedido; os dados precisam ser preenchidos manualmente.' });
      setCarregandoTitulos(false);
      return () => controlador.abort();
    }

    setCarregandoTitulos(true);
    api
      .notasDoPedido(casamentos, [], controlador.signal)
      .then(async ({ configurado, notas: encontradas }) => {
        if (!ativo) return;
        if (!configurado) {
          setAvisosTitulos({ _geral: 'A integração com o Drive não está configurada; os dados precisam ser preenchidos manualmente.' });
          return;
        }

        const carregadas = await Promise.all(
          numeros.map(async (numero) => {
            const correspondentes = encontradas.filter(
              (nota) =>
                nota.casamento &&
                casamentos.includes(nota.casamento) &&
                String(Number(nota.numero)) === String(Number(numero)),
            );
            if (!correspondentes.length) {
              return { numero, linhas: linhasVazias(), aviso: 'Nota não encontrada no Drive; preencha os dados manualmente.', excedente: false };
            }
            if (correspondentes.length > 1) {
              return { numero, linhas: linhasVazias(), aviso: 'Há mais de uma nota com este número e série; confira os dados manualmente.', excedente: false };
            }

            const nota = correspondentes[0];
            if (!nota.temXml) {
              return { numero, linhas: linhasVazias(), aviso: 'XML não disponível no Drive; preencha os dados manualmente.', excedente: false };
            }
            try {
              const titulos = await api.titulosDaNota(nota.chave, controlador.signal);
              const duplicatas = titulos.duplicatas;
              if (!duplicatas.length) {
                const valor = titulos.valor ?? nota.valor;
                const linhasNota = [
                  { valor: valor == null ? '' : String(valor), vencimento: '', novaData: '' },
                  ...linhasVazias().slice(1),
                ];
                return {
                  numero,
                  linhas: linhasNota,
                  aviso: 'O XML não informa duplicatas; o valor total foi preenchido, mas falta o vencimento.',
                  excedente: false,
                };
              }
              const linhasNota = duplicatas.slice(0, MAX_PARCELAS).map((duplicata) => ({
                valor: duplicata.valor == null ? '' : String(duplicata.valor),
                vencimento: duplicata.vencimento ?? '',
                novaData: '',
              }));
              return {
                numero,
                linhas: [...linhasNota, ...linhasVazias().slice(linhasNota.length)],
                aviso: duplicatas.length > MAX_PARCELAS
                  ? `O XML tem ${duplicatas.length} duplicatas, mas o formulário aceita no máximo ${MAX_PARCELAS}.`
                  : '',
                excedente: duplicatas.length > MAX_PARCELAS,
              };
            } catch (erro) {
              return {
                numero,
                linhas: linhasVazias(),
                aviso: erro instanceof Error ? erro.message : 'Não foi possível ler os títulos do XML.',
                excedente: false,
              };
            }
          }),
        );
        if (!ativo) return;
        setLinhas(Object.fromEntries(carregadas.map(({ numero, linhas }) => [numero, linhas])));
        setAvisosTitulos(Object.fromEntries(carregadas.filter(({ aviso }) => aviso).map(({ numero, aviso }) => [numero, aviso])));
        setNotasAcimaLimite(carregadas.filter(({ excedente }) => excedente).map(({ numero }) => numero));
      })
      .catch((erro: unknown) => {
        if (ativo && !controlador.signal.aborted) {
          setAvisosTitulos({ _geral: erro instanceof Error ? erro.message : 'Não foi possível buscar os dados das notas.' });
        }
      })
      .finally(() => {
        if (ativo) setCarregandoTitulos(false);
      });

    return () => {
      ativo = false;
      controlador.abort();
    };
  }, [casamentos, chaveListaNotas]);

  const pronto = montarChamado({
    apelido,
    cliente: nomeDoCliente,
    codigo,
    notas: listaNotas.map((nota) => ({ nota, parcelas: parcelasDe(linhasDa(nota)) })),
    dias: diasNum,
    tipo: order.type,
    numero: order.number,
    unidade,
    assinatura,
    hora: new Date().getHours(),
    autorizacao,
  });
  const assunto = editado.assunto ?? pronto.assunto;
  const corpo = editado.corpo ?? pronto.corpo;
  const notasCompletas = listaNotas.length > 0 && listaNotas.every((n) => notaCompleta(linhasDa(n)));
  const diasOk = diasValidos(diasNum);
  const divisaoOk = Number.isInteger(Number(divisao)) && Number(divisao) >= 1;
  const falta = [lojas.length > 0 && !loja && 'a loja', !diasOk && 'os dias (1 a 365)', !listaNotas.length && 'a nota fiscal', listaNotas.length > 0 && !notasCompletas && 'valor e vencimento de cada nota', notasAcimaLimite.length > 0 && 'nota com mais parcelas que o formulário comporta']
    .filter(Boolean)
    .join(', ');

  const mudou = <T,>(definir: (valor: T) => void, chave?: string) => (valor: T) => {
    definir(valor);
    if (chave) localStorage.setItem(chave, String(valor));
    setEditado({});
  };

  /** Uma nota por clique: num clique só o navegador barra do segundo arquivo em diante. */
  const baixar = async (nota: string) => {
    setAvisoAcao('');
    try {
      await baixarFormulario({ order, nomeDoCliente, unidade, divisao: Number(divisao), dias: diasNum, nota, parcelas: parcelasDe(linhasDa(nota)) });
    } catch (e) {
      setAvisoAcao(e instanceof Error ? e.message : 'Não consegui baixar o formulário.');
    }
  };

  const registrar = (feito: string) =>
    api
      .registrarProrrogacao({ etapa: 'chamado', tipo: order.type, numero: String(order.number), rota: order.route, cliente: apelido, notas: listaNotas, assunto })
      .then(() => aoMudar?.())
      .catch((e: unknown) => setAvisoAcao(`${feito}, mas não consegui registrar o chamado: ${e instanceof Error ? e.message : 'erro desconhecido'}`));

  const abrirNoGmail = () => {
    // abre já, no clique: depois do await o navegador bloquearia a janela
    window.open(linkGmail({ para, cc: '', assunto, corpo }), '_blank', 'noopener');
    setAvisoAcao('');
    void registrar('O Gmail abriu');
  };

  const copiar = async () => {
    setAvisoAcao('');
    try {
      await copiarMensagem(corpo);
    } catch {
      setCopiado(false);
      setAvisoAcao('Não consegui copiar: selecione o texto da mensagem e copie.');
      return;
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 2000);
    void registrar('A mensagem foi copiada');
  };

  const liberado = !falta;
  const trocarCliente = (novo: number) => {
    setIndice(novo);
    setNotas(null);
    setAutorizacao(null);
    setCodigoDigitado(null);
    setLinhas({});
    setEditado({});
  };
  const trocarNotas = (texto: string) => {
    setNotas(texto);
    setAutorizacao(null);
    setLinhas({});
    setEditado({});
  };
  /** Mudar os dias recalcula as novas datas, inclusive as que tinham sido ajustadas à mão. */
  const trocarDias = (texto: string) => {
    setDias(texto);
    setLinhas((atuais) =>
      Object.fromEntries(Object.entries(atuais).map(([numero, parcelas]) => [numero, parcelas.map((parcela) => ({ ...parcela, novaData: '' }))])),
    );
    setEditado({});
  };

  // no body: dentro da linha do tempo a janela herdaria o texto centrado e cinza da etapa
  return createPortal(
    <dialog
      ref={dialogo}
      className="chamado-prorrogacao"
      aria-labelledby="chamado-prorrogacao-titulo"
      onCancel={(event) => {
        event.preventDefault();
        onFechar();
      }}
    >
      <header className="chamado-topo">
        <div>
          <h3 id="chamado-prorrogacao-titulo">Chamado de prorrogação</h3>
          <p>
            Pedido {order.type} {order.number} · {order.route}
          </p>
        </div>
        <button type="button" className="chamado-fechar" aria-label="Fechar" onClick={onFechar}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="chamado-corpo">
        <div className="chamado-dados">
          <section className="chamado-bloco" aria-label="Cliente">
            <h4>Cliente</h4>
            <div className="chamado-grade cliente">
              <label className="chamado-campo">
                <span>Nome</span>
                <select value={indice} onChange={(event) => trocarCliente(Number(event.target.value))}>
                  {clientes.map((c, i) => (
                    <option key={`${c.apelido}-${i}`} value={i}>
                      {c.apelido}
                    </option>
                  ))}
                </select>
              </label>
              <label className="chamado-campo">
                <span>Código</span>
                <input inputMode="numeric" value={codigo} onChange={(event) => mudou(setCodigoDigitado)(event.target.value)} />
              </label>
            </div>
            {lojas.length > 1 && (
              <label className="chamado-campo">
                <span>Loja</span>
                <select
                  value={lojaId}
                  onChange={(event) => {
                    setLojaId(event.target.value);
                    localStorage.setItem(chaveLoja(nomeDoCliente), event.target.value);
                    setCodigoDigitado(null);
                    setEditado({});
                  }}
                >
                  <option value="">Escolha a loja</option>
                  {lojas.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nome} · {l.cnpj} ({l.codigo})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {avisoLoja && <p className="hint" role="status">{avisoLoja}</p>}
          </section>

          <section className="chamado-bloco" aria-label="Notas e prazo">
            <h4>Notas e prazo</h4>
            <div className="chamado-grade prazo">
              <label className="chamado-campo">
                <span>Notas fiscais</span>
                <input value={textoNotas} placeholder="Ex.: 123456 / 123457" onChange={(event) => trocarNotas(event.target.value)} />
              </label>
              <label className={`chamado-campo ${diasOk ? '' : 'pedindo'}`}>
                <span>Dias a prorrogar</span>
                <input autoFocus type="number" min={1} max={MAX_DIAS} step={1} value={dias} onChange={(event) => trocarDias(event.target.value)} />
              </label>
            </div>
            {carregandoTitulos && <p className="hint" role="status">Buscando valores e vencimentos no XML das notas…</p>}
            {avisosTitulos._geral && <p className="hint" role="status">{avisosTitulos._geral}</p>}
            {listaNotas.map((nota) => (
              <div key={nota}>
                {avisosTitulos[nota] && <p className="hint" role="status">{avisosTitulos[nota]}</p>}
                <ChamadoParcelas
                  nota={nota}
                  linhas={linhasDa(nota)}
                  dias={diasNum}
                  onMudar={(novas) => {
                    setLinhas((atual) => ({ ...atual, [nota]: novas }));
                    setEditado({});
                  }}
                />
              </div>
            ))}
          </section>

          <section className="chamado-bloco" aria-label="Formulário">
            <h4>Formulário</h4>
            <div className="chamado-grade">
              <label className="chamado-campo">
                <span>Unidade do pedido</span>
                <input value={unidade} onChange={(event) => mudou(setUnidade, order.type === 'CHQ' ? CHAVE_UNIDADE : undefined)(event.target.value)} />
              </label>
              <label className="chamado-campo">
                <span>Divisão comercial</span>
                <input type="number" min={1} step={1} value={divisao} onChange={(event) => mudou(setDivisao, CHAVE_DIVISAO)(event.target.value)} />
              </label>
            </div>
            <AvisoModelo modelo={modelo} onEnviar={(arquivo) => void enviar(arquivo)} />
            {erroModelo && <p className="hint" role="status">{erroModelo}</p>}
            <div className="chamado-arquivos">
              {listaNotas.map((nota) => (
                <button
                  key={nota}
                  type="button"
                  className="btn ghost"
                  disabled={!liberado || modelo.estado !== 'pronto' || !divisaoOk}
                  onClick={() => void baixar(nota)}
                >
                  <Download size={15} aria-hidden="true" />
                  {listaNotas.length > 1 ? `Baixar formulário NF ${nota}` : 'Baixar formulário'}
                </button>
              ))}
            </div>
          </section>

          <details className="chamado-bloco" open={abrirExtras}>
            <summary>Assinatura e e-mail novo</summary>
            <label className="chamado-campo">
              <span>Assinatura</span>
              <input value={assinatura} onChange={(event) => mudou(setAssinatura, CHAVE_ASSINATURA)(event.target.value)} />
            </label>
            <label className="chamado-campo">
              <span>Para (só no e-mail novo)</span>
              <input value={para} onChange={(event) => { setPara(event.target.value); localStorage.setItem(CHAVE_PARA, event.target.value); }} />
            </label>
            <button type="button" className="btn ghost" disabled={!liberado} onClick={abrirNoGmail}>
              Abrir e-mail novo
            </button>
            <p className="hint">Use só quando não houver conversa antiga: vai sem as tabelas formatadas.</p>
          </details>
        </div>

        <PreviaDoChamado
          assunto={assunto}
          corpo={corpo}
          onAssunto={(valor) => setEditado((e) => ({ ...e, assunto: valor }))}
          onCorpo={(valor) => setEditado((e) => ({ ...e, corpo: valor }))}
          resposta={resposta}
          citar={Boolean(autorizacao)}
          onCitar={(marcado) => {
            setAutorizacao(marcado ? resposta : null);
            setEditado({});
          }}
        />
      </div>

      <footer className="chamado-rodape">
        <p role="status" className={falta || avisoAcao ? 'chamado-falta' : undefined}>
          {avisoAcao || (falta ? `Falta preencher ${falta}.` : 'No e-mail da autorização: Responder, trocar o “Para”, colar e anexar.')}
        </p>
        <button
          type="button"
          className="btn ghost"
          disabled={!listaNotas.length}
          onClick={() => window.open(buscaNoGmail(listaNotas), '_blank', 'noopener')}
        >
          <Search size={15} aria-hidden="true" />
          Achar o e-mail antigo
        </button>
        <button type="button" className="btn" disabled={!liberado} onClick={() => void copiar()}>
          <Copy size={15} aria-hidden="true" />
          {copiado ? 'Copiado' : 'Copiar mensagem'}
        </button>
      </footer>
    </dialog>,
    document.body,
  );
}
