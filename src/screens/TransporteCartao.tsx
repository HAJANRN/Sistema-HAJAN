type Props = {
  placas: string | null;
  instrucao: string | null;
  transportadoras: string[];
  motoristas: string[];
};

const PROVISORIO = /^Motorista CPF\s+/i;

/** Placa, instrução filial, transportadora e motorista do pedido numa ficha só. */
export function TransporteCartao({ placas, instrucao, transportadoras, motoristas }: Props) {
  const linhas: { rotulo: string; valor: React.ReactNode }[] = [];
  if (placas) linhas.push({ rotulo: 'Placa', valor: <span className="placa">{placas}</span> });
  if (instrucao) linhas.push({ rotulo: 'Inst. filial', valor: <span className="instrucao">{instrucao}</span> });
  if (transportadoras.length) linhas.push({ rotulo: 'Transp.', valor: transportadoras.join(', ') });
  if (motoristas.length) {
    linhas.push({
      rotulo: 'Motorista',
      valor: motoristas.map((nome, i) => (
        <span key={nome}>
          {i > 0 && ', '}
          {PROVISORIO.test(nome) ? (
            <span className="provisorio" title="Nome ainda não cadastrado">
              CPF {nome.replace(PROVISORIO, '')}
              <small>sem nome</small>
            </span>
          ) : (
            nome
          )}
        </span>
      )),
    });
  }
  if (!linhas.length) return null;
  return (
    <dl className="transporte">
      {linhas.map((l) => (
        <div key={l.rotulo}>
          <dt>{l.rotulo}</dt>
          <dd>{l.valor}</dd>
        </div>
      ))}
    </dl>
  );
}
