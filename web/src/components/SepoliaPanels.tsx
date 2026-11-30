import { BrowserProvider, Contract, parseEther } from 'ethers';
import { useState, type FormEvent } from 'react';
import { anchorButtonState, anchorStatusText } from '../lib/anchor';
import { activeCampaigns } from '../lib/campaigns';
import { agoText, sha256HexBrowser, shortHash } from '../lib/format';
import { ensureSepolia, etherscanAddress, etherscanTx, formatEth } from '../lib/sepolia';
import { useCluster } from './ClusterProvider';
import { Panel } from './Layout';
import { StatusDot } from './StatusDot';
import { useActions } from './Toasts';

const ABI = [
  'function donate(uint64 campaignId, bytes32 noteHash) payable',
  'function anchor(uint64 height, bytes32 blockHash)'
];

/** Text for a Sepolia connection that isn't working, or null when it is. */
function sepoliaProblem(sepolia: any): string | null {
  if (!sepolia || sepolia.state === 'not-configured') {
    return 'Sepolia contract not configured yet. Deploy ChainReliefSepolia in Remix and enter its address via Configure Sepolia.';
  }
  if (sepolia.state === 'misconfigured') return `Sepolia misconfigured: ${sepolia.reason}`;
  if (sepolia.state === 'unreachable') return `Sepolia unreachable: ${sepolia.reason}`;
  return null;
}

async function contractFor(wallet: any, address: string) {
  await ensureSepolia(wallet.provider);
  const signer = await new BrowserProvider(wallet.provider).getSigner();
  return new Contract(address, ABI, signer);
}

export function SepoliaDonationsPanel() {
  const { snapshot, wallet, setSepoliaConfigOpen } = useCluster();
  const { runAction, busy } = useActions();
  const sepolia = snapshot?.sepolia;
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const open = activeCampaigns(campaigns);
  const [campaignId, setCampaignId] = useState('');
  const [amount, setAmount] = useState('0.001');
  const [alias, setAlias] = useState('Donatur Sepolia #01');
  const selected = campaignId || String(open[0]?.campaignId ?? '');
  const problem = sepoliaProblem(sepolia);
  const titleOf = (id: number) => campaigns.find((c) => c.campaignId === id)?.title ?? `Campaign ${id}`;
  const totals = Object.entries((sepolia?.totalsByCampaign ?? {}) as Record<string, string>);
  const donations: any[] = sepolia?.donations ?? [];

  const donate = (e: FormEvent) => {
    e.preventDefault();
    return runAction(
      'Donate with MetaMask',
      async () => {
        if (wallet?.kind !== 'evm') throw new Error('Connect MetaMask in the top bar first');
        const contract = await contractFor(wallet, sepolia.address);
        const noteHash = '0x' + (await sha256HexBrowser(alias));
        const tx = await contract.donate(Number(selected), noteHash, { value: parseEther(amount) });
        await tx.wait(1);
        return tx.hash as string;
      },
      (hash: string) => `Donation sent on Sepolia, transaction ${shortHash(hash)}`
    );
  };

  return (
    <Panel
      title="Sepolia donations"
      aside={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {sepolia?.address && (
            <a href={etherscanAddress(sepolia.address)} target="_blank" rel="noreferrer" className="mono">
              {shortHash(sepolia.address)}
            </a>
          )}
          <button type="button" className="btn btn-sm" onClick={() => setSepoliaConfigOpen(true)}>
            {sepolia?.address ? 'Settings' : 'Configure Sepolia'}
          </button>
        </div>
      }
    >
      {problem ? (
        <div className="empty" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>{problem}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setSepoliaConfigOpen(true)}>
            Configure Sepolia
          </button>
        </div>
      ) : (
        <div className="grid-2 sepolia-grid">
          <form className="panel-body form" onSubmit={donate}>
            <label className="field">
              <span>Campaign</span>
              <select value={selected} onChange={(e) => setCampaignId(e.target.value)} disabled={open.length === 0}>
                {open.length === 0 && <option value="">No open campaigns</option>}
                {open.map((c) => (
                  <option key={c.pda} value={c.campaignId}>
                    {c.campaignId}. {c.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-row">
              <label className="field">
                <span>Amount (SepoliaETH)</span>
                <input required type="number" min="0.0001" step="0.0001" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <label className="field">
                <span>Donor name</span>
                <input value={alias} onChange={(e) => setAlias(e.target.value)} />
                <small>Stored only as a SHA-256 hash</small>
              </label>
            </div>
            <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
              <button type="submit" className="btn btn-primary" disabled={Boolean(busy) || !selected || wallet?.kind !== 'evm'}>
                {busy === 'Donate with MetaMask' ? 'Waiting for MetaMask…' : 'Donate with MetaMask'}
              </button>
            </div>
            {wallet?.kind !== 'evm' && (
              <p className="faint" style={{ margin: 0 }}>
                Connect MetaMask in the top bar to donate SepoliaETH. It is recorded in the ledger within about 15 seconds.
              </p>
            )}
          </form>

          <div className="stack">
            {totals.length === 0 ? (
              <p className="empty">No SepoliaETH donations yet.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {totals.map(([id, wei]) => (
                    <tr key={id}>
                      <td>{titleOf(Number(id))}</td>
                      <td className="num">{formatEth(wei)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {donations.length > 0 && (
              <ul className="log">
                {donations.slice(0, 6).map((d) => (
                  <li key={d.eventKey}>
                    <a className="mono" href={etherscanTx(d.txHash)} target="_blank" rel="noreferrer">
                      {shortHash(d.txHash, 8, 6)}
                    </a>
                    <span className="faint">
                      {formatEth(d.amountWei)} to campaign {d.campaignId}
                      {d.campaignStatus !== 'active' && <>, campaign {d.campaignStatus}</>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

export function SepoliaAnchorPanel() {
  const { snapshot, wallet, callApi, setSepoliaConfigOpen } = useCluster();
  const { runAction, busy } = useActions();
  const sepolia = snapshot?.sepolia;
  const problem = sepoliaProblem(sepolia);
  const button = anchorButtonState(wallet, sepolia);
  const anchor = sepolia?.latestAnchor ?? null;
  const status = anchorStatusText(anchor);

  const doAnchor = () =>
    runAction(
      'Anchor to Sepolia',
      async () => {
        const target = await callApi('/api/sepolia/anchor-target');
        const contract = await contractFor(wallet, sepolia.address);
        const tx = await contract.anchor(target.height, '0x' + target.blockHash);
        await tx.wait(1);
        return target.height as number;
      },
      (height: number) => `Ledger block ${height} anchored on Sepolia`
    );

  return (
    <Panel
      title="Sepolia anchor"
      aside={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={() => setSepoliaConfigOpen(true)}>
            {sepolia?.address ? 'Settings' : 'Configure Sepolia'}
          </button>
          {!problem && (
            <button type="button" className="btn btn-sm" disabled={Boolean(busy) || !button.enabled} title={button.hint} onClick={doAnchor}>
              {busy === 'Anchor to Sepolia' ? 'Waiting for MetaMask…' : 'Anchor to Sepolia'}
            </button>
          )}
        </div>
      }
    >
      {problem ? (
        <div className="empty" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span>{problem}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setSepoliaConfigOpen(true)}>
            Configure Sepolia
          </button>
        </div>
      ) : (
        <div className="panel-body anchor-body">
          <StatusDot tone={status.tone}>{status.text}</StatusDot>
          {anchor && (
            <dl className="facts">
              <dt>Block</dt>
              <dd>{anchor.height}</dd>
              <dt>Hash</dt>
              <dd className="mono">{shortHash(anchor.blockHash, 10, 8)}</dd>
              <dt>Transaction</dt>
              <dd>
                <a className="mono" href={etherscanTx(anchor.txHash)} target="_blank" rel="noreferrer">
                  {shortHash(anchor.txHash, 8, 6)}
                </a>
              </dd>
            </dl>
          )}
          <p className="faint" style={{ margin: 0 }}>
            {button.hint}
            {sepolia?.lastPolledAt ? `. Sepolia checked ${agoText(sepolia.lastPolledAt)}.` : '.'}
          </p>
        </div>
      )}
    </Panel>
  );
}
