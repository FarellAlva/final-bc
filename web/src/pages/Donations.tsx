import { useState, type FormEvent } from 'react';
import { useCluster } from '../components/ClusterProvider';
import { PageHeader, Panel } from '../components/Layout';
import { SepoliaDonationsPanel } from '../components/SepoliaPanels';
import { useActions } from '../components/Toasts';
import { activeCampaigns } from '../lib/campaigns';
import { explorerTxUrl, formatSol, shortHash } from '../lib/format';
import { donateWithPhantom } from '../lib/phantom';

export function DonationsPage() {
  const { snapshot, callApi, refresh, wallet, activeNetwork } = useCluster();
  const { runAction, busy } = useActions();
  const campaigns: any[] = snapshot?.onChain?.campaigns ?? [];
  const [campaignId, setCampaignId] = useState('');
  const [amount, setAmount] = useState('1.5');
  const [alias, setAlias] = useState('Donatur Publik #01');
  const donateTxs: any[] = (snapshot?.metrics ?? []).filter((m: any) => m.opcode === 'Donate').slice(0, 8);
  const open = activeCampaigns(campaigns);
  const selected = campaignId || String(open[0]?.campaignId ?? '');

  if (activeNetwork === 'sepolia') {
    return (
      <>
        <PageHeader
          title="Sepolia donations"
          context="Send SepoliaETH with MetaMask directly to the ChainReliefSepolia contract. Donor names are hashed with SHA-256 before going on chain."
        />
        <SepoliaDonationsPanel />
      </>
    );
  }

  const record = (e: FormEvent) => {
    e.preventDefault();
    return runAction(
      'Record donation',
      () => callApi('/api/donate', { campaignId: Number(selected), amountSol: Number(amount), donorName: alias }),
      `Donation of ${formatSol(Number(amount) * 1e9)} recorded`
    );
  };

  const signWithWallet = () =>
    runAction(
      'Sign donation in wallet',
      async () => {
        if (!snapshot?.onChain?.consortium || wallet?.kind !== 'solana') throw new Error('Connect Phantom and wait for the contract to load');
        const sig = await donateWithPhantom({
          rpcUrl: snapshot.rpcUrl.includes('devnet.solana.com')
            ? snapshot.rpcUrl
            : (snapshot.publicRpcUrl && !snapshot.publicRpcUrl.includes('solana-svm')
                ? snapshot.publicRpcUrl
                : `${window.location.origin}/rpc`),
          programId: snapshot.programId,
          consortiumPda: snapshot.onChain.consortium.pda,
          wallet: wallet.address,
          provider: wallet.provider,
          campaignId: Number(selected),
          amountSol: Number(amount),
          alias
        });
        await refresh();
        return sig;
      },
      (sig) => `Donation signed in wallet, transaction ${shortHash(sig)}`
    );

  return (
    <>
      <PageHeader
        title="Donations"
        context="Donations go straight into the campaign's escrow account on Solana SVM. The donor's name is stored only as a SHA-256 hash."
      />

      <div className="grid-2">
        <Panel title="Record a donation">
          <form className="panel-body form" onSubmit={record}>
            <label className="field">
              <span>Campaign</span>
              <select value={selected} onChange={(e) => setCampaignId(e.target.value)} disabled={open.length === 0}>
                {open.length === 0 && <option value="">No open campaigns</option>}
                {open.map((c) => (
                  <option key={c.pda} value={c.campaignId}>
                    {c.campaignId}. {c.title} ({formatSol(c.escrowBalanceLamports)} held)
                  </option>
                ))}
              </select>
            </label>
            <div className="form-row">
              <label className="field">
                <span>Amount (SOL)</span>
                <input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <label className="field">
                <span>Donor name</span>
                <input value={alias} onChange={(e) => setAlias(e.target.value)} />
                <small>Stored only as a SHA-256 hash</small>
              </label>
            </div>
            <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
              <button type="submit" className="btn btn-primary" disabled={Boolean(busy) || !selected}>
                {busy === 'Record donation' ? 'Recording…' : 'Record donation'}
              </button>
              {wallet?.kind === 'solana' && (
                <button type="button" className="btn" disabled={Boolean(busy) || !selected} onClick={signWithWallet}>
                  Sign with Phantom instead
                </button>
              )}
            </div>
            {wallet?.kind !== 'solana' && (
              <p className="faint" style={{ margin: 0 }}>Connect Phantom in the top bar to sign a SOL donation yourself.</p>
            )}
          </form>
        </Panel>

        <div className="stack">
          <Panel title="Donated so far">
            {campaigns.length === 0 ? (
              <p className="empty">No campaigns yet.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th className="num">Donations</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((c) => (
                    <tr key={c.pda}>
                      <td>{c.title}</td>
                      <td className="num">{c.donationCount ?? 0}</td>
                      <td className="num">{formatSol(c.totalDonated)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          <Panel title="Recent donation transactions">
            {donateTxs.length === 0 ? (
              <p className="empty">No donation transactions yet.</p>
            ) : (
              <ul className="log">
                {donateTxs.map((m) => (
                  <li key={m.signature}>
                    <a className="mono" href={explorerTxUrl(m.signature, snapshot?.rpcUrl ?? '')} target="_blank" rel="noreferrer">
                      {shortHash(m.signature, 8, 6)}
                    </a>
                    <span className="faint">slot {m.slot}, {m.latencyMs} ms</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
