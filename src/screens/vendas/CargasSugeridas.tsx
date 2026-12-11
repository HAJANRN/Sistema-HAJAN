import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import {
  diaBr,
  itensPorCliente,
  nomeTipo,
  numVeiculo,
  ordenarCargas,
  parteDaCarga,
  quilos,
  resumoDoDia,
  seloDaCarga,
  textoDaCarga,
  toneladas,
  type CargaSugerida,
  type OrdemCargas,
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

  const { percentual, resto } = parteDaCarga(carga);

  return (
    <article className={carga.fecha ? 'sug-carga fecha' : 'sug-carga'}>
      <header className="sug-carga-topo">
        <h4>
          {carga.regiao}
          <small>Sai da unidade {carga.unidade}</small>
        </h4>
        <span className={`sug-selo ${carga.temperatura === 'RESFRIADO' ? 'resfriado' : 'congelado'}`}>
          {nomeTipo(carga.temperatura)}
        </span>
      </header>

      <div className="sug-ocupacao">
        <p>
          <strong className="sug-peso">{toneladas(carga.kg)}</strong> nossas, {numVeiculo(carga.capacidade)} de{' '}
          {toneladas(carga.capacidade)}
        </p>
        <div className="sug-barra" aria-hidden="true">
          <span style={{ width: `${percentual}%` }} />
        </div>
        <p className="sug-situacao">
          <b>{seloDaCarga(carga)}</b>
          {resto > 0 && `: sobram ${toneladas(resto)} para eles`}
        </p>
      </div>

      {(carga.previsao || carga.outraUnidade) && (
        <ul className="sug-avisos">
          {carga.previsao && <li>Previsão: o estoque dessa data ainda não foi informado.</li>}
          {carga.outraUnidade && <li>Os pedidos atuais da HAJAN não usam essa unidade: confirme antes.</li>}
        </ul>
      )}

      <ul className="sug-itens">
        {itensPorCliente(carga.itens).map((grupo) => (
          <li key={grupo.cliente} className="sug-cliente">
            <p>
              <b>{grupo.cliente}</b>
              <b className="sug-kg">{quilos(grupo.kg)}</b>
            </p>
            <ul>
              {grupo.itens.map((i) => (
                <li key={`${i.numero}-${i.codigo}`}>
                  <span>
                    {i.descricao} <small>pedido {i.numero}, código {i.codigo}</small>
                  </span>
                  <span className="sug-kg">{quilos(i.kg)}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <button type="button" className="btn ghost small" onClick={() => void copiar()}>
        {copiado === 'sim' ? 'Copiado' : copiado === 'falhou' ? 'Não consegui copiar' : 'Copiar para pedir a carga'}
      </button>
    </article>
  );
}

/** Explicação para quem não é de tecnologia. Começa aberta e a pessoa pode recolher. */
function ComoLer() {
  return (
    <details className="sug-como" open>
      <summary>Como ler esta tela</summary>
      <p>
        Um caminhão leva <b>pedidos nossos e de outros representantes</b>. Aqui aparece só a <b>nossa parte</b>: os
        pedidos HAJAN que ainda esperam uma unidade (frigorífico) e têm carne no estoque.
      </p>
      <div className="sug-legenda">
        <span><i className="nossa" /> Pedidos nossos</span>
        <span><i className="outros" /> Espaço para outros representantes</span>
      </div>
      <ol>
        <li>Veja a data de embarque, começando pela mais próxima.</li>
        <li>Cada quadro é uma carga sugerida: para onde vai, de onde sai e quem são os clientes.</li>
        <li>Toque em "Copiar para pedir a carga" e cole no WhatsApp ou no e-mail.</li>
      </ol>
      <p>É só uma sugestão: nada é reservado nem alterado no sistema da JBS.</p>
    </details>
  );
}

function Fora({ titulo, explicacao, pedidos }: { titulo: string; explicacao: string; pedidos: PedidoFora[] }) {
  if (!pedidos.length) return null;
  return (
    <section className="sug-bloco">
      <h3>{titulo}</h3>
      <p className="hint">{explicacao}</p>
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
  const [ordem, setOrdem] = useState<OrdemCargas>('sugerida');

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
      setAviso(r.salvo ? `PDF lido: ${r.mtz} pedidos esperando unidade.` : 'Esse PDF é mais antigo que o atual; nada mudou.');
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
          {dados?.pedidos ? `Lista de pedidos de ${horaBr(dados.pedidos.impressoEm)}` : 'Sem lista de pedidos'}
          {' · '}
          {dados?.estoque ? `Estoque de ${horaBr(dados.estoque.recebidoEm)}` : 'sem estoque'}
        </p>
        <label className="btn ghost small">
          {enviando ? 'Enviando…' : 'Enviar PDF de pedidos'}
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

      <ComoLer />

      {pronto && new Set(dados!.cargas.map((c) => c.embarque)).size < dados!.cargas.length && (
        <label className="sug-ordem">
          Ordenar cargas
          <select value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemCargas)}>
            <option value="sugerida">Ordem sugerida</option>
            <option value="crescente">Peso crescente (menor primeiro)</option>
            <option value="decrescente">Peso decrescente (maior primeiro)</option>
          </select>
        </label>
      )}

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
      {pronto && !datas.length && <p className="hint">Nenhum pedido esperando unidade no último PDF.</p>}

      {datas.map((data) => {
        const cargas = ordenarCargas(dados!.cargas.filter((c) => c.embarque === data), ordem);
        const faltas = dados!.faltas.filter((f) => f.embarque === data);
        const resumo = resumoDoDia(cargas, faltas);
        return (
          <section className="sug-bloco" key={data}>
            <div className="sug-data">
              <h3>Embarque {diaBr(data)}</h3>
              <p>
                {resumo.cargas === 1 ? '1 carga' : `${resumo.cargas} cargas`} · {toneladas(resumo.kg)} nossas
                {resumo.falta > 0 && ` · ${toneladas(resumo.falta)} sem estoque`}
              </p>
            </div>
            <div className="sug-grade">
              {cargas.map((c) => (
                <Cartao key={dados!.cargas.indexOf(c)} carga={c} />
              ))}
            </div>
            {faltas.length > 0 && (
              <details className="sug-faltas" open={!cargas.length}>
                <summary>{toneladas(resumo.falta)} dos nossos pedidos ainda sem carne no estoque (ver quais)</summary>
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
          <Fora
            titulo="Pedidos com a unidade em branco"
            explicacao="No PDF o campo da unidade veio vazio, por isso não entraram nas cargas acima."
            pedidos={dados.semFilial}
          />
          <Fora
            titulo="Pedidos para conferir à mão"
            explicacao="O sistema não conseguiu ler com segurança, por isso não entraram nas cargas acima."
            pedidos={dados.conferir}
          />
        </>
      )}
    </section>
  );
}
