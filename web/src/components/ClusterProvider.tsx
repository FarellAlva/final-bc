import { createContext, useContext, useState, type ReactNode } from 'react';
import { useRealtimeCluster, type BeamPacket } from '../hooks/useRealtimeCluster';
import type { ClusterEvent } from '../lib/format';
import type { ConnectedWallet } from '../lib/wallets';
import type { NodeView } from '../lib/status';

export interface Snapshot {
  rpcUrl: string;
  publicRpcUrl?: string;
  programId: string;
  deployerPubkey: string;
  actors?: { ngoProposer?: string; bpbdPosko?: string; verifiedVendor?: string; bpkAuditor?: string };
  nodes: NodeView[];
  ledgers?: Record<string, any>;
  watchdog?: any;
  onChain?: any;
  metrics?: any[];
  events?: ClusterEvent[];
  securityReports?: any[];
  sepolia?: any;
}

interface ClusterContextValue {
  snapshot: Snapshot | null;
  wsConnected: boolean;
  beams: BeamPacket[];
  callApi: (path: string, body?: unknown) => Promise<any>;
  refresh: () => Promise<void>;
  pollMs: number;
  setPollMs: (ms: number) => void;
  wallet: ConnectedWallet | null;
  setWallet: (wallet: ConnectedWallet | null) => void;
}

const ClusterContext = createContext<ClusterContextValue | null>(null);

export function ClusterProvider({ children }: { children: ReactNode }) {
  const [pollMs, setPollMs] = useState(2500);
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const { snapshot, wsConnected, beams, callApi, refresh } = useRealtimeCluster(pollMs);

  return (
    <ClusterContext.Provider
      value={{ snapshot, wsConnected, beams, callApi, refresh, pollMs, setPollMs, wallet, setWallet }}
    >
      {children}
    </ClusterContext.Provider>
  );
}

export function useCluster(): ClusterContextValue {
  const ctx = useContext(ClusterContext);
  if (!ctx) throw new Error('useCluster must be used inside ClusterProvider');
  return ctx;
}

/** Validators currently flagged by the watchdog. */
export function useTamperedIds(): string[] {
  const { snapshot } = useCluster();
  return snapshot?.watchdog?.audit?.tamperedNodes ?? [];
}
