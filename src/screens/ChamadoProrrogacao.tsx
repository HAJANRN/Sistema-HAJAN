import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { api } from '../api';
import { diasValidos, listaDeNotas, MAX_DIAS, MAX_PARCELAS, montarChamado, somarDias, unidadeDoPedido, type NotaChamado } from '../cargas/chamadoProrrogacao';
import { clientesDoPedido } from '../cargas/emailAtraso';
import { buscaNoGmail, htmlDaMensagem, respostaRegistrada, type Autorizacao } from '../cargas/conversaProrrogacao';
import { casamentosDasNotas, escolherLoja, notasDoPedido, type Loja } from '../cargas/emailProrrogacao';
import { linkGmail } from '../emissor/emailCarro';
import type { Order, Prorrogacao } from '../types';
import { ChamadoParcelas, linhasVazias, notaCompleta, parcelasDe, type LinhaParcela } from './ChamadoParcelas';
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

  return (
    <dialog
      ref={dialogo}
      className="vendas-dialogo email-atraso chamado-prorrogacao"
      aria-labelledby="chamado-prorrogacao-titulo"
      onCancel={(event) => {
        event.preventDefault();
        onFechar();
      }}
    >
      <div className="email-carro">
        <h3 id="chamado-prorrogacao-titulo">
          Chamado de prorrogação · {order.type} {order.number} {order.route}
        </h3>
        <label>
          <span>Cliente</span>
          <select
            value={indice}
            onChange={(event) => {
              setIndice(Number(event.target.value));
              setNotas(null);
              setAutorizacao(null);
              setCodigoDigitado(null);
              setLinhas({});
              setEditado({});
            }}
          >
            {clientes.map((c, i) => (
              <option key={`${c.apelido}-${i}`} value={i}>
                {c.apelido}
              </option>
            ))}
          </select>
        </label>
        {lojas.length > 1 && (
          <label>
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
        <label>
          <span>Código do cliente</span>
          <input value={codigo} onChange={(event) => mudou(setCodigoDigitado)(event.target.value)} />
        </label>
        {avisoLoja && <p className="hint" role="status">{avisoLoja}</p>}
        <label>
          <span>Notas fiscais</span>
          <input
            value={textoNotas}
            placeholder="Digite o número da nota"
            onChange={(event) => {
              setNotas(event.target.value);
              setAutorizacao(null);
              setLinhas({});
              setEditado({});
            }}
          />
        </label>
        <label>
          <span>Dias a prorrogar</span>
          <input
            type="number"
            min={1}
            max={MAX_DIAS}
            step={1}
            value={dias}
            onChange={(event) => {
              setDias(event.target.value);
              setLinhas((atuais) =>
                Object.fromEntries(
                  Object.entries(atuais).map(([numero, parcelas]) => [
                    numero,
                    parcelas.map((parcela) => ({ ...parcela, novaData: '' })),
                  ]),
                ),
              );
              setEditado({});
            }}
          />
        </label>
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
        {resposta && (
          <label className="chamado-autorizacao">
            <input
              type="checkbox"
              checked={Boolean(autorizacao)}
              onChange={(event) => {
                setAutorizacao(event.target.checked ? resposta : null);
                setEditado({});
              }}
            />
            <span>
              Citar na mensagem: autorizado por {resposta.nome} em {resposta.data.split('-').reverse().join('/')}. Marque só se a
              resposta foi mesmo uma autorização.
            </span>
          </label>
        )}
        <label>
          <span>Unidade do pedido</span>
          <input value={unidade} onChange={(event) => mudou(setUnidade, order.type === 'CHQ' ? CHAVE_UNIDADE : undefined)(event.target.value)} />
        </label>
        <label>
          <span>Divisão comercial</span>
          <input type="number" min={1} step={1} value={divisao} onChange={(event) => mudou(setDivisao, CHAVE_DIVISAO)(event.target.value)} />
        </label>
        <label>
          <span>Para</span>
          <input value={para} onChange={(event) => { setPara(event.target.value); localStorage.setItem(CHAVE_PARA, event.target.value); }} />
        </label>
        <label>
          <span>Assinatura</span>
          <input value={assinatura} onChange={(event) => mudou(setAssinatura, CHAVE_ASSINATURA)(event.target.value)} />
        </label>
        <label>
          <span>Assunto</span>
          <input value={assunto} onChange={(event) => setEditado((e) => ({ ...e, assunto: event.target.value }))} />
        </label>
        <p className="hint">Mantenha o número da nota no assunto: é por ele que o sistema acha a resposta.</p>
        <label>
          <span>Mensagem</span>
          <textarea rows={12} value={corpo} onChange={(event) => setEditado((e) => ({ ...e, corpo: event.target.value }))} />
        </label>
        <p className="hint chamado-passos">
          O chamado vai dentro da conversa antiga: abra a mensagem com a autorização, clique em <strong>Responder</strong>, troque o “Para”,
          cole a mensagem copiada e anexe a nota e o(s) formulário(s) baixados.
        </p>
        <AvisoModelo modelo={modelo} onEnviar={(arquivo) => void enviar(arquivo)} />
        {erroModelo && <p className="hint" role="status">{erroModelo}</p>}
        {falta && <p className="hint" role="status">Preencha {falta} para enviar.</p>}
        {avisoAcao && <p className="hint" role="status">{avisoAcao}</p>}
        <div className="emissor-acoes">
          {listaNotas.map((nota) => (
            <button
              key={nota}
              type="button"
              className="btn ghost"
              disabled={Boolean(falta) || modelo.estado !== 'pronto' || !divisaoOk}
              onClick={() => void baixar(nota)}
            >
              {listaNotas.length > 1 ? `Baixar formulário NF ${nota}` : 'Baixar formulário'}
            </button>
          ))}
          <button
            type="button"
            className="btn"
            disabled={!listaNotas.length}
            onClick={() => window.open(buscaNoGmail(listaNotas), '_blank', 'noopener')}
          >
            Achar o e-mail antigo
          </button>
          <button type="button" className="btn" disabled={Boolean(falta)} onClick={() => void copiar()}>
            {copiado ? 'Copiado' : 'Copiar mensagem'}
          </button>
          <button type="button" className="btn ghost" disabled={Boolean(falta)} onClick={abrirNoGmail}>
            Abrir e-mail novo
          </button>
          <button type="button" className="btn ghost" onClick={onFechar}>
            Fechar
          </button>
        </div>
      </div>
    </dialog>
  );
}
