// Writes the compiled ABI into deployment.sepolia.json (keeping any address and deploy block
// already filled in) and prints the Remix settings that reproduce the same bytecode.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ARTIFACT = "artifacts/contracts/ChainReliefSepolia.sol/ChainReliefSepolia.json";
const OUT = "deployment.sepolia.json";
const COMPILER = "0.8.28";
const RUNS = 200;
const EVM = "cancun";

const artifact = JSON.parse(readFileSync(ARTIFACT, "utf8"));
const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};

const deployment = {
  chainId: 11155111,
  address: previous.address ?? "",
  deployBlock: previous.deployBlock ?? 0,
  compiler: COMPILER,
  optimizerRuns: RUNS,
  evmVersion: EVM,
  abi: artifact.abi,
};
writeFileSync(OUT, JSON.stringify(deployment, null, 2) + "\n");

console.log(`Wrote ${OUT} (${artifact.abi.length} ABI entries).`);
console.log("Remix settings for the same contract:");
console.log(`  Compiler:  ${COMPILER}`);
console.log(`  Optimizer: enabled, ${RUNS} runs`);
console.log(`  EVM:       ${EVM}`);
if (!deployment.address) {
  console.log("Next: deploy from Remix, then fill in \"address\" and \"deployBlock\" in " + OUT + ".");
}
