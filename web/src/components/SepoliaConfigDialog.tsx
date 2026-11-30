import { useEffect, useId, useState } from 'react';
import { useCluster } from './ClusterProvider';
import { FormDialog } from './FormDialog';
import { useActions } from './Toasts';

const DEFAULT_SEPOLIA_RPC = 'https://ethereum-sepolia-rpc.publicnode.com';

export function SepoliaConfigDialog() {
  const { snapshot, callApi, refresh, sepoliaConfigOpen, setSepoliaConfigOpen } = useCluster();
  const { runAction, busy } = useActions();
  const sepolia = snapshot?.sepolia;

  const addrId = useId();
  const addrHintId = useId();
  const blockId = useId();
  const blockHintId = useId();
  const rpcId = useId();

  const [address, setAddress] = useState('');
  const [deployBlock, setDeployBlock] = useState('');
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_SEPOLIA_RPC);

  useEffect(() => {
    if (!sepoliaConfigOpen) return;
    setAddress(sepolia?.address ?? '');
    setDeployBlock(sepolia?.deployBlock ? String(sepolia.deployBlock) : '');
    setRpcUrl(sepolia?.rpcUrl || DEFAULT_SEPOLIA_RPC);
    // Sync fields whenever the dialog is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sepoliaConfigOpen]);

  const save = () =>
    runAction(
      'Save Sepolia tracking settings',
      async () => {
        const res = await callApi('/api/sepolia/config', {
          address: address.trim(),
          deployBlock: deployBlock.trim() === '' ? undefined : Number(deployBlock.trim()),
          rpcUrl: rpcUrl.trim() || DEFAULT_SEPOLIA_RPC
        });
        await refresh();
        setSepoliaConfigOpen(false);
        return res;
      },
      (res: any) => {
        const st = res?.sepolia;
        if (!st?.address) return 'Sepolia contract tracking cleared';
        if (st.state === 'ok') return `Tracking Sepolia contract ${st.address.slice(0, 10)}… from block ${st.deployBlock}`;
        return `Saved Sepolia settings (${st.state}: ${st.reason ?? 'check contract address'})`;
      }
    );

  return (
    <FormDialog
      title="Ethereum Sepolia tracking"
      description="Enter your deployed ChainReliefSepolia contract on Sepolia (chain ID 11155111). The gateway polls Donated and Anchored events read-only."
      submitLabel="Save tracking settings"
      open={sepoliaConfigOpen}
      onOpenChange={setSepoliaConfigOpen}
      onSubmit={save}
      busy={Boolean(busy)}
    >
      <div className="field">
        <label htmlFor={addrId}>Contract address (optional to clear)</label>
        <small id={addrHintId}>Deploy contracts-evm/contracts/ChainReliefSepolia.sol in Remix on Sepolia and paste the 0x address.</small>
        <input
          id={addrId}
          name="address"
          type="text"
          className="mono"
          aria-describedby={addrHintId}
          placeholder="0x..."
          pattern="^(0x[0-9a-fA-F]{40})?$"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor={blockId}>Deploy block</label>
          <small id={blockHintId}>Leave blank to start near the latest block.</small>
          <input
            id={blockId}
            name="deployBlock"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-describedby={blockHintId}
            placeholder={sepolia?.latestBlock ? String(sepolia.latestBlock) : 'e.g. 7500000'}
            value={deployBlock}
            onChange={(e) => setDeployBlock(e.target.value.replace(/[^0-9]/g, ''))}
          />
        </div>
        <div className="field">
          <label htmlFor={rpcId}>Sepolia RPC URL</label>
          <input
            id={rpcId}
            name="rpcUrl"
            type="url"
            required
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={rpcUrl}
            onChange={(e) => setRpcUrl(e.target.value)}
          />
        </div>
      </div>
    </FormDialog>
  );
}
