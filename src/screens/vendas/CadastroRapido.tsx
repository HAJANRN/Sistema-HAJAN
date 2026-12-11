import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { usePodeGerir } from '../EditarCadastro';

export type TipoCadastro = 'cliente' | 'produto';

export interface Cadastrado {
  codigo: string;
  nome: string;
  unidade: string;
}

interface Props {
  tipo: TipoCadastro;
  codigo: string;
  onCadastrado: (item: Cadastrado) => void;
  onFechar: () => void;
}

/**
 * Pop-up que aparece quando o código digitado na venda não está no banco: grava o cliente ou o
 * produto no Cadastros base (que a importação de planilhas não apaga) e devolve para a venda.
 */
export function CadastroRapido({ tipo, codigo: codigoInicial, onCadastrado, onFechar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const campoNome = useRef<HTMLInputElement>(null);
  const [codigo, setCodigo] = useState(codigoInicial);
  const [nome, setNome] = useState('');
  const [unidade, setUnidade] = useState('kg');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const ehProduto = tipo === 'produto';
  const podeCadastrar = usePodeGerir();

  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    campoNome.current?.focus();
    return () => el?.close();
  }, []);

  const salvar = async () => {
    if (salvando) return;
    if (!codigo.trim() || !nome.trim()) {
      setErro(ehProduto ? 'Informe o código e a descrição.' : 'Informe o código e o nome.');
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      const dados = ehProduto
        ? { codigo: codigo.trim(), descricao: nome.trim(), unidade: unidade.trim() }
        : { codigo: codigo.trim(), nome: nome.trim() };
      await api.cadastroCriar(ehProduto ? 'produtos' : 'clientes', dados);
      onCadastrado({ codigo: codigo.trim(), nome: nome.trim(), unidade: unidade.trim() });
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui cadastrar');
      setSalvando(false);
    }
  };

  return (
    <dialog
      ref={dialogo}
      className="vendas-dialogo"
      aria-labelledby="vendas-dialogo-titulo"
      onCancel={(event) => {
        event.preventDefault();
        onFechar();
      }}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void salvar();
        }}
      >
        <h2 id="vendas-dialogo-titulo">
          {ehProduto ? 'Produto não cadastrado' : 'Cliente não cadastrado'}
        </h2>
        <p className="hint">
          {podeCadastrar ? (
            <>
              O código <strong>{codigoInicial}</strong> não está no banco. Cadastre agora para usar
              nesta e nas próximas vendas.
            </>
          ) : (
            <>
              O código <strong>{codigoInicial}</strong> não está no banco. Só Administração e TI
              cadastram: peça o cadastro e digite o código de novo.
            </>
          )}
        </p>
        {podeCadastrar && (
          <>
            <label>
              <span>{ehProduto ? 'Cód JBS' : 'Terceiro cód'}</span>
              <input value={codigo} onChange={(event) => setCodigo(event.target.value)} required />
            </label>
            <label>
              <span>{ehProduto ? 'Descrição' : 'Nome do cliente'}</span>
              <input
                ref={campoNome}
                value={nome}
                onChange={(event) => setNome(event.target.value)}
                required
              />
            </label>
            {ehProduto && (
              <label>
                <span>Unidade</span>
                <input value={unidade} onChange={(event) => setUnidade(event.target.value)} />
              </label>
            )}
          </>
        )}
        {erro && (
          <p className="alert" role="alert">
            {erro}
          </p>
        )}
        <div className="emissor-acoes">
          {podeCadastrar && (
            <button type="submit" className="btn" disabled={salvando}>
              {salvando ? 'Cadastrando…' : 'Cadastrar'}
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onFechar} disabled={salvando}>
            {podeCadastrar ? 'Agora não' : 'Entendi'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
