// Unified Container Entrypoint for `chainrelief-node:latest` Docker Image
// Supports single-container consolidated mode (`NODE_ROLE=all`) for ultra-low RAM,
// as well as isolated validator / watchdog / gateway container roles.

import fs from 'node:fs';
import path from 'node:path';
import { PeerConfig, startValidatorContainer, startWatchdogContainer } from './pbft.js';
import { startGatewayContainer } from './gateway.js';

const role = (process.env.NODE_ROLE || 'validator').toLowerCase();
const port = Number(process.env.PORT || 4000);
const keysDir = path.resolve(process.env.KEYS_DIR || '/keys');
const dataDir = path.resolve(process.env.DATA_DIR || '/data');
const solanaRpcUrl = process.env.SOLANA_RPC_URL || 'http://solana-svm:8899';
const gatewayEventUrl = process.env.GATEWAY_EVENT_URL || 'http://realtime-gateway:4000/internal/event';
const watchdogUrl = process.env.WATCHDOG_URL || 'http://watchdog-univ:4107';

const manifestPath = path.join(keysDir, 'public-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const VALIDATOR_SPECS: Array<{ index: number; id: string; orgName: string; sector: number; defaultHost: string; defaultPort: number }> = [
  { index: 0, id: 'val-0-bnpb', orgName: '1. BNPB', sector: 0, defaultHost: 'val-0-bnpb', defaultPort: 4100 },
  { index: 1, id: 'val-1-kemensos', orgName: '2. Kemensos (Auditor)', sector: 2, defaultHost: 'val-1-kemensos', defaultPort: 4101 },
  { index: 2, id: 'val-2-baznas', orgName: '3. BAZNAS', sector: 1, defaultHost: 'val-2-baznas', defaultPort: 4102 },
  { index: 3, id: 'val-3-bpk', orgName: '4. BPK (Auditor)', sector: 2, defaultHost: 'val-3-bpk', defaultPort: 4103 },
  { index: 4, id: 'val-4-ojk', orgName: '5. OJK', sector: 3, defaultHost: 'val-4-ojk', defaultPort: 4104 },
  { index: 5, id: 'val-5-bank', orgName: '6. Bank BUMN', sector: 3, defaultHost: 'val-5-bank', defaultPort: 4105 },
  { index: 6, id: 'val-6-ngo', orgName: '7. Konsorsium NGO/PMI', sector: 4, defaultHost: 'val-6-ngo', defaultPort: 4106 }
];

const useLocalhost = process.env.LOCAL_PEERS === '1' || role === 'all';

const peers: PeerConfig[] = VALIDATOR_SPECS.map((s) => ({
  index: s.index,
  id: s.id,
  orgName: s.orgName,
  sector: s.sector,
  url: useLocalhost ? `http://127.0.0.1:${s.defaultPort}` : `http://${s.defaultHost}:${s.defaultPort}`,
  pubkey: manifest[s.id].pubkey
}));

if (role === 'all') {
  const localGatewayEventUrl = `http://127.0.0.1:${port}/internal/event`;
  for (const spec of VALIDATOR_SPECS) {
    startValidatorContainer({
      port: spec.defaultPort,
      nodeIndex: spec.index,
      nodeId: spec.id,
      orgName: spec.orgName,
      sector: spec.sector,
      dataDir,
      keysDir,
      solanaRpcUrl,
      gatewayEventUrl: localGatewayEventUrl,
      peers
    });
  }
  startWatchdogContainer({
    port: 4107,
    nodeId: process.env.NODE_ID || 'watchdog-univ',
    dataDir,
    gatewayEventUrl: localGatewayEventUrl,
    peers
  });
  startGatewayContainer({
    port,
    keysDir,
    dataDir,
    solanaRpcUrl,
    peers,
    watchdogUrl: 'http://127.0.0.1:4107'
  });
} else if (role === 'gateway') {
  startGatewayContainer({
    port,
    keysDir,
    dataDir,
    solanaRpcUrl,
    peers,
    watchdogUrl: useLocalhost ? 'http://127.0.0.1:4107' : watchdogUrl
  });
} else if (role === 'watchdog') {
  startWatchdogContainer({
    port,
    nodeId: process.env.NODE_ID || 'watchdog-univ',
    dataDir,
    gatewayEventUrl,
    peers
  });
} else {
  const nodeIndex = Number(process.env.NODE_INDEX || 0);
  const spec = VALIDATOR_SPECS[nodeIndex];
  if (!spec) {
    throw new Error(`Invalid NODE_INDEX=${nodeIndex}`);
  }
  startValidatorContainer({
    port,
    nodeIndex: spec.index,
    nodeId: spec.id,
    orgName: spec.orgName,
    sector: spec.sector,
    dataDir,
    keysDir,
    solanaRpcUrl,
    gatewayEventUrl,
    peers
  });
}
