// Module 1 (Muhammad Sulthan Arif Rizky Prasetyo - 2310101001):
// Consortium Governance, 7-Validator RBAC, Cross-Sector Anti-Collusion (<= 2/sector), & CRL Key Rotation.

use solana_program::{
    account_info::{next_account_info, AccountInfo},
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
    find_active_validator_index, is_any_validator, read_pubkey, read_u64, validator_slot_offset,
    write_pubkey, write_u64, ChainReliefError, CONSORTIUM_SIZE, MAX_PER_SECTOR, PBFT_QUORUM,
    SECTOR_COUNT, TAG_CONSORTIUM, VALIDATOR_COUNT,
};

pub fn process_initialize_consortium(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Expected data: 7 * (32 pubkey + 1 sector) + 4 * 32 role pubkeys = 231 + 128 = 359 bytes
    if data.len() < 359 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }

    let account_iter = &mut accounts.iter();
    let authority = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let system_program = next_account_info(account_iter)?;

    if !authority.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }

    let (expected_pda, bump) =
        Pubkey::find_program_address(&[b"consortium", authority.key.as_ref()], program_id);
    if consortium_info.key != &expected_pda {
        return Err(ChainReliefError::InvalidPda.into());
    }
    if !consortium_info.data_is_empty() {
        return Err(ChainReliefError::AlreadyInitialized.into());
    }

    let mut validators: [(Pubkey, u8); VALIDATOR_COUNT] = [(Pubkey::default(), 0); VALIDATOR_COUNT];
    let mut sector_counts = [0u8; SECTOR_COUNT];

    for i in 0..VALIDATOR_COUNT {
        let base = i * 33;
        let pk = read_pubkey(data, base)?;
        let sector = data[base + 32];

        if pk == Pubkey::default() {
            return Err(ChainReliefError::InvalidInstruction.into());
        }
        if (sector as usize) >= SECTOR_COUNT {
            return Err(ChainReliefError::InvalidSector.into());
        }
        // Duplicate check
        for prev in validators.iter().take(i) {
            if prev.0 == pk {
                return Err(ChainReliefError::DuplicateValidator.into());
            }
        }
        // Boss 1 Mitigation: Max 2 validators per sector (< f+1 = 3)
        sector_counts[sector as usize] = sector_counts[sector as usize].saturating_add(1);
        if sector_counts[sector as usize] > MAX_PER_SECTOR {
            msg!("Boss 1 Anti-Collusion triggered: sector {} exceeds max quota 2", sector);
            return Err(ChainReliefError::SectorQuotaExceeded.into());
        }
        validators[i] = (pk, sector);
    }

    let ngo_proposer = read_pubkey(data, 231)?;
    let bpbd_posko = read_pubkey(data, 263)?;
    let verified_vendor = read_pubkey(data, 295)?;
    let bpk_auditor = read_pubkey(data, 327)?;

    // Conflict-of-Interest & Separation of Duties (AF3 Social Critique)
    if verified_vendor == ngo_proposer || verified_vendor == bpbd_posko {
        return Err(ChainReliefError::ConflictOfInterest.into());
    }
    if validators.iter().any(|(v, _)| *v == verified_vendor) {
        return Err(ChainReliefError::ConflictOfInterest.into());
    }
    // BPK Auditor must be an active validator in Sector 2 (AUDITOR)
    if !validators.iter().any(|(v, s)| *v == bpk_auditor && *s == 2) {
        return Err(ChainReliefError::UnauthorizedActor.into());
    }

    let rent = Rent::get()?;
    let lamports = rent.minimum_balance(CONSORTIUM_SIZE);
    invoke_signed(
        &system_instruction::create_account(
            authority.key,
            consortium_info.key,
            lamports,
            CONSORTIUM_SIZE as u64,
            program_id,
        ),
        &[authority.clone(), consortium_info.clone(), system_program.clone()],
        &[&[b"consortium", authority.key.as_ref(), &[bump]]],
    )?;

    let mut out = consortium_info.try_borrow_mut_data()?;
    out[0] = TAG_CONSORTIUM;
    out[1] = bump;
    out[2] = PBFT_QUORUM;
    out[3..8].copy_from_slice(&sector_counts);
    write_pubkey(&mut out, 8, authority.key);

    for (i, (pk, sector)) in validators.iter().enumerate() {
        let off = validator_slot_offset(i);
        write_pubkey(&mut out, off, pk);
        out[off + 32] = *sector;
        out[off + 33] = 1; // active
    }

    write_pubkey(&mut out, 278, &ngo_proposer);
    write_pubkey(&mut out, 310, &bpbd_posko);
    write_pubkey(&mut out, 342, &verified_vendor);
    write_pubkey(&mut out, 374, &bpk_auditor);
    write_u64(&mut out, 406, 0);

    msg!("ChainRelief Consortium initialized: 7 validators, quorum=5, sector quota verified");
    Ok(())
}

pub fn process_rotate_validator(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Boss 3 CRL Key Compromise Recovery: requires >= 5 active validator signatures
    // Data: slot_index(1) + new_pubkey(32) + new_sector(1) = 34 bytes
    if data.len() < 34 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    let slot_index = data[0] as usize;
    let new_pubkey = read_pubkey(data, 1)?;
    let new_sector = data[33];

    if slot_index >= VALIDATOR_COUNT || (new_sector as usize) >= SECTOR_COUNT {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    if new_pubkey == Pubkey::default() {
        return Err(ChainReliefError::InvalidInstruction.into());
    }

    let account_iter = &mut accounts.iter();
    let consortium_info = next_account_info(account_iter)?;
    if consortium_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    let mut state = consortium_info.try_borrow_mut_data()?;
    if state[0] != TAG_CONSORTIUM {
        return Err(ChainReliefError::NotInitialized.into());
    }

    // Count unique active validator signers in remaining accounts
    let mut signer_mask: u8 = 0;
    for acc in account_iter {
        if acc.is_signer {
            if let Some(idx) = find_active_validator_index(&state, acc.key) {
                signer_mask |= 1u8 << idx;
            }
        }
    }
    if (signer_mask.count_ones() as u8) < state[2] {
        return Err(ChainReliefError::InsufficientQuorum.into());
    }

    let verified_vendor = read_pubkey(&state, 342)?;
    if new_pubkey == verified_vendor {
        return Err(ChainReliefError::ConflictOfInterest.into());
    }
    for i in 0..VALIDATOR_COUNT {
        if i != slot_index {
            let off = validator_slot_offset(i);
            if &state[off..off + 32] == new_pubkey.as_ref() {
                return Err(ChainReliefError::DuplicateValidator.into());
            }
        }
    }

    let old_off = validator_slot_offset(slot_index);
    let old_pubkey = read_pubkey(&state, old_off)?;
    let old_sector = state[old_off + 32] as usize;

    let mut sector_counts = [0u8; SECTOR_COUNT];
    sector_counts.copy_from_slice(&state[3..8]);
    sector_counts[old_sector] = sector_counts[old_sector].saturating_sub(1);
    sector_counts[new_sector as usize] = sector_counts[new_sector as usize].saturating_add(1);
    if sector_counts[new_sector as usize] > MAX_PER_SECTOR {
        return Err(ChainReliefError::SectorQuotaExceeded.into());
    }

    state[3..8].copy_from_slice(&sector_counts);
    write_pubkey(&mut state, old_off, &new_pubkey);
    state[old_off + 32] = new_sector;
    state[old_off + 33] = 1;

    let current_auditor = read_pubkey(&state, 374)?;
    if old_pubkey == current_auditor && new_sector == 2 {
        write_pubkey(&mut state, 374, &new_pubkey);
    }

    let rotations = read_u64(&state, 406)?.saturating_add(1);
    write_u64(&mut state, 406, rotations);

    msg!("CRL Validator rotated at slot {} with 5/7 quorum", slot_index);
    Ok(())
}

pub fn process_update_actor_role(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Data: role_kind(1: 0=NGO, 1=BPBD, 2=Vendor) + new_pubkey(32)
    if data.len() < 33 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    let role_kind = data[0];
    let new_pubkey = read_pubkey(data, 1)?;

    let account_iter = &mut accounts.iter();
    let authority = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;

    if !authority.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    let mut state = consortium_info.try_borrow_mut_data()?;
    if state[0] != TAG_CONSORTIUM {
        return Err(ChainReliefError::NotInitialized.into());
    }
    let saved_auth = read_pubkey(&state, 8)?;
    if &saved_auth != authority.key {
        return Err(ChainReliefError::UnauthorizedActor.into());
    }

    let mut ngo = read_pubkey(&state, 278)?;
    let mut bpbd = read_pubkey(&state, 310)?;
    let mut vendor = read_pubkey(&state, 342)?;

    match role_kind {
        0 => ngo = new_pubkey,
        1 => bpbd = new_pubkey,
        2 => vendor = new_pubkey,
        _ => return Err(ChainReliefError::InvalidInstruction.into()),
    }

    if vendor == ngo || vendor == bpbd || is_any_validator(&state, &vendor) {
        return Err(ChainReliefError::ConflictOfInterest.into());
    }

    write_pubkey(&mut state, 278, &ngo);
    write_pubkey(&mut state, 310, &bpbd);
    write_pubkey(&mut state, 342, &vendor);
    Ok(())
}
