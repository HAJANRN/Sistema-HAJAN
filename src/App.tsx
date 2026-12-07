import {
  ChartColumn,
  CircleArrowDown,
  CircleArrowUp,
  Database,
  Container,
  FilePlus2,
  FileText,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShoppingCart,
  TriangleAlert,
  Truck,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Dashboard } from './screens/Dashboard';
import { OrderDetail } from './screens/OrderDetail';
import { ImportPanel } from './screens/ImportPanel';
import { LoginScreen } from './screens/LoginScreen';
import { PedidosScreen } from './screens/PedidosScreen';
import { AnomaliasScreen } from './screens/AnomaliasScreen';
import { LogisticaDashboardScreen } from './screens/LogisticaDashboardScreen';
import { FinanceiroPagarScreen } from './screens/FinanceiroPagarScreen';
import { FinanceiroReceberScreen } from './screens/FinanceiroReceberScreen';
import { FinanceiroDashboardScreen } from './screens/FinanceiroDashboardScreen';
import { EmissorPedidoScreen } from './screens/EmissorPedidoScreen';
import type { PedidoDaMontagem } from './emissor/tipos';
import { CadastrosScreen } from './screens/CadastrosScreen';
import { MontagemPcsScreen } from './screens/MontagemPcsScreen';
import { VendasJbsScreen } from './screens/VendasJbsScreen';
import { AnomaliasNfScreen } from './screens/AnomaliasNfScreen';
import { CargasHistoricoScreen } from './screens/CargasHistoricoScreen';
import { api } from './api';
import { initSync, sair, subscribeSync, syncNow, syncSnapshot } from './sync';
import { relativeTime, todayISO } from './utils';

type Rota =
  | 'novo-pedido'
  | 'pedidos-emitidos'
  | 'cargas'
  | 'montagem-pcs'
  | 'vendas-jbs'
  | 'anomalias'
  | 'logistica-dashboard'
  | 'contas-pagar'
  | 'contas-receber'
  | 'financeiro-dashboard'
  | 'cadastros';

const ROTA_KEY = 'hajan-rota';
const MENU_RECOLHIDO_KEY = 'hajan-menu-recolhido';

const MENU: { grupo: string; itens: { rota: Rota; label: string; icone: LucideIcon }[] }[] = [
  {
    grupo: 'Digitação de pedidos',
    itens: [
      { rota: 'novo-pedido', label: 'Novo pedido', icone: FilePlus2 },
      { rota: 'montagem-pcs', label: 'Montagem do carro de peças', icone: Container },
      { rota: 'vendas-jbs', label: 'Vendas para a JBS', icone: ShoppingCart },
      { rota: 'pedidos-emitidos', label: 'Histórico de pedidos', icone: FileText },
    ],
  },
  {
    grupo: 'Logística',
    itens: [
      { rota: 'cargas', label: 'Cargas', icone: Truck },
      { rota: 'anomalias', label: 'Anomalias', icone: TriangleAlert },
      { rota: 'logistica-dashboard', label: 'Dashboard', icone: LayoutDashboard },
    ],
  },
  {
    grupo: 'Financeiro',
    itens: [
      { rota: 'contas-pagar', label: 'Contas a pagar', icone: CircleArrowUp },
      { rota: 'contas-receber', label: 'Contas a receber', icone: CircleArrowDown },
      { rota: 'financeiro-dashboard', label: 'Dashboard', icone: ChartColumn },
    ],
  },
  {
    grupo: 'Cadastros',
    itens: [{ rota: 'cadastros', label: 'Cadastros base', icone: Database }],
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

export default function App() {
  const [date, setDate] = useState(todayISO());
  const [rota, setRota] = useState<Rota>(lerRota);
  const [menuRecolhido, setMenuRecolhido] = useState(
    () => localStorage.getItem(MENU_RECOLHIDO_KEY) === '1',
  );
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const [visaoAnomalia, setVisaoAnomalia] = useState<'nf' | 'entregas'>('nf');
  const [visaoCargas, setVisaoCargas] = useState<'dia' | 'historico'>('dia');
  const [showImport, setShowImport] = useState(false);
  const [sessao, setSessao] = useState<{
    carregada: boolean;
    autenticada: boolean;
    senhaDefinida: boolean;
    acesso: 'senha' | 'firebase';
    erro: string | null;
  }>({ carregada: false, autenticada: false, senhaDefinida: false, acesso: 'senha', erro: null });
  const [erroSaida, setErroSaida] = useState<string | null>(null);
  const sync = useSyncExternalStore(subscribeSync, syncSnapshot);

  const verificarSessao = useCallback(async () => {
    setSessao((atual) => ({ ...atual, carregada: false, erro: null }));
    try {
      const resultado = await api.session();
      setSessao({
        carregada: true,
        autenticada: resultado.senhaDefinida && resultado.role === 'administracao',
        senhaDefinida: resultado.senhaDefinida,
        acesso: resultado.acesso === 'firebase' ? 'firebase' : 'senha',
        erro: null,
      });
    } catch (cause) {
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

  useEffect(() => {
    if (sessao.autenticada) initSync();
  }, [sessao.autenticada]);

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

  const navegar = (nova: Rota) => {
    if (rota === 'cargas' && openOrderId === null) painelRolado.current = window.scrollY;
    setOpenOrderId(null);
    setRota(nova);
  };

  const sairDoSistema = async () => {
    setErroSaida(null);
    try {
      await sair();
      setSessao((atual) => ({ ...atual, autenticada: false }));
    } catch (cause) {
      setErroSaida(cause instanceof Error ? cause.message : 'Não foi possível encerrar a sessão.');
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
          setSessao((atual) => ({ ...atual, autenticada: true, senhaDefinida: true }));
          setErroSaida(null);
        }}
        onRetry={() => void verificarSessao()}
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
            <small>Entregas · Pedidos · Financeiro</small>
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
          {MENU.map((grupo) => (
            <div className="side-group" key={grupo.grupo}>
              <span className="side-group-title">{grupo.grupo}</span>
              {grupo.itens.map((item) => (
                <button
                  key={item.rota}
                  type="button"
                  className={`side-item ${rota === item.rota ? 'active' : ''}`}
                  aria-current={rota === item.rota ? 'page' : undefined}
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
          <div className="topbar-actions">
            {logistica && (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void syncNow()}
                  disabled={sync.syncing}
                >
                  <RefreshCw size={15} className={sync.syncing ? 'girando' : undefined} aria-hidden="true" />
                  Atualizar
                </button>
                <button type="button" className="btn" onClick={() => setShowImport(true)}>
                  <Upload size={15} aria-hidden="true" />
                  Importação
                </button>
              </>
            )}
          </div>
        </header>

        {erroSaida && (
          <p className="session-error" role="alert">
            {erroSaida}
          </p>
        )}

        <main className="content">
          {rota === 'cargas' && openOrderId === null && (
            <div className="anomalia-abas anomalia-visoes" role="group" aria-label="Visão das cargas">
              <button type="button" className={`btn small${visaoCargas === 'dia' ? '' : ' ghost'}`} aria-pressed={visaoCargas === 'dia'} onClick={() => setVisaoCargas('dia')}>
                Do dia
              </button>
              <button type="button" className={`btn small${visaoCargas === 'historico' ? '' : ' ghost'}`} aria-pressed={visaoCargas === 'historico'} onClick={() => setVisaoCargas('historico')}>
                Histórico
              </button>
            </div>
          )}
          {rota === 'cargas' && openOrderId === null && visaoCargas === 'historico' && <CargasHistoricoScreen />}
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
              <div className="anomalia-abas anomalia-visoes" role="group" aria-label="Tipo de anomalia">
                <button type="button" className={`btn small${visaoAnomalia === 'nf' ? '' : ' ghost'}`} aria-pressed={visaoAnomalia === 'nf'} onClick={() => setVisaoAnomalia('nf')}>
                  Notas fiscais
                </button>
                <button type="button" className={`btn small${visaoAnomalia === 'entregas' ? '' : ' ghost'}`} aria-pressed={visaoAnomalia === 'entregas'} onClick={() => setVisaoAnomalia('entregas')}>
                  Entregas
                </button>
              </div>
              {visaoAnomalia === 'nf' ? <AnomaliasNfScreen /> : <AnomaliasScreen onOpenOrder={abrirPedido} />}
            </>
          )}
          {rota === 'logistica-dashboard' && <LogisticaDashboardScreen />}
          {rota === 'pedidos-emitidos' && <PedidosScreen />}
          {rota === 'contas-pagar' && <FinanceiroPagarScreen />}
          {rota === 'contas-receber' && <FinanceiroReceberScreen />}
          {rota === 'financeiro-dashboard' && <FinanceiroDashboardScreen />}
          {openOrderId !== null && (
            <OrderDetail
              orderId={openOrderId}
              onBack={() => setOpenOrderId(null)}
              onVerCarreta={(id) => {
                setPedidoMontagem(id);
                navegar('montagem-pcs');
              }}
            />
          )}
          {rota === 'novo-pedido' && (
            <EmissorPedidoScreen montagem={montagemParaPedido} onMontagemAplicada={limparMontagemParaPedido} />
          )}
          {rota === 'cadastros' && <CadastrosScreen />}
          {rota === 'vendas-jbs' && <VendasJbsScreen />}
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

      {showImport && <ImportPanel onClose={() => setShowImport(false)} />}
    </div>
  );
}
