import { Download, FileUp } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import type { CarteiraPi, PedidoDaCarteira } from '../types';
import { agruparPor } from '../utils';
import '../pi-carteira.css';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quilos = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} kg`;
const mensagem = (causa: unknown, padrao: string) => (causa instanceof Error && causa.message ? causa.message : padrao);

const porCliente = (pedidos: PedidoDaCarteira[]) =>
  [...agruparPor(pedidos, (p) => p.cliente)].sort(([a], [b]) => a.localeCompare(b, 'pt-BR'));

function salvar(arquivo: Blob, nome: string) {
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function LinhaDoPedido({ pedido, ocupado, baixar }: { pedido: PedidoDaCarteira; ocupado: boolean; baixar: () => void }) {
  return (
    <li className={pedido.repetidoDe ? 'pic-pedido repetido' : 'pic-pedido'}>
      <div>
        <p>
          <b>Pedido {pedido.numero}</b> <span>{pedido.operacao}</span>
        </p>
        <p className="pic-detalhe">
          {pedido.endereco}. Embarque {pedido.embarque}
        </p>
        {pedido.repetidoDe && <p className="pic-selo">Repetido do pedido {pedido.repetidoDe}: fica de fora</p>}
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
      <button type="button" className="btn ghost small" disabled={ocupado} onClick={baixar} aria-label={`Baixar a PI do pedido ${pedido.numero}`}>
        <Download size={14} aria-hidden /> Baixar PI
      </button>
    </li>
  );
}

/** Enviar o PDF de pedidos da JBS e baixar as PIs prontas. */
export function PiCarteiraScreen() {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [carteira, setCarteira] = useState<CarteiraPi | null>(null);
  const [ocupado, setOcupado] = useState('');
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

  const enviar = (novo: File) =>
    executar('Lendo o PDF…', async () => {
      setCarteira(null);
      const lida = await api.piCarteira(novo);
      setArquivo(novo);
      setCarteira(lida);
    });

  const baixar = (numero?: string) =>
    executar('Montando o PDF…', async () => {
      if (!arquivo) return;
      salvar(await api.piCarteiraPdf(arquivo, numero), numero ? `PI ${numero}.pdf` : 'PIs da carteira.pdf');
    });

  const repetidos = carteira ? carteira.total - carteira.pis : 0;
  const comAviso = carteira?.pedidos.filter((p) => p.avisos.length).length ?? 0;

  return (
    <section className="pic">
      <div className="card pic-envio">
        <div>
          <h2>{carteira ? arquivo?.name : 'Envie o PDF dos pedidos'}</h2>
          <p className="hint">É o arquivo “PEDIDOS HAJAN” que a JBS manda. Ele não fica salvo no sistema.</p>
        </div>
        <label className={carteira ? 'btn ghost' : 'btn'}>
          <FileUp size={15} aria-hidden /> {carteira ? 'Trocar o PDF' : 'Escolher o PDF'}
          <input
            className="pic-arquivo"
            type="file"
            accept="application/pdf,.pdf"
            disabled={!!ocupado}
            onChange={(e) => {
              const novo = e.target.files?.[0];
              e.target.value = '';
              if (novo) void enviar(novo);
            }}
          />
        </label>
      </div>

      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      <p className="hint" role="status">
        {ocupado}
      </p>

      {carteira && (
        <>
          <div className="card pic-resumo">
            <p>
              <b>{carteira.pis} PIs prontas</b>
              <span>
                {carteira.total} pedidos no PDF
                {repetidos > 0 && `, ${repetidos} repetido(s) deixado(s) de fora`}
                {comAviso > 0 && `, ${comAviso} com aviso para conferir`}
              </span>
            </p>
            <button type="button" className="btn" disabled={!!ocupado} onClick={() => void baixar()}>
              <Download size={15} aria-hidden /> Baixar as {carteira.pis} PIs
            </button>
          </div>
          {porCliente(carteira.pedidos).map(([cliente, pedidos]) => (
            <div key={cliente} className="card pic-cliente">
              <h3>
                {cliente} <small>{pedidos.length} pedido(s)</small>
              </h3>
              <ul>
                {pedidos.map((p) => (
                  <LinhaDoPedido key={p.numero} pedido={p} ocupado={!!ocupado} baixar={() => void baixar(p.numero)} />
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
