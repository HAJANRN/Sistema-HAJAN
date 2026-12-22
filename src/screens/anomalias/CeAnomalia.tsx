import { useEffect, useState, type KeyboardEvent, type MutableRefObject } from 'react';
import { api, type AnomaliaEnvio } from '../../api';
import { ArquivosDaAnomalia } from './ArquivosDaAnomalia';
import { anexosPadrao, montarCe, totaisItens, type ItemCe } from '../../anomalias/ce';
import type { Anomalia, TipoAnomalia } from '../../anomalias/regras';

type Props = {
  anomalia: Anomalia;
  /** Tipo e produtos como estão na ficha, mesmo antes de salvar. */
  tipo: TipoAnomalia;
  produtos: { itens_ce: ItemCe[]; peso_faltante: number | null };
  /** Número inválido na ficha: não grava. */
  invalido: string | null;
  onSalva: (a: Anomalia) => void;
  /** O que está na CE, para o "Salvar alterações" da ficha gravar junto. */
  pendente: MutableRefObject<CePendente | null>;
};

export type CePendente = { editado: boolean; dados: AnomaliaEnvio };

type CeForm = {
  ce: string;
  pedido: string;
  transportadora: string;
  nf_devolucao: string;
  data_devolucao: string;
  valor_devolucao: string;
  ra: string;
  peso_aceito: string;
  ce_destinatario: string;
  data_embarque: string;
  carga: string;
  racc: string;
  anexos: string;
};

const txt = (n: number | null | undefined) => (typeof n === 'number' ? String(n).replace('.', ',') : '');
const num = (s: string) => {
  const t = s.trim().replace(',', '.');
  return t === '' || !Number.isFinite(Number(t)) ? null : Number(t);
};
/** Campos que só o texto da CE usa, na ordem em que aparecem nele. */
const DO_TEXTO = ['ce_destinatario', 'data_embarque', 'carga', 'racc', 'anexos'] as const;

function deAnomalia(a: Anomalia): CeForm {
  return {
    ...(Object.fromEntries(DO_TEXTO.map((c) => [c, a[c] ?? ''])) as Pick<CeForm, (typeof DO_TEXTO)[number]>),
    ce: a.ce,
    pedido: a.pedido ?? '',
    transportadora: a.transportadora ?? '',
    nf_devolucao: a.nf_devolucao ?? '',
    data_devolucao: a.data_devolucao ?? '',
    valor_devolucao: txt(a.valor_devolucao),
    ra: a.ra,
    peso_aceito: txt(a.peso_aceito),
  };
}

const kg = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Monta o e-mail de CE para a JBS e registra a resposta (RA) dela. */
export function CeAnomalia({ anomalia, tipo, produtos, invalido, onSalva, pendente }: Props) {
  const [f, setF] = useState<CeForm>(() => deAnomalia(anomalia));
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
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

  const [editado, setEditado] = useState(false);
  const editar = (mudanca: (v: CeForm) => CeForm) => {
    setEditado(true);
    setF(mudanca);
  };
  const mudar = (campo: keyof CeForm, valor: string) => editar((v) => ({ ...v, [campo]: valor }));

  const itens = produtos.itens_ce;
  const totais = totaisItens(itens);
  const aceito = num(f.peso_aceito);
  const doTexto = Object.fromEntries(DO_TEXTO.map((c) => [c, f[c]])) as Pick<CeForm, (typeof DO_TEXTO)[number]>;
  const email = montarCe({
    ...anomalia,
    tipo,
    ...doTexto,
    ce: f.ce,
    pedido: f.pedido,
    transportadora: f.transportadora,
    nf_devolucao: f.nf_devolucao,
    data_devolucao: f.data_devolucao,
    valor_devolucao: num(f.valor_devolucao),
    itens_ce: itens,
    ok_jbs_em: anomalia.ok_jbs_em,
    arquivos,
  });

  const dados: AnomaliaEnvio = {
    ...doTexto,
    tipo,
    ce: f.ce,
    pedido: f.pedido,
    transportadora: f.transportadora,
    nf_devolucao: f.nf_devolucao,
    data_devolucao: f.data_devolucao,
    valor_devolucao: num(f.valor_devolucao),
    ra: f.ra,
    peso_aceito: aceito,
    ...produtos,
  };
  useEffect(() => {
    pendente.current = { editado, dados };
    return () => {
      pendente.current = null;
    };
  });

  async function salvar() {
    if (invalido) return setAviso(invalido);
    setOcupado(true);
    setAviso(null);
    try {
      const { ceRepetida = [], ...salva } = await api.anomaliaSalvar(anomalia.id, dados);
      setEditado(false);
      onSalva(salva);
      setAviso(
        ceRepetida.length ? `Gravado. Atenção: o número ${salva.ce} já está na NF ${ceRepetida.join(', ')}.` : 'Dados da CE gravados.',
      );
    } catch (cause) {
      setAviso(cause instanceof Error ? cause.message : 'não consegui gravar a CE');
    } finally {
      setOcupado(false);
    }
  }

  async function copiar(texto: string, nome: string) {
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
    <fieldset className="card anomalia-bloco" disabled={ocupado} onKeyDown={semEnter}>
      <legend>CE e resposta da JBS</legend>
      <div className="anomalia-grade">
        <label>
          <span>Nº da CE</span>
          <input
            value={f.ce}
            onChange={(e) => {
              mudar('ce', e.target.value);
            }}
            placeholder="ex.: 1077/26"
          />
        </label>
        <label>
          <span>Pedido Hajan</span>
          <input value={f.pedido} onChange={(e) => mudar('pedido', e.target.value)} />
        </label>
        <label>
          <span>Transportadora</span>
          <input value={f.transportadora} onChange={(e) => mudar('transportadora', e.target.value)} />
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
          <input inputMode="decimal" value={f.valor_devolucao} onChange={(e) => mudar('valor_devolucao', e.target.value)} />
        </label>
      </div>

      <div className="anomalia-grade">
        <label>
          <span>At. Sr.</span>
          <input value={f.ce_destinatario} onChange={(e) => mudar('ce_destinatario', e.target.value)} />
        </label>
        <label>
          <span>Data do embarque / NF</span>
          <input type="date" value={f.data_embarque} onChange={(e) => mudar('data_embarque', e.target.value)} />
        </label>
        <label>
          <span>Carga</span>
          <input value={f.carga} onChange={(e) => mudar('carga', e.target.value)} />
        </label>
        <label>
          <span>RACC</span>
          <input value={f.racc} onChange={(e) => mudar('racc', e.target.value)} />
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
        <a className="btn ghost" href={mailto}>
          Abrir no e-mail
        </a>
      </div>

      <div className="anomalia-grade">
        <label>
          <span>Nº da RA/RACC da JBS</span>
          <input value={f.ra} onChange={(e) => mudar('ra', e.target.value)} />
        </label>
        <label>
          <span>Quebra aceita pela JBS (kg)</span>
          <input inputMode="decimal" value={f.peso_aceito} onChange={(e) => mudar('peso_aceito', e.target.value)} />
        </label>
      </div>
      {aceito !== null && (
        <p className="hint" role="status">
          Pedimos {kg(totais.quebra_kg)} kg; a JBS aceitou {kg(aceito)} kg (diferença {kg(totais.quebra_kg - aceito)} kg).
        </p>
      )}
      <div className="emissor-acoes">
        <button type="button" className="btn" onClick={() => void salvar()}>
          {ocupado ? 'Gravando…' : 'Gravar CE e resposta'}
        </button>
      </div>
      {aviso && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}
    </fieldset>
  );
}
