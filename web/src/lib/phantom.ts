import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { sha256HexBrowser } from './format';

/**
 * Builds and signs a Donate (opcode 4) instruction with the browser wallet.
 * Moved unchanged in behaviour from the previous dashboard.
 */
export async function donateWithPhantom(args: {
  rpcUrl: string;
  programId: string;
  consortiumPda: string;
  wallet: string;
  provider?: any;
  campaignId: number;
  amountSol: number;
  alias: string;
}): Promise<string> {
  const provider = args.provider ?? ((window as any).solana || (window as any).phantom?.solana);
  if (!provider) throw new Error('No Solana wallet found');

  const conn = new Connection(args.rpcUrl, 'confirmed');
  const programId = new PublicKey(args.programId);
  const consortiumPda = new PublicKey(args.consortiumPda);
  const campIdBuf = new Uint8Array(8);
  new DataView(campIdBuf.buffer).setBigUint64(0, BigInt(args.campaignId), true);
  const [campaignPda] = PublicKey.findProgramAddressSync(
    [new TextEncoder().encode('campaign'), consortiumPda.toBytes(), campIdBuf],
    programId
  );

  const lamports = Math.round(args.amountSol * LAMPORTS_PER_SOL);
  const noteHashHex = await sha256HexBrowser(`${args.alias}:phantom-donation`);
  const data = new Uint8Array(41);
  data[0] = 4;
  new DataView(data.buffer).setBigUint64(1, BigInt(lamports), true);
  for (let i = 0; i < 32; i++) data[9 + i] = parseInt(noteHashHex.slice(i * 2, i * 2 + 2), 16);

  const donor = new PublicKey(args.wallet);
  const ix = new TransactionInstruction({
    programId,
    keys: [
      { pubkey: donor, isSigner: true, isWritable: true },
      { pubkey: campaignPda, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }
    ],
    data: data as any
  });
  const tx = new Transaction().add(ix);
  tx.feePayer = donor;
  tx.recentBlockhash = (await conn.getLatestBlockhash('confirmed')).blockhash;
  const { signature } = await provider.signAndSendTransaction(tx);
  await conn.confirmTransaction(signature, 'confirmed');
  return signature;
}
