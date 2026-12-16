import { useState } from 'react';
import { Copy, Download, Mail } from 'lucide-react';
import { abatimentosApi } from '../../abatimentos/api';
import { htmlDoEmail, montarEmail } from '../../abatimentos/email';
import { dataBr, dinheiro, parcelaDe, sugerir } from '../../abatimentos/regras';
import type { Grupo, Selecao } from '../../abatimentos/tipos';
import { linkGmail } from '../../emissor/emailCarro';
import { baixarArquivo, copiarRico } from '../../navegador';

const CHAVES = { para: 'abatimento-para', cc: 'abatimento-cc', assinatura: 'abatimento-assinatura' };
const mensagem = (erro: unknown, padrao: string) => (erro instanceof Error && erro.message ? erro.message : padrao);

/** Campo lembrado neste computador. */
function useGuardado(chave: string) {
  const [valor, setValor] = useState(() => localStorage.getItem(chave) ?? '');
  const mudar = (novo: string) => {
    setValor(novo);
    localStorage.setItem(chave, novo);
  };
  return [valor, mudar] as const;
}

/** Escolha das APs e do boleto de um grupo, a conta e o pedido pronto. */
export function PedidoAbatimento({ grupo, onMudou }: { grupo: Grupo; onMudou: () => void }) {
  // null = segue a sugestão; a pessoa só assume quando mexe
  const [marcadas, setMarcadas] = useState<string[] | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [cnpjDigitado, setCnpj] = useState<string | null>(null);
  const [feito, setFeito] = useState<Selecao | null>(null);
  const [aviso, setAviso] = useState('');
  const [para, setPara] = useGuardado(CHAVES.para);
  const [cc, setCc] = useGuardado(CHAVES.cc);
  const [assinatura, setAssinatura] = useGuardado(CHAVES.assinatura);

  const sugestao = sugerir(grupo);
  const aps = feito?.aps ?? marcadas ?? sugestao.aps;
  const usadas = grupo.aps.filter((a) => aps.includes(a.titulo));
  const total = usadas.reduce((soma, a) => soma + a.saldo, 0);
  // com a seleção mudada, a sugestão de boleto é refeita só com as APs marcadas
  const deMarcadas = sugerir({ ...grupo, aps: grupo.aps.map((a) => ({ ...a, livre: a.livre && aps.includes(a.titulo) })) });
  const numero = feito?.titulo ?? escolhido ?? deMarcadas.titulo;
  const titulo = grupo.titulos.find((t) => t.titulo === numero && (feito !== null || (t.livre && t.saldo > total)));
  const cnpj = cnpjDigitado ?? titulo?.cnpj ?? '';
  const pronto = titulo !== undefined && usadas.length > 0;
  const selecao: Selecao = { titulo: titulo?.titulo ?? '', aps };

  const email = () => {
    const agora = new Date();
    return {
      cliente: { nome: titulo?.lojaNome ?? '', cnpj: cnpj.replace(/\D/g, '') },
      nf: titulo?.nf ?? '',
      vencimento: titulo?.vencimento ?? '',
      saldo: titulo?.saldo ?? 0,
      abatimento: total,
      solicitadoEm: agora.toLocaleDateString('en-CA'),
      hora: agora.getHours(),
      assinatura,
    };
  };

  const registrar = async (feitoAgora: string) => {
    if (feito) return setAviso(feitoAgora);
    try {
      await abatimentosApi.criarPedido(selecao);
      setFeito(selecao);
      setAviso(`${feitoAgora} Pedido registrado.`);
      onMudou();
    } catch (erro) {
      setAviso(`${feitoAgora} Não registrei o pedido: ${mensagem(erro, 'tente de novo')}.`);
    }
  };

  const copiar = async () => {
    const dados = email();
    try {
      await copiarRico(montarEmail(dados).corpo, htmlDoEmail(dados));
    } catch {
      setAviso('Não consegui copiar. Use “Abrir no Gmail”.');
      return;
    }
    await registrar('Mensagem copiada.');
  };

  const abrirGmail = () => {
    const { assunto, corpo } = montarEmail(email());
    // abre já, no clique: depois do await o navegador bloquearia a janela
    window.open(linkGmail({ para, cc, assunto, corpo }), '_blank', 'noopener');
    void registrar('O Gmail abriu.');
  };

  const baixar = async () => {
    try {
      const { blob, nome } = await abatimentosApi.formulario({ ...selecao, cnpj, solicitante: assinatura.split('\n')[0] });
      baixarArquivo(blob, nome);
      setAviso('Formulário baixado.');
    } catch (erro) {
      setAviso(mensagem(erro, 'Não consegui montar o formulário.'));
    }
  };

  const marcar = (ap: string, sim: boolean) => {
    setMarcadas(sim ? [...aps, ap] : aps.filter((a) => a !== ap));
    setCnpj(null);
  };

  return (
    <div className="abat-pedido">
      <fieldset disabled={feito !== null}>
        <legend>Créditos (AP)</legend>
        <ul className="abat-aps">
          {grupo.aps.map((a) => {
            const motivo = !a.assinada ? 'sem assinatura' : !a.livre && !aps.includes(a.titulo) ? 'já em um pedido' : '';
            return (
              <li key={a.titulo}>
                <label className={motivo ? 'abat-fora' : undefined}>
                  <input type="checkbox" checked={aps.includes(a.titulo)} disabled={Boolean(motivo)} onChange={(e) => marcar(a.titulo, e.target.checked)} />
                  <span>
                    {a.lojaNome}
                    <small>
                      NFD {a.nfd || '—'} · nota {a.nf || '—'} · {dataBr(a.lancamento)}
                      {motivo && ` · ${motivo}`}
                    </small>
                  </span>
                  <strong>{dinheiro(a.saldo)}</strong>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      <label className="abat-campo">
        <span>Boleto que recebe o abatimento</span>
        <select
          value={titulo?.titulo ?? ''}
          disabled={feito !== null}
          onChange={(e) => {
            setEscolhido(e.target.value || null);
            setCnpj(null);
          }}
        >
          <option value="">Escolha o boleto</option>
          {grupo.titulos
            .filter((t) => (t.livre && t.saldo > total) || t.titulo === titulo?.titulo)
            .map((t) => (
              <option key={t.titulo} value={t.titulo}>
                NF {t.nf} · parcela {parcelaDe(t.titulo)} · vence {dataBr(t.vencimento)} · {dinheiro(t.saldo)} · {t.lojaNome}
              </option>
            ))}
        </select>
        {!feito && <small>{escolhido ? 'Escolhido por você.' : deMarcadas.motivo}</small>}
      </label>

      {pronto && (
        <>
          <dl className="abat-conta">
            <div>
              <dt>Valor atual</dt>
              <dd>{dinheiro(titulo.saldo)}</dd>
            </div>
            <div>
              <dt>Abatimento</dt>
              <dd>− {dinheiro(total)}</dd>
            </div>
            <div className="abat-novo">
              <dt>Novo valor</dt>
              <dd>{dinheiro(titulo.saldo - total)}</dd>
            </div>
          </dl>
          <div className="abat-campos">
            <label className="abat-campo">
              <span>CNPJ do cliente</span>
              <input value={cnpj} inputMode="numeric" onChange={(e) => setCnpj(e.target.value)} />
              {!cnpj && <small>Não está no cadastro: digite.</small>}
            </label>
            <label className="abat-campo">
              <span>Para</span>
              <input value={para} onChange={(e) => setPara(e.target.value)} />
            </label>
            <label className="abat-campo">
              <span>Com cópia</span>
              <input value={cc} onChange={(e) => setCc(e.target.value)} />
            </label>
            <label className="abat-campo">
              <span>Assinatura (nome na 1ª linha)</span>
              <textarea rows={3} value={assinatura} onChange={(e) => setAssinatura(e.target.value)} />
            </label>
          </div>
          <div className="abat-acoes">
            <button type="button" className="btn" onClick={() => void copiar()}>
              <Copy size={15} aria-hidden="true" />
              Copiar mensagem
            </button>
            <button type="button" className="btn ghost" onClick={abrirGmail}>
              <Mail size={15} aria-hidden="true" />
              Abrir no Gmail
            </button>
            <button type="button" className="btn ghost" onClick={() => void baixar()}>
              <Download size={15} aria-hidden="true" />
              Baixar formulário
            </button>
            {!feito && (
              <button type="button" className="link" onClick={() => void registrar('Feito.')}>
                Marcar como pedido
              </button>
            )}
          </div>
        </>
      )}
      <p className="hint" role="status">
        {aviso}
      </p>
    </div>
  );
}
