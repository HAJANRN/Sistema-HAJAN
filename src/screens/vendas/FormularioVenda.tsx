import { useState } from 'react';
import { api } from '../../api';
import type { BaseEmissor } from '../../emissor/tipos';
import { CadastroRapido, type Cadastrado, type TipoCadastro } from './CadastroRapido';
import {
  adicionarCliente,
  adicionarItem,
  clientePeloCodigo,
  codigoDigitado,
  CODIGOS_UNIDADE,
  MAX_CLIENTES,
  MAX_PRODUTOS,
  lerQuantidade,
  mostrarQuantidade,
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

/**
 * Campo de número: enquanto está em foco mostra o que foi digitado (senão a vírgula some e "12,5"
 * vira 125); fora dele mostra o valor da linha, mesmo depois de outra linha ser removida.
 */
function CampoNumero({ valor, onMudar, ...props }: { valor: number; onMudar: (n: number) => void } & React.InputHTMLAttributes<HTMLInputElement>) {
  const [texto, setTexto] = useState<string | null>(null);
  return (
    <input
      {...props}
      value={texto ?? mostrarQuantidade(valor)}
      onChange={(event) => {
        setTexto(event.target.value);
        onMudar(lerQuantidade(event.target.value));
      }}
      onBlur={() => setTexto(null)}
    />
  );
}

/** Procura o código exato no Cadastros base (clientes e produtos criados no sistema). */
async function buscarNoCadastro(tipo: TipoCadastro, codigo: string): Promise<Cadastrado | null> {
  try {
    const lista = await api.cadastrosListar(tipo === 'cliente' ? 'clientes' : 'produtos', { q: codigo, limite: 50 });
    const achado = lista.itens.find((r) => String(r.codigo ?? '').trim() === codigo);
    if (!achado) return null;
    return {
      codigo,
      nome: String((tipo === 'cliente' ? achado.nome : achado.descricao) ?? ''),
      unidade: String(achado.unidade ?? ''),
    };
  } catch {
    // Sem resposta do cadastro: deixa o operador cadastrar pelo pop-up (o servidor recusa duplicado).
    return null;
  }
}

export function FormularioVenda({ inicial, editando, base, onSalvar, onCancelar }: Props) {
  const [venda, setVenda] = useState<VendaForm>(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [pendente, setPendente] = useState<{ tipo: TipoCadastro; indice: number; codigo: string } | null>(null);

  const campo = (nome: 'embarque' | 'empresa' | 'pedido_mae' | 'vendedor') => ({
    value: venda[nome],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setVenda({ ...venda, [nome]: event.target.value }),
  });

  // Atualizações funcionais: a busca no Cadastros base termina depois do blur, com outro estado.
  const mudarCliente = (indice: number, mudanca: Partial<ClienteVenda>) =>
    setVenda((atual) => ({ ...atual, clientes: atual.clientes.map((c, i) => (i === indice ? { ...c, ...mudanca } : c)) }));

  const mudarItem = (indice: number, mudanca: Partial<ItemVenda>) =>
    setVenda((atual) => ({ ...atual, itens: atual.itens.map((item, i) => (i === indice ? { ...item, ...mudanca } : item)) }));

  const aplicarCliente = (indice: number, achado: Cadastrado) =>
    mudarCliente(indice, { terceiro: achado.codigo, nome: achado.nome });

  const aplicarProduto = (indice: number, achado: Cadastrado) =>
    setVenda((atual) => ({
      ...atual,
      itens: atual.itens.map((item, i) =>
        i === indice ? { ...item, codigo: achado.codigo, nome: achado.nome, unidade: item.unidade || achado.unidade } : item,
      ),
    }));

  /** Código fora da base do emissor: procura no Cadastros base e, se não achar, abre o pop-up. */
  const procurarOuCadastrar = async (tipo: TipoCadastro, indice: number, codigo: string) => {
    const achado = await buscarNoCadastro(tipo, codigo);
    if (achado) {
      if (tipo === 'cliente') aplicarCliente(indice, achado);
      else aplicarProduto(indice, achado);
      return;
    }
    setPendente({ tipo, indice, codigo });
  };

  const confirmarCliente = (indice: number, digitado: string) => {
    const codigo = codigoDigitado(digitado);
    if (!codigo || (codigo === venda.clientes[indice].terceiro && venda.clientes[indice].nome)) return;
    const achado = base ? clientePeloCodigo(base.clientes, digitado) : null;
    if (achado) return aplicarCliente(indice, { codigo: achado.codigo, nome: achado.nome, unidade: '' });
    mudarCliente(indice, { terceiro: codigo, nome: '' });
    void procurarOuCadastrar('cliente', indice, codigo);
  };

  const confirmarProduto = (indice: number, digitado: string) => {
    const codigo = codigoDigitado(digitado);
    const atual = venda.itens[indice];
    if (!codigo || (codigo === atual.codigo && atual.nome)) return;
    const achado = base ? produtoPeloCodigo(base.produtos, digitado) : null;
    if (achado) return aplicarProduto(indice, { codigo: achado.codigo, nome: achado.descricao, unidade: achado.unidade });
    mudarItem(indice, { codigo });
    void procurarOuCadastrar('produto', indice, codigo);
  };

  const salvar = async () => {
    if (salvando) return;
    setSalvando(true);
    setErro(null);
    const motivo = await onSalvar(venda);
    if (motivo) setErro(motivo);
    setSalvando(false);
  };

  const nomeCurto = (nome: string): string => nome.replace(/\s*\(\d+\)\s*$/, '');

  return (
    <>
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
            <span>Número do pedido mãe</span>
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
                <span>Código do cliente</span>
                <input
                  list="vendas-clientes"
                  required
                  value={cliente.terceiro}
                  onChange={(event) => mudarCliente(i, { terceiro: event.target.value, nome: '' })}
                  onBlur={(event) => confirmarCliente(i, event.target.value)}
                />
              </label>
              {cliente.nome && <small className="vendas-nome">{cliente.nome}</small>}
              <div className="vendas-cliente-linha">
              <label>
                <span>Loja</span>
                <input value={cliente.loja} onChange={(event) => mudarCliente(i, { loja: event.target.value })} />
              </label>
              <label>
                <span>Nº do pedido do cliente</span>
                <input
                  value={cliente.pedido_cliente}
                  onChange={(event) => mudarCliente(i, { pedido_cliente: event.target.value })}
                />
              </label>
              </div>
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
                <th>Código do produto</th>
                <th className="vendas-col-nome">Nome</th>
                <th>Preço (R$)</th>
                <th title="Define como o preço e o volume são calculados">Tipo</th>
                <th>Unidade</th>
                <th>Mínimo</th>
                <th>Máximo</th>
                {venda.clientes.map((c, i) => (
                  <th key={i} className="num vendas-th-cliente" title={c.nome || undefined}>
                    {c.nome && <span className="vendas-th-nome">{nomeCurto(c.nome)}</span>}
                    <span className="vendas-th-cod">{c.terceiro || `Cliente ${i + 1}`}</span>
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
                      aria-label={`Código do produto ${i + 1}`}
                      value={item.codigo}
                      onChange={(event) => mudarItem(i, { codigo: event.target.value, nome: '' })}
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
                    <CampoNumero
                      className="vendas-num"
                      inputMode="decimal"
                      aria-label={`Preço do produto ${i + 1}`}
                      valor={item.preco}
                      onMudar={(preco) => mudarItem(i, { preco })}
                    />
                  </td>
                  <td>
                    <select
                      className="vendas-tipo"
                      aria-label={`Código da unidade do produto ${i + 1}`}
                      value={item.unidade_cod}
                      onChange={(event) => mudarItem(i, { unidade_cod: event.target.value })}
                    >
                      <option value="">—</option>
                      {CODIGOS_UNIDADE.map((u) => (
                        <option key={u.valor} value={u.valor} title={u.rotulo}>
                          {u.rotulo}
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
                    <CampoNumero
                      className="vendas-curto"
                      inputMode="numeric"
                      aria-label={`Amarração mínima do produto ${i + 1}`}
                      valor={item.min}
                      onMudar={(min) => mudarItem(i, { min })}
                    />
                  </td>
                  <td>
                    <CampoNumero
                      className="vendas-curto"
                      inputMode="numeric"
                      aria-label={`Amarração máxima do produto ${i + 1}`}
                      valor={item.max}
                      onMudar={(max) => mudarItem(i, { max })}
                    />
                  </td>
                  {venda.clientes.map((c, ci) => (
                    <td key={ci}>
                      <CampoNumero
                        className="vendas-num"
                        inputMode="decimal"
                        aria-label={`Quantidade do produto ${i + 1} para ${c.terceiro || `cliente ${ci + 1}`}`}
                        valor={item.qtds[ci]}
                        onMudar={(qtd) => mudarItem(i, { qtds: item.qtds.map((q, k) => (k === ci ? qtd : q)) })}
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
                <th className="num vendas-total-geral">{totalVenda(venda).toLocaleString('pt-BR')}</th>
                <th />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      <div className="emissor-acoes">
        <button type="submit" className="btn" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar e baixar planilha e PI'}
        </button>
        <button type="button" className="btn ghost" onClick={onCancelar} disabled={salvando}>
          Cancelar
        </button>
      </div>
    </form>
    {pendente && (
      <CadastroRapido
        key={`${pendente.tipo}-${pendente.indice}-${pendente.codigo}`}
        tipo={pendente.tipo}
        codigo={pendente.codigo}
        onFechar={() => setPendente(null)}
        onCadastrado={(item) => {
          if (pendente.tipo === 'cliente') aplicarCliente(pendente.indice, item);
          else aplicarProduto(pendente.indice, item);
          setPendente(null);
        }}
      />
    )}
    </>
  );
}
