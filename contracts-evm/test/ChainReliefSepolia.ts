import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

const NOTE = ethers.id("donor alias");
const HASH_A = ethers.id("block 10");
const HASH_B = ethers.id("block 12");

async function deploy() {
  const [owner, other] = await ethers.getSigners();
  const contract = await ethers.deployContract("ChainReliefSepolia");
  return { contract, owner, other };
}

describe("ChainReliefSepolia", function () {
  it("donate emits Donated and the contract holds the value", async function () {
    const { contract, other } = await deploy();
    const value = ethers.parseEther("0.05");
    await expect(contract.connect(other).donate(2, NOTE, { value }))
      .to.emit(contract, "Donated")
      .withArgs(2, other.address, value, NOTE);
    expect(await ethers.provider.getBalance(await contract.getAddress())).to.equal(value);
  });

  it("rejects a zero-value donation", async function () {
    const { contract } = await deploy();
    await expect(contract.donate(1, NOTE, { value: 0 })).to.be.revertedWithCustomError(contract, "ZeroAmount");
  });

  it("only the owner can anchor", async function () {
    const { contract, other } = await deploy();
    await expect(contract.connect(other).anchor(10, HASH_A))
      .to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount")
      .withArgs(other.address);
  });

  it("rejects an anchor height that does not increase", async function () {
    const { contract } = await deploy();
    await contract.anchor(10, HASH_A);
    await expect(contract.anchor(10, HASH_B))
      .to.be.revertedWithCustomError(contract, "HeightNotIncreasing")
      .withArgs(10);
  });

  it("latestAnchor returns the last anchor and Anchored is emitted", async function () {
    const { contract, owner } = await deploy();
    await contract.anchor(10, HASH_A);
    await expect(contract.anchor(12, HASH_B)).to.emit(contract, "Anchored").withArgs(12, HASH_B, owner.address);
    const [height, blockHash] = await contract.latestAnchor();
    expect(height).to.equal(12n);
    expect(blockHash).to.equal(HASH_B);
  });
});
