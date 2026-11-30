import { useEffect, useState, type ComponentType } from 'react';
import { ClusterProvider, useCluster } from './components/ClusterProvider';
import { RoleBar } from './components/RoleBar';
import { SepoliaConfigDialog } from './components/SepoliaConfigDialog';
import { Sidebar } from './components/Sidebar';
import { ToastProvider } from './components/Toasts';
import { TopBar } from './components/TopBar';
import { navigate, routeForNetwork, useRoute, type Route } from './lib/router';
import { applyTheme, readTheme, saveTheme, type ThemeMode } from './lib/theme';
import { CampaignsPage } from './pages/Campaigns';
import { DonationsPage } from './pages/Donations';
import { LedgerPage } from './pages/Ledger';
import { OverviewPage } from './pages/Overview';
import { ProposalsPage } from './pages/Proposals';
import { SecurityTestsPage } from './pages/SecurityTests';
import { TxCostsPage } from './pages/TxCosts';
import { ValidatorsPage } from './pages/Validators';

const PAGES: Record<Route, { title: string; sepoliaTitle?: string; component: ComponentType }> = {
  overview: { title: 'Overview', sepoliaTitle: 'Ethereum Sepolia', component: OverviewPage },
  validators: { title: 'Validators', component: ValidatorsPage },
  ledger: { title: 'Ledger', sepoliaTitle: 'Sepolia ledger anchor', component: LedgerPage },
  campaigns: { title: 'Campaigns', component: CampaignsPage },
  donations: { title: 'Donations', sepoliaTitle: 'Sepolia donations', component: DonationsPage },
  proposals: { title: 'Proposals', component: ProposalsPage },
  security: { title: 'Security tests', component: SecurityTestsPage },
  costs: { title: 'Transaction costs', component: TxCostsPage }
};

function Shell() {
  const { activeNetwork } = useCluster();
  const { route } = useRoute();
  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  const [navOpen, setNavOpen] = useState(false);

  const effectiveRoute = routeForNetwork(route, activeNetwork);
  const page = PAGES[effectiveRoute];
  const Page = page.component;
  const title = activeNetwork === 'sepolia' ? (page.sepoliaTitle ?? page.title) : page.title;

  useEffect(() => {
    if (effectiveRoute !== route) navigate(effectiveRoute);
  }, [effectiveRoute, route]);

  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    document.title = `${title} – ChainRelief`;
    window.scrollTo(0, 0);
  }, [title]);

  const changeTheme = (mode: ThemeMode) => {
    setTheme(mode);
    saveTheme(mode);
  };

  return (
    <div className={`shell ${navOpen ? 'nav-open' : ''}`}>
      <Sidebar route={effectiveRoute} onNavigate={() => setNavOpen(false)} />
      <div className="main">
        <TopBar title={title} theme={theme} onTheme={changeTheme} onToggleNav={() => setNavOpen((o) => !o)} />
        {activeNetwork === 'local' && <RoleBar />}
        <main className="content">
          <Page />
        </main>
      </div>
      <SepoliaConfigDialog />
    </div>
  );
}

export default function App() {
  return (
    <ClusterProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </ClusterProvider>
  );
}
