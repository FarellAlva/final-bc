import type { Tone } from './format';

export type AttestRole = 'vendor' | 'ngo' | 'bpbd';
const ROLES: AttestRole[] = ['vendor', 'ngo', 'bpbd'];

export function photoVerdict(fileHash: string, proof: { photoSha256?: string } | null | undefined): { tone: Tone; text: string } {
  if (!proof) return { tone: 'warn', text: 'No proof recorded for this proposal yet. This hash can be submitted as one.' };
  if (proof.photoSha256 === fileHash) return { tone: 'ok', text: 'Matches the proof recorded on-chain.' };
  return { tone: 'bad', text: "Doesn't match the proof recorded on-chain. The file may have been changed." };
}

/** Which buttons a proposal row offers, matching the previous dashboard's rules. */
export function proposalActions(status: number, attestedRoles: string[]): { vote: boolean; freeze: boolean; attest: AttestRole[] } {
  if (status === 0) return { vote: true, freeze: true, attest: [] };
  if (status === 1 || status === 3) {
    const done = attestedRoles.map((r) => r.toLowerCase());
    return { vote: false, freeze: false, attest: ROLES.filter((r) => !done.includes(r)) };
  }
  return { vote: false, freeze: false, attest: [] };
}
