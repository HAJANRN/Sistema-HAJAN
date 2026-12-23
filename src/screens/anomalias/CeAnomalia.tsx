import { numeroParaCalculo } from '../../anomalias/formulario';
import { useEffect, useState, type KeyboardEvent, type MutableRefObject } from 'react';
import { api, type AnomaliaEnvio } from '../../api';
import { ArquivosDaAnomalia } from './ArquivosDaAnomalia';
import { anexosPadrao, montarCe, type ItemCe, devolucaoDigitada, totaisItens } from '../../anomalias/ce';
import type { Anomalia, TipoAnomalia } from '../../anomalias/regras';

type Props = {
  anomalia: Anomalia;
  /** Tipo e produtos como estão na ficha, mesmo antes de salvar. */
  tipo: TipoAnomalia;
  produtos: { itens_ce: ItemCe[]; peso_faltante: number | null };
  /** Editada no bloco "Entrega" da ficha; entra no texto do e-mail. */
  transportadora: string;
  /** O número da CE é um só: o que se digita aqui vale para a ficha. */
  onCe: (ce: string) => void;
  /** A ficha está cobrando o número da CE. */
  faltaCe: boolean;
  /** O que está na CE, para o "Salvar" da ficha gravar junto. */
  pendente: MutableRefObject<CePendente | null>;
};

export type CePendente = { dados: AnomaliaEnvio; usouCe: boolean; invalido: string | null };

type CeForm = {
  ce: string;
  pedido: string;
  nf_devolucao: string;
  data_devolucao: string;
  /** Null = automático (soma da quebra). */
  valor_devolucao: string | null;
  ce_destinatario: string;
  data_embarque: string;
  racc: string;
  anexos: string;
};

const txt = (n: number | null | undefined) => (typeof n === 'number' ? String(n).replace('.', ',') : '');
const num = numeroParaCalculo;
const RACC = ['Embarque', 'Comercial', 'Transporte', 'Indústria'];
/** Campos que só o texto da CE usa, na ordem em que aparecem nele. */
const DO_TEXTO = ['ce_destinatario', 'data_embarque', 'racc', 'anexos'] as const;

function deAnomalia(a: Anomalia): CeForm {
  return {
    ...(Object.fromEntries(DO_TEXTO.map((c) => [c, a[c] ?? ''])) as Pick<CeForm, (typeof DO_TEXTO)[number]>),
    ce: a.ce,
    pedido: a.pedido ?? '',
    nf_devolucao: a.nf_devolucao ?? '',
    data_devolucao: a.data_devolucao ?? '',
    valor_devolucao: txt(devolucaoDigitada(a.valor_devolucao, a.itens_ce ?? [])) || null,
  };
}

/** Monta o e-mail de CE para a JBS. */
export function CeAnomalia({ anomalia, tipo, produtos, transportadora, onCe, faltaCe, pendente }: Props) {
  const [f, setF] = useState<CeForm>(() => deAnomalia(anomalia));
  const [aviso, setAviso] = useState<string | null>(null);
  const [arquivos, setArquivos] = useState<string[]>([]);

  // sem número de CE ou sem "At. Sr." ainda: sugere o próximo número do ano e o último destinatário (dá para trocar)
  useEffect(() => {
    if (anomalia.ce.trim() && anomalia.ce_destinatario) return;
    let ativo = true;
    api
      .anomaliaProximaCe()
      .then(({ ce, destinatario }) => {
        if (!ativo) return;
        setF((v) => ({ ...v, ce: v.ce.trim() ? v.ce : ce, ce_destinatario: v.ce_destinatario || destinatario }));
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [anomalia.ce, anomalia.ce_destinatario]);

  // o número sugerido só é gravado quando usado (digitar, copiar, abrir o e-mail ou avançar): salvar à toa não gasta número
  const [usouCe, setUsouCe] = useState(false);
  const mudar = (campo: keyof CeForm, valor: string) => setF((v) => ({ ...v, [campo]: valor }));

  const itens = produtos.itens_ce;
  const somaQuebra = totaisItens(itens ?? []).valor;
  const devolucao = f.valor_devolucao ?? (somaQuebra > 0 ? txt(somaQuebra) : '');
  const doTexto = Object.fromEntries(DO_TEXTO.map((c) => [c, f[c]])) as Pick<CeForm, (typeof DO_TEXTO)[number]>;
  const email = montarCe({
    ...anomalia,
    tipo,
    ...doTexto,
    ce: f.ce,
    pedido: f.pedido,
    transportadora,
    nf_devolucao: f.nf_devolucao,
    data_devolucao: f.data_devolucao,
    valor_devolucao: num(devolucao),
    itens_ce: itens,
    ok_jbs_em: anomalia.ok_jbs_em,
    arquivos,
  });

  const dados: AnomaliaEnvio = {
    ...doTexto,
    tipo,
    ce: f.ce,
    pedido: f.pedido,
    transportadora,
    nf_devolucao: f.nf_devolucao,
    data_devolucao: f.data_devolucao,
    // automático não é gravado: o valor da planilha ainda pode preencher depois
    valor_devolucao: f.valor_devolucao === null ? null : num(devolucao),
    ...produtos,
  };
  useEffect(() => {
    const invalido = devolucao.trim() && num(devolucao) === null ? 'Valor da devolução: informe um número válido.' : null;
    pendente.current = { dados, usouCe, invalido };
    return () => {
      pendente.current = null;
    };
  });

  async function copiar(texto: string, nome: string) {
    setUsouCe(true);
    try {
      await navigator.clipboard.writeText(texto);
      setAviso(`${nome} copiado.`);
    } catch {
      setAviso(`Não consegui copiar o ${nome.toLowerCase()}; selecione o texto e copie.`);
    }
  }

  const mailto = `mailto:?subject=${encodeURIComponent(email.assunto)}&body=${encodeURIComponent(email.corpo)}`;
  const semEnter = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') event.preventDefault();
  };

  return (
    <fieldset className="card anomalia-bloco" onKeyDown={semEnter}>
      <legend>CE e resposta da JBS</legend>
      <div className="anomalia-grade">
        <label>
          <span>Nº da CE</span>
          <input
            name="ce"
            className={faltaCe ? 'anom-agora' : undefined}
            value={f.ce}
            onChange={(e) => {
              setUsouCe(true);
              mudar('ce', e.target.value);
              onCe(e.target.value);
            }}
            placeholder="ex.: 1077/26"
          />
        </label>
        <label>
          <span>Pedido Hajan</span>
          <input value={f.pedido} onChange={(e) => mudar('pedido', e.target.value)} />
        </label>
        <label>
          <span>NF de devolução</span>
          <input value={f.nf_devolucao} onChange={(e) => mudar('nf_devolucao', e.target.value)} />
        </label>
        <label>
          <span>Data da devolução</span>
          <input type="date" value={f.data_devolucao} onChange={(e) => mudar('data_devolucao', e.target.value)} />
        </label>
        <label>
          <span>Valor da devolução (R$)</span>
          <input
            inputMode="decimal"
            value={devolucao}
            onChange={(e) => mudar('valor_devolucao', e.target.value)}
            // apagou o que tinha escrito: volta a calcular
            onBlur={() => f.valor_devolucao?.trim() === '' && setF((v) => ({ ...v, valor_devolucao: null }))}
          />
        </label>
      </div>

      <div className="anomalia-grade">
        <label>
          <span>At. Sr.</span>
          <input value={f.ce_destinatario} onChange={(e) => mudar('ce_destinatario', e.target.value)} />
        </label>
        <label>
          <span>Data do faturamento</span>
          <input type="date" value={f.data_embarque} readOnly={Boolean(anomalia.data_faturamento)} onChange={(e) => mudar('data_embarque', e.target.value)} />
        </label>
        <label>
          <span>RACC</span>
          <select value={f.racc} onChange={(e) => mudar('racc', e.target.value)}>
            <option value="">—</option>
            {/* valor antigo escrito de outro jeito continua valendo */}
            {(RACC.includes(f.racc) || !f.racc ? RACC : [...RACC, f.racc]).map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
      <ArquivosDaAnomalia id={anomalia.id} onNomes={setArquivos} />
      <label className="anomalia-obs">
        <span>Anexos</span>
        <textarea
          value={f.anexos}
          onChange={(e) => mudar('anexos', e.target.value)}
          placeholder={anexosPadrao({ ...anomalia, ...doTexto, nf_devolucao: f.nf_devolucao, arquivos })}
          rows={4}
        />
      </label>

      <label className="anomalia-obs">
        <span>Assunto do e-mail</span>
        <input readOnly value={email.assunto} />
      </label>
      <label className="anomalia-obs">
        <span>Texto do e-mail</span>
        <textarea readOnly value={email.corpo} rows={12} />
      </label>
      <div className="emissor-acoes">
        <button type="button" className="btn ghost" onClick={() => void copiar(email.assunto, 'Assunto')}>
          Copiar assunto
        </button>
        <button type="button" className="btn ghost" onClick={() => void copiar(email.corpo, 'Texto')}>
          Copiar texto
        </button>
        <a className="btn ghost" href={mailto} onClick={() => setUsouCe(true)}>
          Abrir no e-mail
        </a>
      </div>

      {aviso && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}
    </fieldset>
  );
}
