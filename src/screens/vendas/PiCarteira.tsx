import { Check, ChevronDown, Download, FileUp, Search, X } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { api } from '../../api';
import type { ArquivoPi, CarteiraPi, PedidoDaCarteira } from '../../types';
import {
  filtrarPedidos,
  numerosParaBaixar,
  porCliente,
  somar,
  type ClienteDaCarteira,
  type FiltroCarteira,
} from '../../vendas/carteira';
import '../../pi-carteira.css';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quilos = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} kg`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const mensagem = (causa: unknown, padrao: string) => (causa instanceof Error && causa.message ? causa.message : padrao);

function salvar(arquivo: Blob, nome: string) {
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome.replace(/[\\/:*?"<>|]/g, ' ');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** "FIGADO BOVINO, COSTELA e mais 2": o bastante para reconhecer o pedido. */
function resumoDosProdutos(produtos: string[]) {
  const nomes = [...new Set(produtos.map((p) => p.replace(/^\d+\s+/, '')))];
  const resto = nomes.length - 2;
  return nomes.slice(0, 2).join(', ') + (resto > 0 ? ` e mais ${resto}` : '');
}

type Baixar = (numeros: string[], nome: string) => void;
interface Acoes {
  ocupado: boolean;
  baixados: ReadonlySet<string>;
  baixar: Baixar;
}

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function EnvioDoPdf({
  atual,
  arquivos,
  ocupado,
  enviar,
  abrir,
}: {
  atual: ArquivoPi | null;
  arquivos: ArquivoPi[];
  ocupado: boolean;
  enviar: (arquivo: File) => void;
  abrir: (id: number) => void;
}) {
  const [arrastando, setArrastando] = useState(false);
  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setArrastando(false);
    const arquivo = e.dataTransfer.files[0];
    if (arquivo && !ocupado) enviar(arquivo);
  };
  const campo = (
    <input
      className="pic-arquivo"
      type="file"
      accept="application/pdf,.pdf"
      disabled={ocupado}
      onChange={(e) => {
        const arquivo = e.target.files?.[0];
        e.target.value = '';
        if (arquivo) enviar(arquivo);
      }}
    />
  );
  const alvo = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setArrastando(true);
    },
    onDragLeave: () => setArrastando(false),
    onDrop: soltar,
  };

  if (atual) {
    return (
      <div className={arrastando ? 'pic-atual arrastando' : 'pic-atual'} {...alvo}>
        <span>
          <b>{atual.nome}</b> · enviado em {quando(atual.enviadoEm)} · {plural(atual.pis, 'PI', 'PIs')}
          <small>Fica guardado: qualquer pessoa da equipe baixa as PIs sem mandar o arquivo de novo.</small>
        </span>
        {arquivos.length > 1 && (
          <select
            aria-label="Escolher outra carteira guardada"
            value={atual.id}
            disabled={ocupado}
            onChange={(e) => abrir(Number(e.target.value))}
          >
            {arquivos.map((a) => (
              <option key={a.id} value={a.id}>
                {quando(a.enviadoEm)} · {a.nome}
              </option>
            ))}
          </select>
        )}
        <label className="btn ghost small">
          <FileUp size={14} aria-hidden /> Enviar PDF novo
          {campo}
        </label>
      </div>
    );
  }
  return (
    <label className={arrastando ? 'card pic-soltar arrastando' : 'card pic-soltar'} {...alvo}>
      <FileUp size={30} aria-hidden />
      <b>Escolher o PDF dos pedidos</b>
      <span>Toque aqui ou arraste o arquivo “PEDIDOS HAJAN” que a JBS manda. Ele fica guardado para a equipe baixar as PIs depois.</span>
      {campo}
    </label>
  );
}

function LinhaDoPedido({ pedido, ocupado, baixados, baixar }: { pedido: PedidoDaCarteira } & Acoes) {
  const baixada = baixados.has(pedido.numero);
  return (
    <li className={pedido.repetidoDe ? 'pic-pedido repetido' : 'pic-pedido'}>
      <div className="pic-dados">
        <p>
          <b>Pedido {pedido.numero}</b> <span>{pedido.operacao}</span>
        </p>
        <p className="pic-produtos">{resumoDosProdutos(pedido.produtos)}</p>
        <p className="pic-detalhe">
          Embarque {pedido.embarque}. {pedido.endereco}
        </p>
        {pedido.repetidoDe && <p className="pic-selo">Repetido do pedido {pedido.repetidoDe}: não entra no lote</p>}
        {pedido.avisos.map((aviso) => (
          <p key={aviso} className="pic-selo alerta">
            {aviso}
          </p>
        ))}
      </div>
      <p className="pic-valor">
        <b>{brl(pedido.totalValor)}</b>
        <span>{quilos(pedido.totalKg)}</span>
      </p>
      <button
        type="button"
        className={baixada ? 'btn ghost small pic-baixada' : 'btn ghost small'}
        disabled={ocupado}
        onClick={() => baixar([pedido.numero], `PI ${pedido.numero}`)}
        aria-label={`${baixada ? 'Baixar de novo' : 'Baixar'} a PI do pedido ${pedido.numero}`}
      >
        {baixada ? <Check size={14} aria-hidden /> : <Download size={14} aria-hidden />} {baixada ? 'Baixada' : 'Baixar PI'}
      </button>
    </li>
  );
}

function Cliente({ grupo, aberto, alternar, ...acoes }: { grupo: ClienteDaCarteira; aberto: boolean; alternar: () => void } & Acoes) {
  const numeros = numerosParaBaixar(grupo.pedidos);
  const feitas = numeros.length > 0 && numeros.every((n) => acoes.baixados.has(n));
  return (
    <div className="card pic-cliente">
      <div className="pic-cliente-topo">
        <button type="button" className="pic-abrir" aria-expanded={aberto} onClick={alternar}>
          <ChevronDown size={18} aria-hidden />
          <span>
            <b>{grupo.cliente}</b>
            <small>
              {plural(grupo.pedidos.length, 'pedido', 'pedidos')}, {brl(grupo.totalValor)}, {quilos(grupo.totalKg)}
            </small>
            {grupo.comAviso > 0 && <span className="pic-selo alerta">{grupo.comAviso} com aviso</span>}
          </span>
        </button>
        {numeros.length > 0 && (
          <button
            type="button"
            className="btn ghost small"
            disabled={acoes.ocupado}
            onClick={() => acoes.baixar(numeros, `PI ${grupo.cliente}`)}
          >
            {feitas ? <Check size={14} aria-hidden /> : <Download size={14} aria-hidden />}{' '}
            {plural(numeros.length, 'PI', 'PIs')}
          </button>
        )}
      </div>
      {aberto && (
        <ul>
          {grupo.pedidos.map((p) => (
            <LinhaDoPedido key={p.numero} pedido={p} {...acoes} />
          ))}
        </ul>
      )}
    </div>
  );
}

const FILTROS: { id: FiltroCarteira; rotulo: string }[] = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'aviso', rotulo: 'Com aviso' },
  { id: 'repetidos', rotulo: 'Repetidos' },
];

function ListaDaCarteira({ carteira, ...acoes }: { carteira: CarteiraPi } & Acoes) {
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<FiltroCarteira>('todos');
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());

  const achados = filtrarPedidos(carteira.pedidos, busca, filtro);
  const grupos = porCliente(achados);
  const filtrando = busca.trim() !== '' || filtro !== 'todos';
  const lote = numerosParaBaixar(achados);
  const total = somar(carteira.pedidos);

  const alternar = (cliente: string) =>
    setAbertos((atual) => {
      const novo = new Set(atual);
      if (!novo.delete(cliente)) novo.add(cliente);
      return novo;
    });
  const limpar = () => {
    setBusca('');
    setFiltro('todos');
  };

  return (
    <>
      <div className="card pic-resumo">
        <p>
          <b>{plural(carteira.pis, 'PI pronta', 'PIs prontas')}</b>
          <span>
            {brl(total.totalValor)}, {quilos(total.totalKg)}
          </span>
        </p>
        <button type="button" className="btn" disabled={acoes.ocupado} onClick={() => acoes.baixar([], 'PIs da carteira')}>
          <Download size={15} aria-hidden /> Baixar todas
        </button>
      </div>

      <div className="pic-procura">
        <div className="pic-busca">
          <Search size={17} aria-hidden />
          <input
            type="search"
            value={busca}
            placeholder="Cliente, pedido, cidade ou produto"
            aria-label="Pesquisar na carteira"
            onChange={(e) => setBusca(e.target.value)}
          />
          {busca && (
            <button type="button" onClick={() => setBusca('')} aria-label="Limpar a pesquisa">
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
        <div className="pic-filtros" role="group" aria-label="Filtrar pedidos">
          {FILTROS.map(({ id, rotulo }) => {
            const quantos = filtrarPedidos(carteira.pedidos, '', id).length;
            return (
              <button key={id} type="button" aria-pressed={filtro === id} disabled={!quantos} onClick={() => setFiltro(id)}>
                {rotulo} <small>{quantos}</small>
              </button>
            );
          })}
        </div>
      </div>

      {filtrando && achados.length > 0 && (
        <div className="pic-achados">
          <p role="status">
            {plural(achados.length, 'pedido', 'pedidos')} de {plural(grupos.length, 'cliente', 'clientes')}
          </p>
          {filtro !== 'repetidos' && lote.length > 0 && (
            <button type="button" className="btn small" disabled={acoes.ocupado} onClick={() => acoes.baixar(lote, 'PIs da pesquisa')}>
              <Download size={14} aria-hidden /> Baixar {lote.length === 1 ? 'esta PI' : `estas ${lote.length} PIs`}
            </button>
          )}
        </div>
      )}

      {achados.length === 0 ? (
        <div className="card pic-vazio">
          <p role="status">Nenhum pedido encontrado{busca.trim() && ` para “${busca.trim()}”`}.</p>
          <button type="button" className="btn ghost small" onClick={limpar}>
            Ver todos os pedidos
          </button>
        </div>
      ) : (
        grupos.map((grupo) => (
          <Cliente
            key={grupo.cliente}
            grupo={grupo}
            // pesquisando, os resultados já aparecem abertos
            aberto={filtrando || abertos.has(grupo.cliente)}
            alternar={() => alternar(grupo.cliente)}
            {...acoes}
          />
        ))
      )}
    </>
  );
}

/** Vendas → PIs da carteira: o PDF de pedidos da JBS fica guardado; é só abrir e baixar as PIs. */
export function PiCarteira() {
  const [arquivos, setArquivos] = useState<ArquivoPi[]>([]);
  const [carteira, setCarteira] = useState<CarteiraPi | null>(null);
  const [baixados, setBaixados] = useState<ReadonlySet<string>>(new Set());
  const [ocupado, setOcupado] = useState('Procurando a carteira guardada…');
  const [erro, setErro] = useState('');

  const executar = async (rotulo: string, tarefa: () => Promise<void>) => {
    setOcupado(rotulo);
    setErro('');
    try {
      await tarefa();
    } catch (causa) {
      setErro(mensagem(causa, 'não consegui falar com o servidor'));
    } finally {
      setOcupado('');
    }
  };

  const mostrar = (lida: CarteiraPi) => {
    setCarteira(lida);
    setBaixados(new Set());
  };

  // ao abrir a tela, já mostra a carteira mais recente que a equipe enviou
  useEffect(() => {
    let ativo = true;
    void executar('Procurando a carteira guardada…', async () => {
      const guardados = await api.piCarteiraArquivos();
      if (!ativo) return;
      setArquivos(guardados);
      if (guardados[0]) mostrar(await api.piCarteiraArquivo(guardados[0].id));
    });
    return () => {
      ativo = false;
    };
  }, []);

  const enviar = (novo: File) =>
    void executar('Lendo o PDF…', async () => {
      const lida = await api.piCarteira(novo);
      mostrar(lida);
      setArquivos(await api.piCarteiraArquivos());
    });

  const abrir = (id: number) =>
    void executar('Abrindo a carteira…', async () => {
      mostrar(await api.piCarteiraArquivo(id));
    });

  // lista vazia = todas menos as repetidas (o servidor decide)
  const baixar: Baixar = (numeros, nome) =>
    void executar('Montando o PDF…', async () => {
      if (!carteira?.arquivo) return;
      salvar(await api.piCarteiraArquivoPdf(carteira.arquivo.id, numeros), `${nome}.pdf`);
      const feitos = numeros.length ? numeros : numerosParaBaixar(carteira.pedidos);
      setBaixados((atual) => new Set([...atual, ...feitos]));
    });

  return (
    <div className="pic">
      <EnvioDoPdf atual={carteira?.arquivo ?? null} arquivos={arquivos} ocupado={!!ocupado} enviar={enviar} abrir={abrir} />
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      <p className="pic-ocupado" role="status">
        {ocupado}
      </p>
      {carteira && (
        <ListaDaCarteira key={carteira.arquivo?.id} carteira={carteira} ocupado={!!ocupado} baixados={baixados} baixar={baixar} />
      )}
    </div>
  );
}
