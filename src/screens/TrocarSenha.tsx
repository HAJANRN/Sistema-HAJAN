import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { DICA_SENHA, SENHA_MIN } from '../senha';

interface Props {
  onFechar: () => void;
  /** Troca obrigatória: não dá para fechar, só trocar ou sair. */
  obrigatoria?: boolean;
  onSair?: () => void;
  /** Erro de fora (ex.: o Sair falhou) para mostrar dentro da tela obrigatória. */
  erroExterno?: string | null;
}

/** A pessoa logada troca a própria senha (confere a atual antes). */
export function TrocarSenha({ onFechar, obrigatoria = false, onSair, erroExterno = null }: Props) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [pronto, setPronto] = useState(false);

  const salvar = async (event: FormEvent) => {
    event.preventDefault();
    if (nova !== repetida) {
      setErro('As duas senhas novas não são iguais.');
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      await api.trocarMinhaSenha(atual, nova);
      if (obrigatoria) {
        onFechar();
        return;
      }
      setPronto(true);
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'Não consegui trocar a senha.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => !obrigatoria && e.target === e.currentTarget && onFechar()}>
      <form className="modal trocar-senha" role="dialog" aria-modal="true" aria-label="Trocar senha" onSubmit={(e) => void salvar(e)}>
        <div className="modal-head">
          <h2>Trocar senha</h2>
        </div>
        {obrigatoria && (
          <p className="hint" role="status">
            Troque sua senha para continuar. Essa alteração é obrigatória no primeiro acesso e a cada 90 dias.
          </p>
        )}
        {pronto ? (
          <p className="hint" role="status">
            Senha alterada.
          </p>
        ) : (
          <>
            <label>
              <span>Senha atual</span>
              <input type="password" value={atual} onChange={(e) => setAtual(e.target.value)} required autoComplete="current-password" autoFocus />
            </label>
            <label>
              <span>Nova senha</span>
              <input type="password" value={nova} onChange={(e) => setNova(e.target.value)} required minLength={SENHA_MIN} autoComplete="new-password" aria-describedby="trocar-senha-dica" />
              <small id="trocar-senha-dica" className="hint">{DICA_SENHA}</small>
            </label>
            <label>
              <span>Repita a nova senha</span>
              <input type="password" value={repetida} onChange={(e) => setRepetida(e.target.value)} required minLength={SENHA_MIN} autoComplete="new-password" />
            </label>
          </>
        )}
        {(erro ?? erroExterno) && (
          <p className="alert" role="alert">
            {erro ?? erroExterno}
          </p>
        )}
        <div className="modal-foot">
          <span />
          <div>
            {obrigatoria ? (
              <button type="button" className="btn ghost" onClick={onSair}>
                Sair
              </button>
            ) : (
              <button type="button" className="btn ghost" onClick={onFechar}>
                {pronto ? 'Fechar' : 'Cancelar'}
              </button>
            )}
            {!pronto && (
              <button type="submit" className="btn primary" disabled={salvando}>
                {salvando ? 'Salvando…' : 'Salvar'}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
