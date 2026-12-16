import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Mail } from 'lucide-react';
import { abatimentosApi } from '../../abatimentos/api';
import { htmlDoEmail, montarEmail } from '../../abatimentos/email';
import { dataBr, dinheiro, parcelaDe, sugerir } from '../../abatimentos/regras';
import type { Grupo, Selecao } from '../../abatimentos/tipos';
import { linkGmail } from '../../emissor/emailCarro';
import { baixarArquivo, copiarRico } from '../../navegador';
import { DadosDeEnvio, useEnvio } from './DadosDeEnvio';

const PASSOS = ['Confira', 'Formulário', 'E-mail'];
const mensagem = (erro: unknown, padrao: string) => (erro instanceof Error && erro.message ? erro.message : padrao);

/** O pedido de um cliente em três passos; só é registrado no "Já enviei". */
export function PedidoAbatimento({ grupo, onFeito, onFechar }: { grupo: Grupo; onFeito: (texto: string) => void; onFechar: () => void }) {
  const [passo, setPasso] = useState(0);
  const [mudando, setMudando] = useState(false);
  // null = segue a sugestão; a pessoa só assume quando mexe
  const [marcadas, setMarcadas] = useState<string[] | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [cnpjDigitado, setCnpj] = useState<string | null>(null);
  const [arquivo, setArquivo] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [envio, mudarEnvio] = useEnvio();
  const tituloDoPasso = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setAviso('');
    tituloDoPasso.current?.focus();
  }, [passo]);

  const sugestao = sugerir(grupo);
  const aps = marcadas ?? sugestao.aps;
  const usadas = grupo.aps.filter((a) => aps.includes(a.titulo));
  const total = usadas.reduce((soma, a) => soma + a.saldo, 0);
  // com a escolha mudada, o boleto é sugerido só entre os créditos marcados
  const deMarcadas = sugerir({ ...grupo, aps: grupo.aps.map((a) => ({ ...a, livre: a.livre && aps.includes(a.titulo) })) });
  const numero = escolhido ?? deMarcadas.titulo;
  const titulo = grupo.titulos.find((t) => t.titulo === numero && t.livre && t.saldo > total);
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
      assinatura: envio.assinatura,
    };
  };

  const baixar = async () => {
    setAviso('Preparando o formulário…');
    try {
      const { blob, nome } = await abatimentosApi.formulario({ ...selecao, cnpj, solicitante: envio.assinatura.split('\n')[0] });
      baixarArquivo(blob, nome);
      setArquivo(nome);
      setAviso('Formulário baixado. Ele está na pasta Downloads.');
    } catch (erro) {
      setAviso(mensagem(erro, 'Não consegui montar o formulário. Tente de novo.'));
    }
  };

  const copiar = async () => {
    const dados = email();
    try {
      await copiarRico(montarEmail(dados).corpo, htmlDoEmail(dados));
      setAviso('Texto copiado. Cole no e-mail com Ctrl + V.');
    } catch {
      setAviso('Não consegui copiar. Use o botão “Abrir e-mail pronto”.');
    }
  };

  const abrirGmail = () => {
    const { assunto, corpo } = montarEmail(email());
    window.open(linkGmail({ para: envio.para, cc: envio.cc, assunto, corpo }), '_blank', 'noopener');
    setAviso('O Gmail abriu em outra aba. Anexe o formulário, envie e volte aqui.');
  };

  const jaEnviei = async () => {
    setEnviando(true);
    try {
      await abatimentosApi.criarPedido(selecao);
      onFeito(`Pedido de ${dinheiro(total)} de ${grupo.nome} registrado. Ele está em “Aguardando”.`);
    } catch (erro) {
      setAviso(mensagem(erro, 'Não consegui registrar o pedido. Tente de novo.'));
      setEnviando(false);
    }
  };

  const marcar = (ap: string, sim: boolean) => {
    setMarcadas(sim ? [...aps, ap] : aps.filter((a) => a !== ap));
    setCnpj(null);
    setArquivo('');
  };

  return (
    <div className="abat-pedido">
      <ol className="abat-passos">
        {PASSOS.map((nome, i) => (
          <li key={nome} className={i === passo ? 'atual' : i < passo ? 'feito' : undefined} aria-current={i === passo ? 'step' : undefined}>
            <span>{i < passo ? <Check size={13} aria-hidden="true" /> : i + 1}</span>
            {nome}
          </li>
        ))}
      </ol>

      {passo === 0 && (
        <>
          <h4 ref={tituloDoPasso} tabIndex={-1}>
            Confira o desconto
          </h4>
          {pronto ? (
            <>
              <p className="abat-frase">
                Vamos descontar <strong>{dinheiro(total)}</strong> do boleto da nota <strong>{titulo.nf}</strong>, que vence em{' '}
                <strong>{dataBr(titulo.vencimento)}</strong>, de {titulo.lojaNome}.
              </p>
              <dl className="abat-conta">
                <div>
                  <dt>Boleto hoje</dt>
                  <dd>{dinheiro(titulo.saldo)}</dd>
                </div>
                <div>
                  <dt>Desconto</dt>
                  <dd>− {dinheiro(total)}</dd>
                </div>
                <div className="abat-novo">
                  <dt>Boleto depois</dt>
                  <dd>{dinheiro(titulo.saldo - total)}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="abat-frase abat-alerta">
              {total ? `Os créditos marcados somam ${dinheiro(total)} e não cabem em nenhum boleto. Desmarque algum.` : 'Marque pelo menos um crédito.'}
            </p>
          )}

          <button type="button" className="link" aria-expanded={mudando || !pronto} onClick={() => setMudando(!mudando)}>
            {usadas.length} crédito{usadas.length === 1 ? '' : 's'} de devolução · mudar créditos ou boleto
          </button>
          {(mudando || !pronto) && (
            <>
              <ul className="abat-aps">
                {grupo.aps.map((a) => {
                  const motivo = !a.assinada ? 'falta assinar' : !a.livre ? 'já está em um pedido' : '';
                  return (
                    <li key={a.titulo}>
                      <label className={motivo ? 'abat-fora' : undefined}>
                        <input type="checkbox" checked={aps.includes(a.titulo)} disabled={Boolean(motivo)} onChange={(e) => marcar(a.titulo, e.target.checked)} />
                        <span>
                          Devolução de {dataBr(a.lancamento)} · {a.lojaNome}
                          <small>
                            nota de devolução {a.nfd || '—'}
                            {motivo && ` · ${motivo}`}
                          </small>
                        </span>
                        <strong>{dinheiro(a.saldo)}</strong>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <label className="abat-campo">
                <span>Boleto que vai receber o desconto</span>
                <select
                  value={titulo?.titulo ?? ''}
                  onChange={(e) => {
                    setEscolhido(e.target.value || null);
                    setCnpj(null);
                    setArquivo('');
                  }}
                >
                  <option value="">Escolha o boleto</option>
                  {grupo.titulos
                    .filter((t) => t.livre && t.saldo > total)
                    .map((t) => (
                      <option key={t.titulo} value={t.titulo}>
                        Nota {t.nf}, parcela {parcelaDe(t.titulo)} · vence {dataBr(t.vencimento)} · {dinheiro(t.saldo)} · {t.lojaNome}
                      </option>
                    ))}
                </select>
                {!escolhido && <small>{deMarcadas.motivo}</small>}
              </label>
            </>
          )}

          {pronto && !titulo.cnpj && (
            <label className="abat-campo">
              <span>CNPJ do cliente (não está no cadastro)</span>
              <input value={cnpj} inputMode="numeric" onChange={(e) => setCnpj(e.target.value)} />
            </label>
          )}

          <div className="abat-acoes">
            <button type="button" className="btn" disabled={!pronto} onClick={() => setPasso(1)}>
              Está certo, continuar
            </button>
            <button type="button" className="link" onClick={onFechar}>
              Fechar
            </button>
          </div>
        </>
      )}

      {passo === 1 && (
        <>
          <h4 ref={tituloDoPasso} tabIndex={-1}>
            Baixe o formulário
          </h4>
          <p className="abat-frase">É o arquivo que vai anexado no e-mail.</p>
          <DadosDeEnvio envio={envio} mudar={mudarEnvio} />
          <div className="abat-acoes">
            <button type="button" className={arquivo ? 'btn ghost' : 'btn'} disabled={!envio.para || !envio.assinatura} onClick={() => void baixar()}>
              <Download size={16} aria-hidden="true" />
              {arquivo ? 'Baixar de novo' : 'Baixar formulário'}
            </button>
            <button type="button" className={arquivo ? 'btn' : 'btn ghost'} disabled={!arquivo} onClick={() => setPasso(2)}>
              Continuar
            </button>
            <button type="button" className="link" onClick={() => setPasso(0)}>
              Voltar
            </button>
          </div>
        </>
      )}

      {passo === 2 && (
        <>
          <h4 ref={tituloDoPasso} tabIndex={-1}>
            Envie o e-mail
          </h4>
          <ol className="abat-como">
            <li>Clique em “Abrir e-mail pronto”.</li>
            <li>
              No Gmail, clique no clipe e anexe o arquivo <strong>{arquivo}</strong> (está em Downloads).
            </li>
            <li>
              Envie e volte aqui para clicar em <strong>Já enviei</strong>.
            </li>
          </ol>
          <div className="abat-acoes">
            <button type="button" className="btn" onClick={abrirGmail}>
              <Mail size={16} aria-hidden="true" />
              Abrir e-mail pronto
            </button>
            <button type="button" className="btn ghost" onClick={() => void copiar()}>
              <Copy size={16} aria-hidden="true" />
              Copiar o texto
            </button>
          </div>
          <div className="abat-acoes abat-final">
            <button type="button" className="btn" disabled={enviando} onClick={() => void jaEnviei()}>
              <Check size={16} aria-hidden="true" />
              Já enviei
            </button>
            <button type="button" className="link" onClick={() => setPasso(1)}>
              Voltar
            </button>
          </div>
        </>
      )}

      <p className="abat-aviso" role="status">
        {aviso}
      </p>
    </div>
  );
}
