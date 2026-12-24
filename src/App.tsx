import {
  ChartColumn,
  CircleArrowDown,
  CircleArrowUp,
  Database,
  Container,
  FilePlus2,
  FileText,
  Package,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MonitorX,
  PanelLeftClose,
  PanelLeftOpen,
  ShoppingCart,
  TriangleAlert,
  Truck,
  UsersRound,
  ScrollText,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Dashboard } from './screens/Dashboard';
import { OrderDetail } from './screens/OrderDetail';
import { ImportPanel } from './screens/ImportPanel';
import { LoginScreen } from './screens/LoginScreen';
import { PedidosScreen } from './screens/PedidosScreen';
import { AnomaliasScreen } from './screens/AnomaliasScreen';
import type { AnomaliaDoAviso } from './notificacoes/anomalia';
import { FichaAnomalia } from './screens/anomalias/FichaAnomalia';
import { avisarPendencias } from './screens/anomalias/pendencias';
import { AbasAnomalias, type VisaoAnomalia } from './screens/anomalias/AbasAnomalias';
import { LogisticaDashboardScreen } from './screens/LogisticaDashboardScreen';
import { FinanceiroPagarScreen } from './screens/FinanceiroPagarScreen';
import { FinanceiroReceberScreen } from './screens/FinanceiroReceberScreen';
import { FinanceiroDashboardScreen } from './screens/FinanceiroDashboardScreen';
import { EmissorPedidoScreen, type CorrecaoAlvo } from './screens/EmissorPedidoScreen';
import type { PedidoDaMontagem } from './emissor/tipos';
import { CadastrosScreen } from './screens/CadastrosScreen';
import { MontagemPcsScreen } from './screens/MontagemPcsScreen';
import { VendasJbsScreen } from './screens/VendasJbsScreen';
import { AnomaliasNfScreen } from './screens/AnomaliasNfScreen';
import { AbatimentosScreen } from './screens/abatimentos/AbatimentosScreen';
import { ConferenciaFaturamento } from './screens/conferencia/ConferenciaFaturamento';
import { CargasHistoricoScreen } from './screens/CargasHistoricoScreen';
import { NotasSemPedidoCards } from './cargas/NotasSemPedidoCards';
import { CargasVisoes, type VisaoCargas } from './screens/cargas/CargasVisoes';
import { UsuariosScreen } from './screens/UsuariosScreen';
import { TrocarSenha } from './screens/TrocarSenha';
import { deveAtualizarSessao, EVENTO_SESSAO } from './sessaoEvento';
import { Notificacoes } from './screens/Notificacoes';
import { RegistroScreen } from './screens/RegistroScreen';
import { ChatFlutuante } from './screens/ChatFlutuante';
import { NOME_EQUIPE, podeAbrir, podeCorrigirPedido, primeiraTela, type Rota, gereSistema } from './acessos';
import type { Papel } from './types';
import { api } from './api';
import { initSync, sair, subscribeSync, syncSnapshot } from './sync';
import { relativeTime, todayISO } from './utils';

const ROTA_KEY = 'hajan-rota';
const MENU_RECOLHIDO_KEY = 'hajan-menu-recolhido';
/** Quanto tempo o aviso de sessões encerradas fica na tela. */
const AVISO_SESSOES_MS = 8_000;

const MENU: { grupo: string; itens: { rota: Rota; label: string; icone: LucideIcon; ajuda: string }[] }[] = [
  {
    grupo: 'Digitação de pedidos',
    itens: [
      { rota: 'novo-pedido', label: 'Revisor de pedidos', icone: FilePlus2, ajuda: 'Confira e revise os pedidos que chegaram para liberar' },
      { rota: 'caixaria', label: 'Caixaria', icone: Package, ajuda: 'Importe os pedidos JBS de caixaria (PDF) e gere o pedido' },
      { rota: 'montagem-pcs', label: 'Carne com osso', icone: Container, ajuda: 'Monte o carro de carne com osso: organize as peças e cargas do dia' },
      { rota: 'vendas-jbs', label: 'Vendas', icone: ShoppingCart, ajuda: 'Registre uma venda para a JBS e baixe a planilha e o PI' },
      { rota: 'pedidos-emitidos', label: 'Histórico de pedidos', icone: FileText, ajuda: 'Veja os pedidos que já foram emitidos' },
    ],
  },
  {
    grupo: 'Logística',
    itens: [
      { rota: 'cargas', label: 'Cargas', icone: Truck, ajuda: 'Acompanhe as cargas e as notas de cada uma' },
      { rota: 'anomalias', label: 'Anomalias', icone: TriangleAlert, ajuda: 'Pedidos com problema que precisam de atenção' },
      { rota: 'logistica-dashboard', label: 'Dashboard', icone: LayoutDashboard, ajuda: 'Resumo da logística: entregas e andamento' },
    ],
  },
  {
    grupo: 'Financeiro',
    itens: [
      { rota: 'contas-pagar', label: 'Contas a pagar', icone: CircleArrowUp, ajuda: 'Contas que a empresa precisa pagar' },
      { rota: 'contas-receber', label: 'Contas a receber', icone: CircleArrowDown, ajuda: 'Valores que os clientes precisam pagar à empresa' },
      { rota: 'financeiro-dashboard', label: 'Dashboard', icone: ChartColumn, ajuda: 'Resumo financeiro: pagar, receber e saldo' },
    ],
  },
  {
    grupo: 'Cadastros',
    itens: [{ rota: 'cadastros', label: 'Cadastros base', icone: Database, ajuda: 'Clientes, produtos, transportadoras e motoristas' }],
  },
  {
    grupo: 'Sistema',
    itens: [
      { rota: 'usuarios', label: 'Usuários', icone: UsersRound, ajuda: 'Contas das equipes e o que cada uma acessa' },
      { rota: 'registro', label: 'Registro', icone: ScrollText, ajuda: 'Tudo o que é feito no sistema, em tempo real' },
    ],
  },
];

const ROTAS = MENU.flatMap((grupo) => grupo.itens.map((item) => item.rota));

const TITULOS: Record<Rota, { grupo: string; titulo: string }> = Object.fromEntries(
  MENU.flatMap((grupo) =>
    grupo.itens.map((item) => [item.rota, { grupo: grupo.grupo, titulo: item.label }]),
  ),
) as Record<Rota, { grupo: string; titulo: string }>;

const lerRota = (): Rota => {
  const salva = localStorage.getItem(ROTA_KEY) as Rota | null;
  return salva && ROTAS.includes(salva) ? salva : 'cargas';
};

const VISOES_CARGAS = [
  { id: 'dia', rotulo: 'Do dia' },
  { id: 'lista', rotulo: 'Lista' },
  { id: 'quadro', rotulo: 'Quadro' },
  { id: 'calendario', rotulo: 'Calendário' },
  { id: 'historico', rotulo: 'Histórico' },
] as const;

export default function App() {
  const [date, setDate] = useState(todayISO());
  const [rotaPedida, setRota] = useState<Rota>(lerRota);
  const [menuRecolhido, setMenuRecolhido] = useState(
    () => localStorage.getItem(MENU_RECOLHIDO_KEY) === '1',
  );
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  /** CE aberta por cima do pedido (botão da entrega); o pedido continua montado por baixo. */
  /** Anomalia que o clique num aviso pediu para abrir. */
  const [alvoAnomalia, setAlvoAnomalia] = useState<AnomaliaDoAviso | null>(null);
  const limparAlvoAnomalia = useCallback(() => setAlvoAnomalia(null), []);
  const [ceAberta, setCeAberta] = useState<{ id: number; rolagem: number } | null>(null);
  useEffect(() => setCeAberta(null), [openOrderId]);
  const [versaoCe, setVersaoCe] = useState(0);
  const [cargaSemPedido, setCargaSemPedido] = useState<string | null>(null);
  const [visaoAnomalia, setVisaoAnomalia] = useState<VisaoAnomalia>('nf');
  const [visaoCargas, setVisaoCargas] = useState<'dia' | VisaoCargas | 'historico'>('dia');
  const [showImport, setShowImport] = useState(false);
  const [trocandoSenha, setTrocandoSenha] = useState(false);
  const [sessao, setSessao] = useState<{
    carregada: boolean;
    autenticada: boolean;
    papel: Papel;
    senhaDefinida: boolean;
    acesso: 'senha' | 'firebase';
    trocarSenha: boolean;
    erro: string | null;
  }>({ carregada: false, autenticada: false, papel: 'operacao', senhaDefinida: false, acesso: 'senha', trocarSenha: false, erro: null });
  /** Tela guardada que a equipe não abre cai em Cargas. */
  const rota = primeiraTela(sessao.papel, rotaPedida);
  const menu = MENU.map((grupo) => ({ ...grupo, itens: grupo.itens.filter((item) => podeAbrir(sessao.papel, item.rota)) })).filter(
    (grupo) => grupo.itens.length > 0,
  );
  const [erroSaida, setErroSaida] = useState<string | null>(null);
  const [avisoSessoes, setAvisoSessoes] = useState<string | null>(null);
  const [encerrando, setEncerrando] = useState(false);
  const sync = useSyncExternalStore(subscribeSync, syncSnapshot);

  /** `silencioso` (vindo do aviso de sessão): sem a tela de carregamento e sem erro de rede na tela. */
  const verificarSessao = useCallback(async ({ silencioso = false } = {}) => {
    if (!silencioso) setSessao((atual) => ({ ...atual, carregada: false, erro: null }));
    try {
      const resultado = await api.session();
      const novo = {
        carregada: true,
        autenticada: resultado.senhaDefinida && resultado.role !== 'operacao',
        papel: resultado.role,
        senhaDefinida: resultado.senhaDefinida,
        acesso: resultado.acesso === 'firebase' ? ('firebase' as const) : ('senha' as const),
        trocarSenha: resultado.trocarSenha === true,
        erro: null,
      };
      setSessao((atual) => (JSON.stringify(atual) === JSON.stringify(novo) ? atual : novo));
    } catch (cause) {
      if (silencioso) return;
      setSessao((atual) => ({
        ...atual,
        carregada: true,
        erro: cause instanceof Error ? cause.message : 'Não foi possível conectar ao servidor.',
      }));
    }
  }, []);

  useEffect(() => {
    void verificarSessao();
  }, [verificarSessao]);

  // Sessão vencida, encerrada por outro aparelho ou marcada para trocar a senha: volta a perguntar ao
  // servidor. Uma rajada de requisições falhando dispara no máximo uma verificação por vez.
  const verificandoPorAviso = useRef(false);
  const estadoDaSessao = useRef({ autenticada: false, trocarSenha: false });
  estadoDaSessao.current = { autenticada: sessao.autenticada, trocarSenha: sessao.trocarSenha };
  useEffect(() => {
    const aoAvisar = () => {
      const { autenticada, trocarSenha } = estadoDaSessao.current;
      if (!deveAtualizarSessao(autenticada, trocarSenha) || verificandoPorAviso.current) return;
      verificandoPorAviso.current = true;
      void verificarSessao({ silencioso: true }).finally(() => {
        verificandoPorAviso.current = false;
      });
    };
    window.addEventListener(EVENTO_SESSAO, aoAvisar);
    return () => window.removeEventListener(EVENTO_SESSAO, aoAvisar);
  }, [verificarSessao]);

  // O aviso de "outras sessões encerradas" some sozinho e não passa para quem entrar depois.
  useEffect(() => {
    if (!avisoSessoes) return undefined;
    const espera = window.setTimeout(() => setAvisoSessoes(null), AVISO_SESSOES_MS);
    return () => window.clearTimeout(espera);
  }, [avisoSessoes]);
  useEffect(() => {
    if (!sessao.autenticada) setAvisoSessoes(null);
  }, [sessao.autenticada]);

  useEffect(() => {
    if (sessao.autenticada && !sessao.trocarSenha) initSync();
  }, [sessao.autenticada, sessao.trocarSenha]);

  useEffect(() => {
    localStorage.setItem(ROTA_KEY, rota);
  }, [rota]);

  useEffect(() => {
    localStorage.setItem(MENU_RECOLHIDO_KEY, menuRecolhido ? '1' : '0');
  }, [menuRecolhido]);

  /** Abrir um pedido ou trocar de tela deixa o painel guardado, com filtros e rolagem. */
  const painelRolado = useRef(0);
  const primeiraVez = useRef(true);

  const abrirPedido = (id: string) => {
    painelRolado.current = window.scrollY;
    setOpenOrderId(id);
  };

  const [pedidoMontagem, setPedidoMontagem] = useState<string | null>(null);
  const limparPedidoMontagem = useCallback(() => setPedidoMontagem(null), []);
  const [montagemParaPedido, setMontagemParaPedido] = useState<PedidoDaMontagem | null>(null);
  const limparMontagemParaPedido = useCallback(() => setMontagemParaPedido(null), []);
  // "Corrigir pedido" no Histórico: o formulário abre preenchido com este pedido
  const [correcao, setCorrecao] = useState<CorrecaoAlvo | null>(null);
  const limparCorrecao = useCallback(() => setCorrecao(null), []);
  // caixaria se corrige na aba Caixaria; carne com osso, no Revisor de pedidos
  const telaDaCorrecao = (tipo: string): Rota => (tipo === 'PÇS' ? 'novo-pedido' : 'caixaria');

  const navegar = (nova: Rota) => {
    if (rota === 'cargas' && openOrderId === null) painelRolado.current = window.scrollY;
    setOpenOrderId(null);
    setRota(nova);
  };

  const sairDoSistema = async () => {
    setErroSaida(null);
    setAvisoSessoes(null);
    try {
      await sair();
      setSessao((atual) => ({ ...atual, autenticada: false, papel: 'operacao', trocarSenha: false }));
    } catch (cause) {
      setErroSaida(cause instanceof Error ? cause.message : 'Não foi possível encerrar a sessão.');
    }
  };

  const encerrarOutros = async () => {
    if (encerrando) return;
    setEncerrando(true);
    setErroSaida(null);
    setAvisoSessoes(null);
    try {
      const { encerradas } = await api.encerrarOutrasSessoes();
      setAvisoSessoes(
        encerradas === 0 ? 'Nenhuma outra sessão estava aberta.' : `${encerradas} outra(s) sessão(ões) encerrada(s).`,
      );
    } catch (cause) {
      setErroSaida(cause instanceof Error ? cause.message : 'Não foi possível encerrar as outras sessões.');
    } finally {
      setEncerrando(false);
    }
  };

  // Depois de mostrar/esconder a tela, antes de pintar: é aí que a altura já é a nova.
  useLayoutEffect(() => {
    if (primeiraVez.current) {
      primeiraVez.current = false;
      return;
    }
    window.scrollTo(0, openOrderId === null && rota === 'cargas' ? painelRolado.current : 0);
  }, [openOrderId, rota]);

  const connectionLabel = sync.online
    ? sync.syncing
      ? 'Sincronizando…'
      : `Atualizado ${relativeTime(sync.lastSyncAt)}`
    : 'Sem servidor local';
  const logistica =
    rota === 'cargas' || rota === 'anomalias' || rota === 'logistica-dashboard';

  if (!sessao.carregada) {
    return (
      <main className="login-screen">
        <section className="login-card login-loading">
          <span className="eyebrow">Sistemas HAJAN</span>
          <p>Verificando acesso ao servidor…</p>
        </section>
      </main>
    );
  }

  if (!sessao.autenticada) {
    return (
      <LoginScreen
        senhaDefinida={sessao.senhaDefinida}
        acesso={sessao.acesso}
        erroSessao={sessao.erro}
        onAuthenticated={() => {
          setErroSaida(null);
          void verificarSessao();
        }}
        onRetry={() => void verificarSessao()}
      />
    );
  }

  if (sessao.trocarSenha) {
    return (
      <TrocarSenha
        obrigatoria
        onFechar={() => void verificarSessao()}
        onSair={() => void sairDoSistema()}
        erroExterno={erroSaida}
      />
    );
  }

  return (
    <div className="app app-shell">
      <aside className={`sidebar ${menuRecolhido ? 'recolhido' : ''}`} id="menu-lateral">
        <div className="side-brand">
          <span className="brand-tile">
            <img className="brand-mark" src="/images/hajan-mark.png" alt="HAJAN" />
          </span>
          <div className="side-brand-text">
            <strong>
              Sistemas HAJAN <span>FRIBOI</span>
            </strong>
          </div>
          <button
            type="button"
            className="side-toggle"
            aria-controls="menu-lateral"
            aria-expanded={!menuRecolhido}
            aria-label={menuRecolhido ? 'Expandir menu' : 'Recolher menu'}
            data-dica={menuRecolhido ? 'Expandir menu' : undefined}
            onClick={() => setMenuRecolhido((atual) => !atual)}
          >
            {menuRecolhido ? (
              <PanelLeftOpen size={17} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={17} aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="side-nav" aria-label="Menu do sistema">
          {menu.map((grupo) => (
            <div className="side-group" key={grupo.grupo}>
              <span className="side-group-title">{grupo.grupo}</span>
              {grupo.itens.map((item) => (
                <button
                  key={item.rota}
                  type="button"
                  className={`side-item ${rota === item.rota ? 'active' : ''}`}
                  aria-current={rota === item.rota ? 'page' : undefined}
                  title={item.ajuda}
                  data-dica={menuRecolhido ? `${grupo.grupo} · ${item.label}` : undefined}
                  onClick={() => navegar(item.rota)}
                >
                  <item.icone className="side-icon" size={17} strokeWidth={2} aria-hidden="true" />
                  <span className="side-label">{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          {sessao.papel !== 'operacao' && (
            <span className="equipe-badge" data-dica={menuRecolhido ? NOME_EQUIPE[sessao.papel] : undefined}>
              <span className="side-label">{NOME_EQUIPE[sessao.papel]}</span>
            </span>
          )}
          {logistica && (
            <span
              className={`conn-badge ${sync.online ? 'online' : 'offline'}`}
              data-dica={menuRecolhido ? connectionLabel : undefined}
            >
              <i aria-hidden="true" />
              <span className="side-label">{connectionLabel}</span>
            </span>
          )}
          {sync.pending > 0 && (
            <span
              className="pending-badge"
              data-dica={menuRecolhido ? `${sync.pending} a enviar` : undefined}
            >
              {sync.pending}
              <span className="side-label"> a enviar</span>
            </span>
          )}
          {sessao.acesso === 'senha' && (
            <button
              type="button"
              className="btn ghost"
              data-dica={menuRecolhido ? 'Trocar senha' : undefined}
              onClick={() => setTrocandoSenha(true)}
            >
              <KeyRound size={15} aria-hidden="true" />
              <span className="side-label">Trocar senha</span>
            </button>
          )}
          {sessao.acesso === 'senha' && (
            <button
              type="button"
              className="btn ghost"
              data-dica={menuRecolhido ? 'Sair dos outros aparelhos' : undefined}
              onClick={() => void encerrarOutros()}
              disabled={encerrando}
              aria-busy={encerrando}
            >
              <MonitorX size={15} aria-hidden="true" />
              <span className="side-label">Sair dos outros aparelhos</span>
            </button>
          )}
          <button
            type="button"
            className="btn ghost"
            data-dica={menuRecolhido ? 'Sair' : undefined}
            onClick={() => void sairDoSistema()}
          >
            <LogOut size={15} aria-hidden="true" />
            <span className="side-label">Sair</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-title">
            <span>{TITULOS[rota].grupo}</span>
            <h1>{TITULOS[rota].titulo}</h1>
          </div>
          <Notificacoes
            onAbrir={(nova, pedidoId, semPedido, anomalia) => {
              if (!podeAbrir(sessao.papel, nova)) return;
              navegar(nova);
              if (anomalia) {
                setVisaoAnomalia('nf');
                setAlvoAnomalia(anomalia);
              }
              if (semPedido) {
                setOpenOrderId(null);
                setVisaoCargas('lista');
                setCargaSemPedido(semPedido);
              }
              if (pedidoId) setOpenOrderId(pedidoId);
            }}
          />
        </header>

        {avisoSessoes && !erroSaida && (
          <p className="hint" role="status">
            {avisoSessoes}
          </p>
        )}
        {erroSaida && (
          <p className="session-error" role="alert">
            {erroSaida}
          </p>
        )}

        <main className="content">
          {rota === 'cargas' && openOrderId === null && (
            <div className="anomalia-abas anomalia-visoes" role="group" aria-label="Visão das cargas">
              {VISOES_CARGAS.map(({ id, rotulo }) => (
                <button key={id} type="button" className={`btn small${visaoCargas === id ? '' : ' ghost'}`} aria-pressed={visaoCargas === id} onClick={() => setVisaoCargas(id)}>
                  {rotulo}
                </button>
              ))}
            </div>
          )}
          {rota === 'cargas' && openOrderId === null && visaoCargas === 'historico' && <CargasHistoricoScreen />}
          {rota === 'cargas' && openOrderId === null && visaoCargas !== 'historico' && gereSistema(sessao.papel) && (
            <NotasSemPedidoCards abrirChave={cargaSemPedido} aoFechar={() => setCargaSemPedido(null)} />
          )}
          {(visaoCargas === 'lista' || visaoCargas === 'quadro' || visaoCargas === 'calendario') && (
            <div hidden={rota !== 'cargas' || openOrderId !== null}>
              <CargasVisoes visao={visaoCargas} date={date} onDateChange={setDate} onOpenOrder={abrirPedido} />
            </div>
          )}
          <div className="painel-shell" hidden={rota !== 'cargas' || openOrderId !== null || visaoCargas !== 'dia'}>
            <Dashboard
              date={date}
              onDateChange={setDate}
              onOpenOrder={abrirPedido}
              onShowImport={() => setShowImport(true)}
              offline={!sync.online}
            />
          </div>
          {rota === 'anomalias' && openOrderId === null && (
            <>
              <AbasAnomalias visao={visaoAnomalia} onMudar={setVisaoAnomalia} />
              {visaoAnomalia === 'nf' && <AnomaliasNfScreen abrirAlvo={alvoAnomalia} aoAbrirAlvo={limparAlvoAnomalia} />}
              {visaoAnomalia === 'entregas' && <AnomaliasScreen onOpenOrder={abrirPedido} />}
              {visaoAnomalia === 'abatimentos' && <AbatimentosScreen />}
              {visaoAnomalia === 'faturamento' && <ConferenciaFaturamento />}
            </>
          )}
          {rota === 'logistica-dashboard' && (
            <div hidden={openOrderId !== null}>
              <LogisticaDashboardScreen onOpenOrder={abrirPedido} />
            </div>
          )}
          {rota === 'pedidos-emitidos' && (
            <PedidosScreen
              verCorrecoes={sessao.papel === 'ti'}
              podeCorrigir={() => podeCorrigirPedido(sessao.papel)}
              onCorrigir={(alvo) => {
                setCorrecao(alvo);
                navegar(telaDaCorrecao(alvo.tipo));
              }}
            />
          )}
          {rota === 'contas-pagar' && <FinanceiroPagarScreen />}
          {rota === 'contas-receber' && <FinanceiroReceberScreen />}
          {rota === 'financeiro-dashboard' && <FinanceiroDashboardScreen />}
          {openOrderId !== null && ceAberta && (
            <section className="vendas-screen">
              <FichaAnomalia
                id={ceAberta.id}
                irParaCe
                rotuloVoltar="Voltar ao pedido"
                onMudou={avisarPendencias}
                onVoltar={() => {
                  setCeAberta(null);
                  setVersaoCe((v) => v + 1);
                  requestAnimationFrame(() => window.scrollTo(0, ceAberta.rolagem));
                }}
              />
            </section>
          )}
          {openOrderId !== null && (
            <div hidden={ceAberta !== null}>
            <OrderDetail
              key={openOrderId}
              orderId={openOrderId}
              onBack={() => setOpenOrderId(null)}
              onVerCarreta={(id) => {
                setPedidoMontagem(id);
                navegar('montagem-pcs');
              }}
              versaoCe={versaoCe}
              onAbrirCe={(id) => setCeAberta({ id, rolagem: window.scrollY })}
            />
            </div>
          )}
          {rota === 'novo-pedido' && (
            <EmissorPedidoScreen
              montagem={montagemParaPedido}
              onMontagemAplicada={limparMontagemParaPedido}
              correcao={correcao}
              onCorrecaoAplicada={limparCorrecao}
            />
          )}
          {rota === 'caixaria' && <EmissorPedidoScreen caixaria correcao={correcao} onCorrecaoAplicada={limparCorrecao} />}
          {rota === 'cadastros' && <CadastrosScreen />}
          {rota === 'vendas-jbs' && <VendasJbsScreen />}
          {rota === 'usuarios' && <UsuariosScreen />}
          {rota === 'registro' && <RegistroScreen />}
          {rota === 'montagem-pcs' && openOrderId === null && (
            <MontagemPcsScreen
              pedidoInicial={pedidoMontagem}
              onPedidoAberto={limparPedidoMontagem}
              onGerarPedido={(pedido) => {
                setMontagemParaPedido(pedido);
                navegar('novo-pedido');
              }}
            />
          )}
        </main>
      </div>

      {podeAbrir(sessao.papel, 'chat') && <ChatFlutuante />}
      {showImport && <ImportPanel onClose={() => setShowImport(false)} />}
      {trocandoSenha && <TrocarSenha onFechar={() => setTrocandoSenha(false)} />}
    </div>
  );
}
