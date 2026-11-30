import * as Menu from '@radix-ui/react-dropdown-menu';
import { Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { shortHash } from '../lib/format';
import { SEPOLIA_CHAIN_ID_HEX, ensureSepolia } from '../lib/sepolia';
import { buildWalletOptions, discoverEip6963, phantomProvider, type WalletOption } from '../lib/wallets';
import { useCluster } from './ClusterProvider';
import { useActions } from './Toasts';

function WalletIcon({ option }: { option: WalletOption }) {
  return option.icon ? (
    <img src={option.icon} alt="" width={18} height={18} className="wallet-icon" />
  ) : (
    <Wallet size={16} strokeWidth={1.75} aria-hidden="true" className="wallet-icon" />
  );
}

export function WalletMenu() {
  const { wallet, setWallet, activeNetwork } = useCluster();
  const { notify } = useActions();
  const [options, setOptions] = useState<WalletOption[]>(() => buildWalletOptions([], undefined));
  const [onSepolia, setOnSepolia] = useState(true);
  const detach = useRef<() => void>(() => {});

  const desiredKind = activeNetwork === 'sepolia' ? 'evm' : 'solana';
  const networkOptions = options.filter((o) => o.kind === desiredKind);
  const walletMatchesNetwork = wallet ? wallet.kind === desiredKind : false;

  const discover = async () => setOptions(buildWalletOptions(await discoverEip6963(), phantomProvider()));
  useEffect(() => {
    void discover();
    return () => detach.current();
  }, []);

  const disconnect = () => {
    detach.current();
    detach.current = () => {};
    setWallet(null);
  };

  const connect = async (option: WalletOption) => {
    try {
      detach.current();
      detach.current = () => {};
      if (option.kind === 'evm') {
        const provider = option.provider;
        const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
        await ensureSepolia(provider);
        setOnSepolia(true);
        setWallet({ kind: 'evm', name: option.name, address: accounts[0], provider });

        const onAccounts = (list: string[]) =>
          list.length ? setWallet({ kind: 'evm', name: option.name, address: list[0], provider }) : disconnect();
        const onChain = (chainId: string) => setOnSepolia(String(chainId).toLowerCase() === SEPOLIA_CHAIN_ID_HEX);
        provider.on?.('accountsChanged', onAccounts);
        provider.on?.('chainChanged', onChain);
        detach.current = () => {
          provider.removeListener?.('accountsChanged', onAccounts);
          provider.removeListener?.('chainChanged', onChain);
        };
        notify({ tone: 'ok', text: `${option.name} connected on Sepolia: ${shortHash(accounts[0])}` });
      } else {
        const resp = await option.provider.connect();
        const address = resp.publicKey.toString();
        setWallet({ kind: 'solana', name: option.name, address, provider: option.provider });
        notify({ tone: 'ok', text: `${option.name} connected: ${shortHash(address)}` });
      }
    } catch (err: any) {
      notify({ tone: 'bad', text: `Connect ${option.name} failed: ${err?.message ?? 'request was rejected'}` });
    }
  };

  const triggerLabel = walletMatchesNetwork && wallet
    ? `${wallet.name} ${shortHash(wallet.address)}`
    : activeNetwork === 'sepolia'
      ? 'Connect MetaMask'
      : 'Connect Phantom';

  return (
    <Menu.Root onOpenChange={(open) => open && void discover()}>
      <Menu.Trigger className="btn">
        <Wallet size={15} strokeWidth={1.75} aria-hidden="true" />
        {triggerLabel}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu wallet-menu" align="end" sideOffset={4}>
          {walletMatchesNetwork && wallet ? (
            <>
              <div className="menu-label">
                <strong>{wallet.name}</strong>
                <span className="mono">{shortHash(wallet.address, 8, 6)}</span>
                <span className="faint">
                  {wallet.kind === 'solana'
                    ? 'Solana SVM'
                    : onSepolia
                      ? 'Ethereum Sepolia'
                      : 'Another network; switches to Sepolia on the next action'}
                </span>
              </div>
              <Menu.Separator className="menu-sep" />
              <Menu.Item className="menu-item" onSelect={disconnect}>
                Disconnect
              </Menu.Item>
            </>
          ) : (
            <>
              <div className="menu-label faint">
                {activeNetwork === 'sepolia' ? 'Connect Ethereum Sepolia wallet' : 'Connect Solana wallet'}
              </div>
              {networkOptions.map((o) =>
                o.installed ? (
                  <Menu.Item key={o.id} className="menu-item wallet-option" onSelect={() => void connect(o)}>
                    <WalletIcon option={o} />
                    <span>{o.name}</span>
                    <span className="faint">{o.kind === 'evm' ? 'Sepolia' : 'Solana'}</span>
                  </Menu.Item>
                ) : (
                  <Menu.Item key={o.id} className="menu-item wallet-option" asChild>
                    <a href={o.installUrl} target="_blank" rel="noreferrer">
                      <WalletIcon option={o} />
                      <span>{o.name}</span>
                      <span className="faint">Install</span>
                    </a>
                  </Menu.Item>
                )
              )}
              {wallet && !walletMatchesNetwork && (
                <>
                  <Menu.Separator className="menu-sep" />
                  <Menu.Item className="menu-item" onSelect={disconnect}>
                    Disconnect {wallet.name} ({shortHash(wallet.address)})
                  </Menu.Item>
                </>
              )}
            </>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
