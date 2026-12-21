import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, LogOut, Plus, X } from 'lucide-react';
import { api, type Equipe, type UsuarioEquipe } from '../api';
import { NOME_EQUIPE } from '../acessos';
import { DICA_SENHA, SENHA_MIN } from '../senha';
import { UsoDoDisco } from './UsoDoDisco';
import { EntradasEmail } from './EntradasEmail';

const EQUIPES = Object.entries(NOME_EQUIPE) as [Equipe, string][];
const VAZIO = { usuario: '', nome: '', senha: '', papel: 'vendas' as Equipe };

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

/** Contas das equipes: criar, trocar equipe, redefinir senha e desativar. */
export function UsuariosScreen() {
  const [lista, setLista] = useState<UsuarioEquipe[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [novo, setNovo] = useState(VAZIO);
  const [criando, setCriando] = useState(false);
  const [abrirNovo, setAbrirNovo] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setLista(await api.usuarios());
      setErro(null);
    } catch (cause) {
      setErro(mensagem(cause, 'Não consegui carregar os usuários.'));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const trocar = (salvo: UsuarioEquipe) =>
    setLista((atual) => atual.map((item) => (item.id === salvo.id ? salvo : item)));

  const criar = async (event: FormEvent) => {
    event.preventDefault();
    setCriando(true);
    setErro(null);
    try {
      const salvo = await api.usuarioCriar(novo);
      setLista((atual) => [...atual, salvo]);
      setNovo(VAZIO);
      setAbrirNovo(false);
      setAviso(`Conta ${salvo.usuario} criada.`);
    } catch (cause) {
      setErro(mensagem(cause, 'Não consegui criar o usuário.'));
    } finally {
      setCriando(false);
    }
  };

  const atualizar = async (item: UsuarioEquipe, dados: Parameters<typeof api.usuarioAtualizar>[1], texto: string) => {
    setErro(null);
    try {
      trocar(await api.usuarioAtualizar(item.id, dados));
      setAviso(texto);
    } catch (cause) {
      setErro(mensagem(cause, 'Não consegui salvar.'));
    }
  };

  const redefinirSenha = (item: UsuarioEquipe) => {
    const senha = window.prompt(`Nova senha para ${item.usuario} (${DICA_SENHA})`);
    if (senha) void atualizar(item, { senha }, `Senha de ${item.usuario} redefinida.`);
  };

  const encerrarSessoes = async (item: UsuarioEquipe) => {
    if (!window.confirm(`Encerrar todas as sessões abertas de ${item.usuario}? A pessoa precisará entrar de novo.`)) return;
    setErro(null);
    try {
      const { encerradas } = await api.encerrarSessoesDe(item.id);
      setAviso(`${item.usuario}: ${encerradas} sessão(ões) encerrada(s).`);
    } catch (cause) {
      setErro(mensagem(cause, 'Não consegui encerrar as sessões.'));
    }
  };

  return (
    <section className="usuarios">
      <div className="usuarios-topo">
        <button type="button" className="btn" onClick={() => setAbrirNovo((atual) => !atual)}>
          {abrirNovo ? <X size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
          {abrirNovo ? 'Fechar' : 'Novo usuário'}
        </button>
      </div>

      {abrirNovo && (
        <form className="card usuarios-novo" onSubmit={(event) => void criar(event)}>
          <label>
            <span>Nome</span>
            <input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} required maxLength={80} />
          </label>
          <label>
            <span>Usuário</span>
            <input
              value={novo.usuario}
              onChange={(e) => setNovo({ ...novo, usuario: e.target.value.toLowerCase() })}
              required
              autoComplete="off"
              pattern="[a-z0-9._\-]{3,40}"
            />
          </label>
          <label>
            <span>Senha</span>
            <input
              type="password"
              value={novo.senha}
              onChange={(e) => setNovo({ ...novo, senha: e.target.value })}
              required
              minLength={SENHA_MIN}
              autoComplete="new-password"
              aria-describedby="usuario-senha-dica"
            />
            <small id="usuario-senha-dica" className="hint">{DICA_SENHA}</small>
          </label>
          <label>
            <span>Equipe</span>
            <select value={novo.papel} onChange={(e) => setNovo({ ...novo, papel: e.target.value as Equipe })}>
              {EQUIPES.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn" disabled={criando}>
            {criando ? 'Criando…' : 'Criar conta'}
          </button>
        </form>
      )}

      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {aviso && !erro && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}

      <div className="card usuarios-lista">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Usuário</th>
              <th>Equipe</th>
              <th>Situação</th>
              <th aria-label="Ações" />
            </tr>
          </thead>
          <tbody>
            {lista.map((item) => (
              <tr key={item.id} className={item.ativo ? '' : 'inativo'}>
                <td>{item.nome}</td>
                <td className="mono">{item.usuario}</td>
                <td>
                  <select
                    aria-label={`Equipe de ${item.usuario}`}
                    value={item.papel}
                    onChange={(e) =>
                      void atualizar(item, { papel: e.target.value as Equipe }, `Equipe de ${item.usuario} alterada.`)
                    }
                  >
                    {EQUIPES.map(([valor, nome]) => (
                      <option key={valor} value={valor}>
                        {nome}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <span className={`usuarios-situacao ${item.ativo ? 'ativo' : ''}`}>{item.ativo ? 'Ativo' : 'Desativado'}</span>
                </td>
                <td className="usuarios-acoes">
                  <button
                    type="button"
                    className="btn ghost small"
                    aria-label={`Redefinir a senha de ${item.usuario}`}
                    onClick={() => redefinirSenha(item)}
                  >
                    <KeyRound size={13} aria-hidden="true" />
                    Senha
                  </button>
                  <button
                    type="button"
                    className="btn ghost small"
                    aria-label={`Encerrar sessões de ${item.usuario}`}
                    onClick={() => void encerrarSessoes(item)}
                  >
                    <LogOut size={13} aria-hidden="true" />
                    Encerrar sessões
                  </button>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() =>
                      void atualizar(
                        item,
                        { ativo: !item.ativo },
                        `${item.usuario} ${item.ativo ? 'desativado' : 'reativado'}.`,
                      )
                    }
                  >
                    {item.ativo ? 'Desativar' : 'Reativar'}
                  </button>
                </td>
              </tr>
            ))}
            {!carregando && lista.length === 0 && (
              <tr>
                <td colSpan={5} className="usuarios-vazio">
                  Nenhuma conta criada.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <EntradasEmail />
      <UsoDoDisco />
    </section>
  );
}
