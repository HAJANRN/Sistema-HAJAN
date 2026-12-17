import { useEffect, useState, type KeyboardEvent } from 'react';
import { api } from '../../api';
import { montarCe, totaisItens, type ItemCe } from '../../anomalias/ce';
import type { Anomalia } from '../../anomalias/regras';

type Props = {
  anomalia: Anomalia;
  onSalva: (a: Anomalia) => void;
};

type ItemForm = { produto: string; faturado_kg: string; quebra_kg: string; preco: string };
type CeForm = {
  ce: string;
  pedido: string;
  transportadora: string;
  nf_devolucao: string;
  data_devolucao: string;
  valor_devolucao: string;
  ra: string;
  peso_aceito: string;
  itens: ItemForm[];
};

const txt = (n: number | null | undefined) => (typeof n === 'number' ? String(n).replace('.', ',') : '');
const num = (s: string) => {
  const t = s.trim().replace(',', '.');
  return t === '' || !Number.isFinite(Number(t)) ? null : Number(t);
};
const itemVazio = (): ItemForm => ({ produto: '', faturado_kg: '', quebra_kg: '', preco: '' });

function deAnomalia(a: Anomalia): CeForm {
  return {
    ce: a.ce,
    pedido: a.pedido ?? '',
    transportadora: a.transportadora ?? '',
    nf_devolucao: a.nf_devolucao ?? '',
    data_devolucao: a.data_devolucao ?? '',
    valor_devolucao: txt(a.valor_devolucao),
    ra: a.ra,
    peso_aceito: txt(a.peso_aceito),
    itens: (a.itens_ce ?? []).map((i) => ({ produto: i.produto, faturado_kg: txt(i.faturado_kg), quebra_kg: txt(i.quebra_kg), preco: txt(i.preco) })),
  };
}

const paraItens = (itens: ItemForm[]): ItemCe[] =>
  itens
    .filter((i) => i.produto.trim() || i.quebra_kg.trim())
    .map((i) => ({ produto: i.produto.trim(), faturado_kg: num(i.faturado_kg), quebra_kg: num(i.quebra_kg), preco: num(i.preco) }));

const ROTULO_ITEM: Record<keyof ItemForm, string> = { produto: 'Produto', faturado_kg: 'Faturado (kg)', quebra_kg: 'Quebra (kg)', preco: 'Preço' };

const kg = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Monta o e-mail de CE para a JBS e registra a resposta (RA) dela. */
export function CeAnomalia({ anomalia, onSalva }: Props) {
  const [f, setF] = useState<CeForm>(() => deAnomalia(anomalia));
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [sugerida, setSugerida] = useState(false);

  // sem número de CE ainda: sugere o próximo do ano (a pessoa confere e pode trocar)
  useEffect(() => {
    if (anomalia.ce.trim()) return;
    let ativo = true;
    api
      .anomaliaProximaCe()
      .then(({ ce }) => {
        if (!ativo) return;
        setF((v) => (v.ce.trim() ? v : { ...v, ce }));
        setSugerida(true);
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [anomalia.ce]);

  const mudar = (campo: Exclude<keyof CeForm, 'itens'>, valor: string) => setF((v) => ({ ...v, [campo]: valor }));
  const mudarItem = (i: number, campo: keyof ItemForm, valor: string) =>
    setF((v) => ({ ...v, itens: v.itens.map((item, j) => (j === i ? { ...item, [campo]: valor } : item)) }));

  const itens = paraItens(f.itens);
  const totais = totaisItens(itens);
  const aceito = num(f.peso_aceito);
  const email = montarCe({
    ...anomalia,
    ce: f.ce,
    pedido: f.pedido,
    transportadora: f.transportadora,
    nf_devolucao: f.nf_devolucao,
    data_devolucao: f.data_devolucao,
    valor_devolucao: num(f.valor_devolucao),
    itens_ce: itens,
    ok_jbs_em: anomalia.ok_jbs_em,
  });

  async function salvar() {
    setOcupado(true);
    setAviso(null);
    try {
      const salva = await api.anomaliaSalvar(anomalia.id, {
        ce: f.ce,
        pedido: f.pedido,
        transportadora: f.transportadora,
        nf_devolucao: f.nf_devolucao,
        data_devolucao: f.data_devolucao,
        valor_devolucao: num(f.valor_devolucao),
        ra: f.ra,
        peso_aceito: aceito,
        itens_ce: itens,
      });
      onSalva(salva);
      setSugerida(false);
      setAviso('Dados da CE gravados.');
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
              setSugerida(false);
              mudar('ce', e.target.value);
            }}
            placeholder="ex.: 1077/26"
          />
          {sugerida && <small className="hint">Próximo número do ano; confira antes de gravar.</small>}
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

      <table className="anomalia-itens">
        <thead>
          <tr>
            <th>Produto</th>
            <th>Faturado (kg)</th>
            <th>Quebra (kg)</th>
            <th>Preço (R$/kg)</th>
            <th aria-label="Remover" />
          </tr>
        </thead>
        <tbody>
          {f.itens.map((item, i) => (
            <tr key={i}>
              {(['produto', 'faturado_kg', 'quebra_kg', 'preco'] as const).map((campo) => (
                <td key={campo}>
                  <input
                    aria-label={`${ROTULO_ITEM[campo]} do item ${i + 1}`}
                    inputMode={campo === 'produto' ? undefined : 'decimal'}
                    value={item[campo]}
                    onChange={(e) => mudarItem(i, campo, e.target.value)}
                  />
                </td>
              ))}
              <td>
                <button type="button" className="btn ghost" onClick={() => setF((v) => ({ ...v, itens: v.itens.filter((_, j) => j !== i) }))}>
                  Remover
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        <button type="button" className="btn ghost" onClick={() => setF((v) => ({ ...v, itens: [...v.itens, itemVazio()] }))}>
          Adicionar item
        </button>{' '}
        Quebra total: {kg(totais.quebra_kg)} kg de {kg(totais.faturado_kg)} kg ({totais.percentual.toLocaleString('pt-BR')}%)
      </p>

      <label className="anomalia-obs">
        <span>Assunto do e-mail</span>
        <input readOnly value={email.assunto} />
      </label>
      <label className="anomalia-obs">
        <span>Texto do e-mail</span>
        <textarea readOnly value={email.corpo} rows={12} />
      </label>
      <p className="hint">Anexe a NF de devolução, a NF JBS e o registro de pesagem.</p>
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
