import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import {
  diaBr,
  nomeTipo,
  quilos,
  seloDaCarga,
  textoDaCarga,
  toneladas,
  type CargaSugerida,
  type PedidoFora,
  type Sugestoes,
} from '../../cargas/textoSugestao';
import '../../cargas-sugeridas.css';

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);
const horaBr = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function Cartao({ carga }: { carga: CargaSugerida }) {
  const [copiado, setCopiado] = useState<'sim' | 'falhou' | null>(null);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(textoDaCarga(carga));
      setCopiado('sim');
    } catch {
      setCopiado('falhou');
    }
  };

  return (
    <article className={carga.fecha ? 'sug-carga fecha' : 'sug-carga'}>
      <header className="sug-carga-topo">
        <h4>
          {carga.unidade} · {nomeTipo(carga.temperatura)}
        </h4>
        <strong className="sug-peso">{toneladas(carga.kg)}</strong>
      </header>
      <p className="sug-selos">
        <span className="sug-selo situacao">{seloDaCarga(carga)}</span>
        <span className="sug-selo">{carga.regiao}</span>
        {carga.previsao && <span className="sug-selo">previsão</span>}
        {carga.outraUnidade && <span className="sug-selo">outra unidade</span>}
      </p>
      <ul className="sug-itens">
        {carga.itens.map((i) => (
          <li key={`${i.numero}-${i.codigo}`}>
            <span>
              <b>{i.cliente}</b> {i.descricao} ({i.codigo})
            </span>
            <span className="sug-kg">{quilos(i.kg)}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn ghost small" onClick={() => void copiar()}>
        {copiado === 'sim' ? 'Copiado' : copiado === 'falhou' ? 'Não consegui copiar' : 'Copiar'}
      </button>
    </article>
  );
}

function Fora({ titulo, pedidos }: { titulo: string; pedidos: PedidoFora[] }) {
  if (!pedidos.length) return null;
  return (
    <section className="sug-bloco">
      <h3>{titulo}</h3>
      <ul className="sug-itens">
        {pedidos.map((p) => (
          <li key={p.numero}>
            <span>
              <b>{p.cliente}</b> pedido {p.numero}
              {p.conferir ? `: ${p.conferir}` : ''}
            </span>
            <span className="sug-kg">{quilos(p.kg)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Vendas → Sugestões de carga: o que dá para carregar com os pedidos ainda em MTZ e o estoque das unidades. */
export function CargasSugeridas() {
  const [dados, setDados] = useState<Sugestoes | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setDados(await api.cargasSugeridas());
      setErro(null);
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui carregar as sugestões'));
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const enviar = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    setEnviando(true);
    setAviso(null);
    setErro(null);
    try {
      const r = await api.pedidosPdfEnviar(arquivo);
      setAviso(r.salvo ? `PDF lido: ${r.mtz} pedidos em MTZ.` : 'Esse PDF é mais antigo que o atual; nada mudou.');
      await carregar();
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui enviar o PDF'));
    } finally {
      setEnviando(false);
    }
  };

  const datas = dados ? [...new Set([...dados.cargas, ...dados.faltas].map((c) => c.embarque))].sort() : [];
  const pronto = dados?.pedidos && dados.estoque;

  return (
    <section className="sug" aria-label="Sugestões de carga">
      <div className="sug-topo">
        <p>
          {dados?.pedidos ? `Pedidos impressos em ${horaBr(dados.pedidos.impressoEm)}` : 'Sem pedidos'}
          {' · '}
          {dados?.estoque ? `Estoque recebido em ${horaBr(dados.estoque.recebidoEm)}` : 'sem estoque'}
        </p>
        <label className="btn ghost small">
          {enviando ? 'Enviando…' : 'Enviar PDF'}
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="sug-arquivo"
            disabled={enviando}
            onChange={(e) => {
              void enviar(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {aviso && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}
      {!dados && !erro && <p className="hint">Carregando…</p>}
      {dados && !dados.pedidos && (
        <p className="hint">Ainda não chegou o PDF "PEDIDOS HAJAN". Ele entra sozinho pelo e-mail, ou use Enviar PDF.</p>
      )}
      {dados && !dados.estoque && (
        <p className="hint">Ainda não há estoque. Ele entra pelo e-mail, ou envie a planilha na aba Estoque.</p>
      )}
      {pronto && !datas.length && <p className="hint">Nenhum pedido em MTZ no último PDF.</p>}

      {datas.map((data) => {
        const cargas = dados!.cargas.filter((c) => c.embarque === data);
        const faltas = dados!.faltas.filter((f) => f.embarque === data);
        return (
          <section className="sug-bloco" key={data}>
            <h3>Embarque {diaBr(data)}</h3>
            <div className="sug-grade">
              {cargas.map((c, i) => (
                <Cartao key={`${c.unidade}-${c.regiao}-${c.temperatura}-${i}`} carga={c} />
              ))}
            </div>
            {faltas.length > 0 && (
              <details className="sug-faltas" open={!cargas.length}>
                <summary>Faltam {toneladas(faltas.reduce((a, f) => a + f.kg, 0))} sem estoque para esta data</summary>
                <ul className="sug-itens">
                  {faltas.map((f) => (
                    <li key={`${f.numero}-${f.codigo}`}>
                      <span>
                        <b>{f.cliente}</b> {f.descricao} ({f.codigo})
                      </span>
                      <span className="sug-kg">{quilos(f.kg)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        );
      })}

      {pronto && (
        <>
          <Fora titulo="Sem filial (fora da conta)" pedidos={dados.semFilial} />
          <Fora titulo="Conferir (fora da conta)" pedidos={dados.conferir} />
        </>
      )}
    </section>
  );
}
