import { createContext, useContext, useState, type ReactNode } from 'react';
import { useRealtimeCluster, type BeamPacket } from '../hooks/useRealtimeCluster';
import type { ClusterEvent } from '../lib/format';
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
}

interface ClusterContextValue {
  snapshot: Snapshot | null;
  wsConnected: boolean;
  beams: BeamPacket[];
  callApi: (path: string, body?: unknown) => Promise<any>;
  refresh: () => Promise<void>;
  pollMs: number;
  setPollMs: (ms: number) => void;
  wallet: string | null;
  setWallet: (pubkey: string | null) => void;
}

const ClusterContext = createContext<ClusterContextValue | null>(null);

export function ClusterProvider({ children }: { children: ReactNode }) {
  const [pollMs, setPollMs] = useState(2500);
  const [wallet, setWallet] = useState<string | null>(null);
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
