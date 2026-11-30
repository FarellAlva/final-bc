import { useEffect, useState, type ComponentType } from 'react';
import { ClusterProvider } from './components/ClusterProvider';
import { Sidebar } from './components/Sidebar';
import { ToastProvider } from './components/Toasts';
import { TopBar } from './components/TopBar';
import { useRoute, type Route } from './lib/router';
import { applyTheme, readTheme, saveTheme, type ThemeMode } from './lib/theme';
import { CampaignsPage } from './pages/Campaigns';
import { DonationsPage } from './pages/Donations';
import { LedgerPage } from './pages/Ledger';
import { OverviewPage } from './pages/Overview';
import { ProposalsPage } from './pages/Proposals';
import { SecurityTestsPage } from './pages/SecurityTests';
import { TxCostsPage } from './pages/TxCosts';
import { ValidatorsPage } from './pages/Validators';

const PAGES: Record<Route, { title: string; component: ComponentType }> = {
  overview: { title: 'Overview', component: OverviewPage },
  validators: { title: 'Validators', component: ValidatorsPage },
  ledger: { title: 'Ledger', component: LedgerPage },
  campaigns: { title: 'Campaigns', component: CampaignsPage },
  donations: { title: 'Donations', component: DonationsPage },
  proposals: { title: 'Proposals', component: ProposalsPage },
  security: { title: 'Security tests', component: SecurityTestsPage },
  costs: { title: 'Transaction costs', component: TxCostsPage }
};

function Shell() {
  const { route } = useRoute();
  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  const [navOpen, setNavOpen] = useState(false);
  const page = PAGES[route];
  const Page = page.component;

  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    document.title = `${page.title} – ChainRelief`;
    window.scrollTo(0, 0);
  }, [page.title]);

  const changeTheme = (mode: ThemeMode) => {
    setTheme(mode);
    saveTheme(mode);
  };

  return (
    <div className={`shell ${navOpen ? 'nav-open' : ''}`}>
      <Sidebar route={route} onNavigate={() => setNavOpen(false)} />
      <div className="main">
        <TopBar title={page.title} theme={theme} onTheme={changeTheme} onToggleNav={() => setNavOpen((o) => !o)} />
        <main className="content">
          <Page />
        </main>
      </div>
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
