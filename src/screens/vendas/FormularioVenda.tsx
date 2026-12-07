import { useState } from 'react';
import type { BaseEmissor } from '../../emissor/tipos';
import {
  adicionarCliente,
  adicionarItem,
  clientePeloCodigo,
  CODIGOS_UNIDADE,
  MAX_CLIENTES,
  MAX_PRODUTOS,
  produtoPeloCodigo,
  removerCliente,
  removerItem,
  totalCliente,
  totalItem,
  totalVenda,
  type ClienteVenda,
  type ItemVenda,
  type VendaForm,
} from '../../vendas/venda';

interface Props {
  inicial: VendaForm;
  editando: boolean;
  /** Clientes e produtos do sistema; enquanto carrega, o formulário funciona sem sugestões. */
  base: BaseEmissor | null;
  /** Salva e baixa a planilha; devolve o motivo quando não conseguiu. */
  onSalvar: (venda: VendaForm) => Promise<string | null>;
  onCancelar: () => void;
}

const numero = (texto: string) => {
  const n = Number(texto.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const mostrar = (n: number) => (n ? String(n) : '');

export function FormularioVenda({ inicial, editando, base, onSalvar, onCancelar }: Props) {
  const [venda, setVenda] = useState<VendaForm>(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const campo = (nome: 'embarque' | 'empresa' | 'pedido_mae' | 'vendedor') => ({
    value: venda[nome],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setVenda({ ...venda, [nome]: event.target.value }),
  });

  const mudarCliente = (indice: number, mudanca: Partial<ClienteVenda>) =>
    setVenda({ ...venda, clientes: venda.clientes.map((c, i) => (i === indice ? { ...c, ...mudanca } : c)) });

  const mudarItem = (indice: number, mudanca: Partial<ItemVenda>) =>
    setVenda({ ...venda, itens: venda.itens.map((item, i) => (i === indice ? { ...item, ...mudanca } : item)) });

  const confirmarCliente = (indice: number, digitado: string) => {
    const achado = base ? clientePeloCodigo(base.clientes, digitado) : null;
    mudarCliente(indice, achado ? { terceiro: achado.codigo, nome: achado.nome } : { terceiro: digitado.trim() });
  };

  const confirmarProduto = (indice: number, digitado: string) => {
    const achado = base ? produtoPeloCodigo(base.produtos, digitado) : null;
    if (!achado) return mudarItem(indice, { codigo: digitado.trim() });
    const atual = venda.itens[indice];
    return mudarItem(indice, {
      codigo: achado.codigo,
      nome: achado.descricao,
      unidade: atual.unidade || achado.unidade,
    });
  };

  const salvar = async () => {
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    const motivo = await onSalvar(venda);
    if (motivo) setErro(motivo);
    setSalvando(false);
  };

  return (
    <form
      className="vendas-form"
      onSubmit={(event) => {
        event.preventDefault();
        void salvar();
      }}
    >
      <section className="card emissor-bloco">
        <h2>{editando ? 'Alterar venda' : 'Nova venda'}</h2>
        <div className="emissor-grade">
          <label>
            <span>Embarque</span>
            <input type="date" required {...campo('embarque')} />
          </label>
          <label>
            <span>Empresa</span>
            <input required placeholder="ITB" {...campo('empresa')} />
          </label>
          <label>
            <span>Pedido mãe</span>
            <input inputMode="numeric" {...campo('pedido_mae')} />
          </label>
          <label>
            <span>Vendedor</span>
            <input {...campo('vendedor')} />
          </label>
        </div>
      </section>

      <section className="card emissor-bloco">
        <div className="vendas-titulo">
          <h2>Clientes</h2>
          <button
            type="button"
            className="btn ghost small"
            disabled={venda.clientes.length >= MAX_CLIENTES}
            onClick={() => setVenda(adicionarCliente(venda))}
          >
            + Cliente
          </button>
        </div>
        <p className="hint">Até {MAX_CLIENTES} clientes por planilha. Digite o terceiro cód ou o nome e escolha na lista.</p>
        <datalist id="vendas-clientes">
          {base?.clientes.map((c) => <option key={c.codigo} value={`${c.codigo} - ${c.nome}`} />)}
        </datalist>
        <div className="vendas-clientes">
          {venda.clientes.map((cliente, i) => (
            <fieldset key={i} className="vendas-cliente">
              <legend>
                Cliente {i + 1}
                {venda.clientes.length > 1 && (
                  <button
                    type="button"
                    className="btn ghost small"
                    aria-label={`Remover cliente ${i + 1}`}
                    onClick={() => setVenda(removerCliente(venda, i))}
                  >
                    ×
                  </button>
                )}
              </legend>
              <label>
                <span>Terceiro cód</span>
                <input
                  list="vendas-clientes"
                  required
                  value={cliente.terceiro}
                  onChange={(event) => mudarCliente(i, { terceiro: event.target.value, nome: '' })}
                  onBlur={(event) => confirmarCliente(i, event.target.value)}
                />
              </label>
              {cliente.nome && <small className="vendas-nome">{cliente.nome}</small>}
              <label>
                <span>Loja</span>
                <input value={cliente.loja} onChange={(event) => mudarCliente(i, { loja: event.target.value })} />
              </label>
              <label>
                <span>Pedido cliente</span>
                <input
                  value={cliente.pedido_cliente}
                  onChange={(event) => mudarCliente(i, { pedido_cliente: event.target.value })}
                />
              </label>
            </fieldset>
          ))}
        </div>
      </section>

      <section className="card emissor-bloco">
        <div className="vendas-titulo">
          <h2>Produtos</h2>
          <button
            type="button"
            className="btn ghost small"
            disabled={venda.itens.length >= MAX_PRODUTOS}
            onClick={() => setVenda(adicionarItem(venda))}
          >
            + Produto
          </button>
        </div>
        <datalist id="vendas-produtos">
          {base?.produtos.map((p) => <option key={p.codigo} value={`${p.codigo} - ${p.descricao}`} />)}
        </datalist>
        <div className="vendas-tabela">
          <table>
            <thead>
              <tr>
                <th>Cód JBS</th>
                <th>Nome</th>
                <th>Preço (R$)</th>
                <th>Cód un.</th>
                <th>Unidade</th>
                <th>Mín</th>
                <th>Máx</th>
                {venda.clientes.map((c, i) => (
                  <th key={i} className="num" title={c.nome || undefined}>
                    {c.terceiro || `Cliente ${i + 1}`}
                  </th>
                ))}
                <th className="num">Total</th>
                <th aria-label="Remover" />
              </tr>
            </thead>
            <tbody>
              {venda.itens.map((item, i) => (
                <tr key={i}>
                  <td>
                    <input
                      className="vendas-codigo"
                      list="vendas-produtos"
                      aria-label={`Cód JBS do produto ${i + 1}`}
                      value={item.codigo}
                      onChange={(event) => mudarItem(i, { codigo: event.target.value })}
                      onBlur={(event) => confirmarProduto(i, event.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      className="vendas-nome-produto"
                      aria-label={`Nome do produto ${i + 1}`}
                      value={item.nome}
                      onChange={(event) => mudarItem(i, { nome: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="vendas-num"
                      inputMode="decimal"
                      aria-label={`Preço do produto ${i + 1}`}
                      defaultValue={mostrar(item.preco)}
                      onBlur={(event) => mudarItem(i, { preco: numero(event.target.value) })}
                    />
                  </td>
                  <td>
                    <select
                      aria-label={`Código da unidade do produto ${i + 1}`}
                      value={item.unidade_cod}
                      onChange={(event) => mudarItem(i, { unidade_cod: event.target.value })}
                    >
                      <option value="">—</option>
                      {CODIGOS_UNIDADE.map((u) => (
                        <option key={u.valor} value={u.valor} title={u.rotulo}>
                          {u.valor}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="vendas-curto"
                      aria-label={`Unidade do produto ${i + 1}`}
                      value={item.unidade}
                      onChange={(event) => mudarItem(i, { unidade: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="vendas-curto"
                      inputMode="numeric"
                      aria-label={`Amarração mínima do produto ${i + 1}`}
                      value={mostrar(item.min)}
                      onChange={(event) => mudarItem(i, { min: numero(event.target.value) })}
                    />
                  </td>
                  <td>
                    <input
                      className="vendas-curto"
                      inputMode="numeric"
                      aria-label={`Amarração máxima do produto ${i + 1}`}
                      value={mostrar(item.max)}
                      onChange={(event) => mudarItem(i, { max: numero(event.target.value) })}
                    />
                  </td>
                  {venda.clientes.map((c, ci) => (
                    <td key={ci}>
                      <input
                        className="vendas-num"
                        inputMode="decimal"
                        aria-label={`Quantidade do produto ${i + 1} para ${c.terceiro || `cliente ${ci + 1}`}`}
                        value={mostrar(item.qtds[ci])}
                        onChange={(event) =>
                          mudarItem(i, { qtds: item.qtds.map((q, k) => (k === ci ? numero(event.target.value) : q)) })
                        }
                      />
                    </td>
                  ))}
                  <td className="num">{totalItem(item).toLocaleString('pt-BR')}</td>
                  <td>
                    <button
                      type="button"
                      className="btn ghost small"
                      aria-label={`Remover produto ${i + 1}`}
                      onClick={() => setVenda(removerItem(venda, i))}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={7}>Total</th>
                {venda.clientes.map((_, ci) => (
                  <th key={ci} className="num">
                    {totalCliente(venda, ci).toLocaleString('pt-BR')}
                  </th>
                ))}
                <th className="num">{totalVenda(venda).toLocaleString('pt-BR')}</th>
                <th />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="hint">
          Cód un.: {CODIGOS_UNIDADE.map((u) => u.rotulo).join(' · ')}. Até {MAX_PRODUTOS} produtos por planilha.
        </p>
      </section>

      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      <div className="emissor-acoes">
        <button type="submit" className="btn" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar e baixar Excel'}
        </button>
        <button type="button" className="btn ghost" onClick={onCancelar} disabled={salvando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
