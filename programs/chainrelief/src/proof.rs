// Module 3 (Farell Alvaro Theriono - 2310101007):
// Field Proof Verification (SHA-256 Hashes Only for UU PDP Privacy + 2-of-3 Multi-Party Oracle).

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint::ProgramResult,
    msg,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    sysvar::Sysvar,
};

use crate::state::{
    read_pubkey, write_pubkey, write_u64, ChainReliefError, PROOF_SIZE,
    STATUS_DELIVERY_FINALIZED, STATUS_DISBURSED, TAG_CONSORTIUM, TAG_PROOF, TAG_PROPOSAL,
};

pub fn process_submit_or_attest_proof(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Data: photo_sha256(32) + qr_batch_sha256(32) + geotag_pseudonym_sha256(32) = 96 bytes
    if data.len() < 96 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    let photo_hash = &data[0..32];
    let qr_hash = &data[32..64];
    let geo_hash = &data[64..96];

    if photo_hash == [0u8; 32] || qr_hash == [0u8; 32] || geo_hash == [0u8; 32] {
        return Err(ChainReliefError::EmptyHash.into());
    }

    let account_iter = &mut accounts.iter();
    let payer = next_account_info(account_iter)?;
    let actor_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let proposal_info = next_account_info(account_iter)?;
    let proof_info = next_account_info(account_iter)?;
    let system_program = next_account_info(account_iter)?;

    if !payer.is_signer || !actor_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id || proposal_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    let cons_data = consortium_info.try_borrow_data()?;
    if cons_data[0] != TAG_CONSORTIUM {
        return Err(ChainReliefError::NotInitialized.into());
    }
    let ngo = read_pubkey(&cons_data, 278)?;
    let bpbd = read_pubkey(&cons_data, 310)?;
    let vendor = read_pubkey(&cons_data, 342)?;

    // Bit 0 = Vendor, Bit 1 = NGO, Bit 2 = BPBD
    let actor_bit: u8 = if actor_signer.key == &vendor {
        1 << 0
    } else if actor_signer.key == &ngo {
        1 << 1
    } else if actor_signer.key == &bpbd {
        1 << 2
    } else {
        return Err(ChainReliefError::UnauthorizedActor.into());
    };

    {
        let prop_data = proposal_info.try_borrow_data()?;
        if prop_data[0] != TAG_PROPOSAL {
            return Err(ChainReliefError::NotInitialized.into());
        }
        if prop_data[4] != STATUS_DISBURSED && prop_data[4] != STATUS_DELIVERY_FINALIZED {
            return Err(ChainReliefError::InvalidProposalStatus.into());
        }
    }

    let (expected_pda, bump) =
        Pubkey::find_program_address(&[b"proof", proposal_info.key.as_ref()], program_id);
    if proof_info.key != &expected_pda {
        return Err(ChainReliefError::InvalidPda.into());
    }

    let slot = Clock::get()?.slot;

    if proof_info.data_is_empty() {
        let rent = Rent::get()?;
        let lamports = rent.minimum_balance(PROOF_SIZE);
        invoke_signed(
            &system_instruction::create_account(
                payer.key,
                proof_info.key,
                lamports,
                PROOF_SIZE as u64,
                program_id,
            ),
            &[payer.clone(), proof_info.clone(), system_program.clone()],
            &[&[b"proof", proposal_info.key.as_ref(), &[bump]]],
        )?;

        let mut p_data = proof_info.try_borrow_mut_data()?;
        p_data[0] = TAG_PROOF;
        p_data[1] = bump;
        p_data[2] = actor_bit;
        p_data[3] = 1;
        p_data[4] = 0;
        write_pubkey(&mut p_data, 8, proposal_info.key);
        p_data[40..72].copy_from_slice(photo_hash);
        p_data[72..104].copy_from_slice(qr_hash);
        p_data[104..136].copy_from_slice(geo_hash);
        write_u64(&mut p_data, 136, 0);

        msg!("Initial field proof anchored on-chain (1/3 attested, UU PDP hash-only)");
    } else {
        if proof_info.owner != program_id {
            return Err(ProgramError::IncorrectProgramId);
        }
        let mut p_data = proof_info.try_borrow_mut_data()?;
        if p_data[0] != TAG_PROOF {
            return Err(ChainReliefError::NotInitialized.into());
        }
        // Boss 3 Anti-Garbage-Data: hashes must match byte-for-byte across independent field parties!
        if &p_data[40..72] != photo_hash
            || &p_data[72..104] != qr_hash
            || &p_data[104..136] != geo_hash
        {
            msg!("Boss 3 Mitigation: Field proof SHA-256 mismatch rejected!");
            return Err(ChainReliefError::ProofHashMismatch.into());
        }
        if (p_data[2] & actor_bit) != 0 {
            return Err(ChainReliefError::DuplicateAttestation.into());
        }

        p_data[2] |= actor_bit;
        p_data[3] = p_data[2].count_ones() as u8;

        if p_data[3] >= 2 && p_data[4] == 0 {
            p_data[4] = 1;
            write_u64(&mut p_data, 136, slot);

            let mut prop_mut = proposal_info.try_borrow_mut_data()?;
            prop_mut[4] = STATUS_DELIVERY_FINALIZED;
            write_u64(&mut prop_mut, 248, slot);

            msg!("2-of-3 Multi-Party Field Proof VERIFIED! Aid delivery finalized.");
        } else {
            msg!("Additional field attestation recorded ({}/3)", p_data[3]);
        }
    }

    Ok(())
}
