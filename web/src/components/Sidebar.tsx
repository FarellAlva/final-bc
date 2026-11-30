import { FileText, HandHeart, LayoutDashboard, Receipt, ScrollText, Server, ShieldCheck, Tent, type LucideIcon } from 'lucide-react';
import type { Route } from '../lib/router';
import { shortHash } from '../lib/format';
import { etherscanAddress } from '../lib/sepolia';
import { useCluster } from './ClusterProvider';
import { NetworkMenu } from './NetworkMenu';

interface NavEntry {
  route: Route;
  label: string;
  icon: LucideIcon;
  count?: number;
}

export function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 2 L17 6 V14 L10 18 L3 14 V6 Z" fill="none" stroke="var(--accent)" strokeWidth="1.8" />
      <path d="M10 6.5 V13.5 M6.5 10 H13.5" stroke="var(--accent)" strokeWidth="1.8" />
    </svg>
  );
}

export function Sidebar({ route, onNavigate }: { route: Route; onNavigate: () => void }) {
  const { snapshot, activeNetwork } = useCluster();
  const isSepolia = activeNetwork === 'sepolia';
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const proposals: any[] = snapshot?.onChain?.proposals ?? [];
  const sepolia = snapshot?.sepolia;
  const waiting = proposals.filter((p) => p.status === 0).length;

  const groups: { title?: string; items: NavEntry[] }[] = isSepolia
    ? [
        {
          title: 'Ethereum Sepolia',
          items: [
            { route: 'overview', label: 'Overview', icon: LayoutDashboard },
            { route: 'donations', label: 'Sepolia donations', icon: HandHeart, count: sepolia?.donations?.length || undefined },
            { route: 'ledger', label: 'Ledger anchor', icon: ScrollText }
          ]
        }
      ]
    : [
        {
          items: [
            { route: 'overview', label: 'Overview', icon: LayoutDashboard },
            { route: 'validators', label: 'Validators', icon: Server, count: snapshot ? snapshot.nodes.length : undefined },
            { route: 'ledger', label: 'Ledger', icon: ScrollText }
          ]
        },
        {
          title: 'Funds',
          items: [
            { route: 'campaigns', label: 'Campaigns', icon: Tent, count: campaigns.length || undefined },
            { route: 'donations', label: 'Donations', icon: HandHeart },
            { route: 'proposals', label: 'Proposals', icon: FileText, count: waiting || undefined }
          ]
        },
        {
          title: 'Audit',
          items: [
            { route: 'security', label: 'Security tests', icon: ShieldCheck },
            { route: 'costs', label: 'Transaction costs', icon: Receipt }
          ]
        }
      ];

  return (
    <nav className="sidebar" aria-label="Main">
      <a className="mark" href="#/overview" onClick={onNavigate}>
        <Mark />
        ChainRelief
      </a>
      <NetworkMenu />
      {groups.map((g, i) => (
        <div key={g.title ?? i}>
          {g.title && <div className="nav-group">{g.title}</div>}
          {g.items.map((item) => (
            <a
              key={item.route}
              className="nav-item"
              href={`#/${item.route}`}
              aria-current={route === item.route ? 'page' : undefined}
              onClick={onNavigate}
            >
              <item.icon size={16} strokeWidth={1.75} aria-hidden="true" />
              {item.label}
              {item.count !== undefined && <span className="count">{item.count}</span>}
            </a>
          ))}
        </div>
      ))}
      <div className="sidebar-foot">
        {isSepolia ? (
          sepolia?.address ? (
            <>
              Sepolia{' '}
              <a className="mono" href={etherscanAddress(sepolia.address)} target="_blank" rel="noreferrer">
                {shortHash(sepolia.address)}
              </a>
            </>
          ) : (
            'Sepolia not configured'
          )
        ) : (
          <>
            Solana <span className="mono">{shortHash(snapshot?.programId)}</span>
          </>
        )}
      </div>
    </nav>
  );
}
