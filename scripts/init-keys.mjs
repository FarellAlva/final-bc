import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function encodeBase58(bytes) {
  let digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += '1';
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]];
  return out;
}

const ACTORS = [
  { id: 'deployer', label: 'Consortium Deployer & Fee Relayer', sector: 'SYSTEM' },
  { id: 'program-chainrelief', label: 'ChainRelief Solana Program ID', sector: 'PROGRAM' },
  { id: 'val-0-bnpb', label: 'BNPB', sector: 'GOVERNMENT' },
  { id: 'val-1-kemensos', label: 'Kemensos', sector: 'GOVERNMENT' },
  { id: 'val-2-baznas', label: 'BAZNAS', sector: 'PHILANTHROPY' },
  { id: 'val-3-bpk', label: 'BPK (Auditor)', sector: 'AUDITOR' },
  { id: 'val-4-ojk', label: 'OJK', sector: 'FINANCE' },
  { id: 'val-5-bank', label: 'Bank Penyalur BUMN', sector: 'FINANCE' },
  { id: 'val-6-ngo', label: 'Konsorsium NGO / PMI', sector: 'CIVIL_SOCIETY' },
  { id: 'actor-ngo-proposer', label: 'Yayasan Tanggap Darurat (NGO Proposer)', sector: 'FIELD_NGO' },
  { id: 'actor-bpbd-posko', label: 'BPBD Posko Wilayah Terdampak', sector: 'FIELD_BPBD' },
  { id: 'actor-vendor-logistik', label: 'PT Logistik Nusantara (Verified Vendor)', sector: 'FIELD_VENDOR' },
  { id: 'watchdog-univ', label: 'Watchdog Universitas & Jurnalis', sector: 'WATCHDOG' }
];

const keysDir = path.resolve('keys');
fs.mkdirSync(keysDir, { recursive: true });

const manifest = {};

for (const actor of ACTORS) {
  const secretPath = path.join(keysDir, `${actor.id}.secret.json`);
  let secretBytes;
  if (fs.existsSync(secretPath)) {
    secretBytes = Uint8Array.from(JSON.parse(fs.readFileSync(secretPath, 'utf8')));
  } else {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    const privJwk = privateKey.export({ format: 'jwk' });
    const pubJwk = publicKey.export({ format: 'jwk' });
    const seed = Buffer.from(privJwk.d, 'base64url');
    const pub = Buffer.from(pubJwk.x, 'base64url');
    secretBytes = new Uint8Array(64);
    secretBytes.set(seed, 0);
    secretBytes.set(pub, 32);
    fs.writeFileSync(secretPath, JSON.stringify(Array.from(secretBytes)));
  }
  const pubkey = encodeBase58(secretBytes.slice(32, 64));
  manifest[actor.id] = {
    id: actor.id,
    label: actor.label,
    sector: actor.sector,
    pubkey
  };
}

fs.writeFileSync(path.join(keysDir, 'public-manifest.json'), JSON.stringify(manifest, null, 2));
console.log('Generated/verified consortium keys:');
for (const [k, v] of Object.entries(manifest)) {
  console.log(`  ${k.padEnd(24)} -> ${v.pubkey} (${v.label})`);
}
