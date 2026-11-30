// Module 2 (Mickhael Niklas - 2310101003):
// Disaster Campaign Escrow, Donations, Procurement Proposal, Separation of Duties,
// Automatic 5/7 PBFT Quorum Release, and Real-Time BPK Auditor Dispute Freeze.

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint::ProgramResult,
    msg,
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    sysvar::Sysvar,
};

use crate::state::{
    find_active_auditor_index, find_active_validator_index, is_any_validator, read_pubkey,
    read_u64, write_pubkey, write_u64, ChainReliefError, CAMPAIGN_SIZE, FREEZE_QUORUM,
    PROPOSAL_SIZE, STATUS_DISBURSED, STATUS_FROZEN_BY_AUDITOR, STATUS_VOTING, TAG_CAMPAIGN,
    TAG_CONSORTIUM, TAG_PROPOSAL,
};

pub fn process_create_campaign(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Data: campaign_id(8) + target_lamports(8) + title(48) + location(32) = 96 bytes
    if data.len() < 96 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    let campaign_id = read_u64(data, 0)?;
    let target_lamports = read_u64(data, 8)?;
    if target_lamports == 0 {
        return Err(ChainReliefError::InvalidAmount.into());
    }

    let account_iter = &mut accounts.iter();
    let payer = next_account_info(account_iter)?;
    let validator_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let campaign_info = next_account_info(account_iter)?;
    let system_program = next_account_info(account_iter)?;

    if !payer.is_signer || !validator_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    let c_data = consortium_info.try_borrow_data()?;
    if c_data[0] != TAG_CONSORTIUM {
        return Err(ChainReliefError::NotInitialized.into());
    }
    if find_active_validator_index(&c_data, validator_signer.key).is_none() {
        return Err(ChainReliefError::UnauthorizedActor.into());
    }

    let id_bytes = campaign_id.to_le_bytes();
    let (expected_pda, bump) = Pubkey::find_program_address(
        &[b"campaign", consortium_info.key.as_ref(), &id_bytes],
        program_id,
    );
    if campaign_info.key != &expected_pda {
        return Err(ChainReliefError::InvalidPda.into());
    }
    if !campaign_info.data_is_empty() {
        return Err(ChainReliefError::AlreadyInitialized.into());
    }

    let rent = Rent::get()?;
    let lamports = rent.minimum_balance(CAMPAIGN_SIZE);
    invoke_signed(
        &system_instruction::create_account(
            payer.key,
            campaign_info.key,
            lamports,
            CAMPAIGN_SIZE as u64,
            program_id,
        ),
        &[payer.clone(), campaign_info.clone(), system_program.clone()],
        &[&[b"campaign", consortium_info.key.as_ref(), &id_bytes, &[bump]]],
    )?;

    let mut out = campaign_info.try_borrow_mut_data()?;
    out[0] = TAG_CAMPAIGN;
    out[1] = bump;
    out[2] = 1; // active
    write_pubkey(&mut out, 8, consortium_info.key);
    write_u64(&mut out, 40, campaign_id);
    out[48..96].copy_from_slice(&data[16..64]);
    out[96..128].copy_from_slice(&data[64..96]);
    write_u64(&mut out, 128, target_lamports);
    write_u64(&mut out, 136, 0);
    write_u64(&mut out, 144, 0);
    write_u64(&mut out, 152, 0);
    write_u64(&mut out, 160, 0);

    msg!("Disaster Campaign #{} created", campaign_id);
    Ok(())
}

pub fn process_donate(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Data: amount_lamports(8) + donor_note_hash(32) = 40 bytes
    if data.len() < 40 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    let amount = read_u64(data, 0)?;
    if amount == 0 {
        return Err(ChainReliefError::InvalidAmount.into());
    }

    let account_iter = &mut accounts.iter();
    let donor = next_account_info(account_iter)?;
    let campaign_info = next_account_info(account_iter)?;
    let system_program = next_account_info(account_iter)?;

    if !donor.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if campaign_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    {
        let c_data = campaign_info.try_borrow_data()?;
        if c_data[0] != TAG_CAMPAIGN || c_data[2] != 1 {
            return Err(ChainReliefError::NotInitialized.into());
        }
    }

    invoke(
        &system_instruction::transfer(donor.key, campaign_info.key, amount),
        &[donor.clone(), campaign_info.clone(), system_program.clone()],
    )?;

    let mut c_data = campaign_info.try_borrow_mut_data()?;
    let total_donated = read_u64(&c_data, 136)?
        .checked_add(amount)
        .ok_or(ChainReliefError::InvalidAmount)?;
    let donation_count = read_u64(&c_data, 152)?.saturating_add(1);
    write_u64(&mut c_data, 136, total_donated);
    write_u64(&mut c_data, 152, donation_count);

    msg!("Donation received into Campaign Escrow: {} lamports", amount);
    Ok(())
}

pub fn process_create_proposal(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Data: proposal_id(8) + amount_lamports(8) + description(64) + manifest_sha256(32) = 112 bytes
    if data.len() < 112 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    let proposal_id = read_u64(data, 0)?;
    let amount = read_u64(data, 8)?;
    if amount == 0 {
        return Err(ChainReliefError::InvalidAmount.into());
    }
    if data[80..112] == [0u8; 32] {
        return Err(ChainReliefError::EmptyHash.into());
    }

    let account_iter = &mut accounts.iter();
    let payer = next_account_info(account_iter)?;
    let ngo_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let campaign_info = next_account_info(account_iter)?;
    let vendor_info = next_account_info(account_iter)?;
    let proposal_info = next_account_info(account_iter)?;
    let system_program = next_account_info(account_iter)?;

    if !payer.is_signer || !ngo_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id || campaign_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    let cons_data = consortium_info.try_borrow_data()?;
    if cons_data[0] != TAG_CONSORTIUM {
        return Err(ChainReliefError::NotInitialized.into());
    }
    let expected_ngo = read_pubkey(&cons_data, 278)?;
    let expected_vendor = read_pubkey(&cons_data, 342)?;
    if ngo_signer.key != &expected_ngo || vendor_info.key != &expected_vendor {
        return Err(ChainReliefError::UnauthorizedActor.into());
    }
    // Separation of Duties & Anti-Conflict-of-Interest
    if ngo_signer.key == vendor_info.key || is_any_validator(&cons_data, vendor_info.key) {
        return Err(ChainReliefError::ConflictOfInterest.into());
    }

    let rent = Rent::get()?;
    {
        let camp_data = campaign_info.try_borrow_data()?;
        if camp_data[0] != TAG_CAMPAIGN || camp_data[2] != 1 {
            return Err(ChainReliefError::NotInitialized.into());
        }
        let camp_cons = read_pubkey(&camp_data, 8)?;
        if &camp_cons != consortium_info.key {
            return Err(ChainReliefError::InvalidPda.into());
        }
        let min_rent = rent.minimum_balance(CAMPAIGN_SIZE);
        let available = campaign_info.lamports().saturating_sub(min_rent);
        if amount > available {
            return Err(ChainReliefError::InsufficientEscrowFunds.into());
        }
    }

    let id_bytes = proposal_id.to_le_bytes();
    let (expected_pda, bump) = Pubkey::find_program_address(
        &[b"proposal", campaign_info.key.as_ref(), &id_bytes],
        program_id,
    );
    if proposal_info.key != &expected_pda {
        return Err(ChainReliefError::InvalidPda.into());
    }
    if !proposal_info.data_is_empty() {
        return Err(ChainReliefError::AlreadyInitialized.into());
    }

    let prop_lamports = rent.minimum_balance(PROPOSAL_SIZE);
    invoke_signed(
        &system_instruction::create_account(
            payer.key,
            proposal_info.key,
            prop_lamports,
            PROPOSAL_SIZE as u64,
            program_id,
        ),
        &[payer.clone(), proposal_info.clone(), system_program.clone()],
        &[&[b"proposal", campaign_info.key.as_ref(), &id_bytes, &[bump]]],
    )?;

    let slot = Clock::get()?.slot;
    let mut out = proposal_info.try_borrow_mut_data()?;
    out[0] = TAG_PROPOSAL;
    out[1] = bump;
    out[2] = 0; // approvals_bitmap
    out[3] = 0; // approval_count
    out[4] = STATUS_VOTING;
    out[5] = 0; // freeze_votes_bitmap
    out[6] = 0; // freeze_vote_count
    write_pubkey(&mut out, 8, campaign_info.key);
    write_u64(&mut out, 40, proposal_id);
    write_pubkey(&mut out, 48, ngo_signer.key);
    write_pubkey(&mut out, 80, vendor_info.key);
    write_u64(&mut out, 112, amount);
    out[120..184].copy_from_slice(&data[16..80]);
    out[184..216].copy_from_slice(&data[80..112]);
    write_u64(&mut out, 248, slot);

    let mut camp_mut = campaign_info.try_borrow_mut_data()?;
    let next_count = read_u64(&camp_mut, 160)?.saturating_add(1);
    write_u64(&mut camp_mut, 160, next_count);

    msg!("Procurement Proposal #{} submitted for {} lamports", proposal_id, amount);
    Ok(())
}

pub fn process_approve_proposal(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
) -> ProgramResult {
    let account_iter = &mut accounts.iter();
    let validator_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let campaign_info = next_account_info(account_iter)?;
    let proposal_info = next_account_info(account_iter)?;
    let vendor_info = next_account_info(account_iter)?;

    if !validator_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id
        || campaign_info.owner != program_id
        || proposal_info.owner != program_id
    {
        return Err(ProgramError::IncorrectProgramId);
    }

    let cons_data = consortium_info.try_borrow_data()?;
    if cons_data[0] != TAG_CONSORTIUM {
        return Err(ChainReliefError::NotInitialized.into());
    }
    let quorum = cons_data[2];
    let v_idx = find_active_validator_index(&cons_data, validator_signer.key)
        .ok_or(ChainReliefError::UnauthorizedActor)?;

    let mut prop_data = proposal_info.try_borrow_mut_data()?;
    if prop_data[0] != TAG_PROPOSAL {
        return Err(ChainReliefError::NotInitialized.into());
    }
    if prop_data[4] != STATUS_VOTING {
        return Err(ChainReliefError::InvalidProposalStatus.into());
    }

    let prop_campaign = read_pubkey(&prop_data, 8)?;
    let proposer = read_pubkey(&prop_data, 48)?;
    let vendor = read_pubkey(&prop_data, 80)?;
    let amount = read_u64(&prop_data, 112)?;

    if &prop_campaign != campaign_info.key || vendor_info.key != &vendor {
        return Err(ChainReliefError::InvalidPda.into());
    }
    // Separation of Duties: Validator cannot be Proposer or Vendor
    if validator_signer.key == &proposer || validator_signer.key == &vendor {
        return Err(ChainReliefError::ConflictOfInterest.into());
    }

    let mut camp_data = campaign_info.try_borrow_mut_data()?;
    if camp_data[0] != TAG_CAMPAIGN {
        return Err(ChainReliefError::NotInitialized.into());
    }
    let camp_cons = read_pubkey(&camp_data, 8)?;
    if &camp_cons != consortium_info.key {
        return Err(ChainReliefError::InvalidPda.into());
    }

    if camp_data[2] != 1 {
        return Err(ChainReliefError::CampaignClosed.into());
    }

    let bit = 1u8 << v_idx;
    if (prop_data[2] & bit) != 0 {
        return Err(ChainReliefError::DuplicateApproval.into());
    }

    prop_data[2] |= bit;
    prop_data[3] = prop_data[2].count_ones() as u8;
    let approvals = prop_data[3];
    let slot = Clock::get()?.slot;
    write_u64(&mut prop_data, 248, slot);

    msg!("Validator #{} approved proposal ({}/{})", v_idx, approvals, quorum);

    // Auto-disburse from Campaign Escrow PDA when 5/7 PBFT Quorum is reached
    if approvals >= quorum {
        let rent = Rent::get()?;
        let min_rent = rent.minimum_balance(CAMPAIGN_SIZE);
        let current_lamports = campaign_info.lamports();
        if current_lamports.saturating_sub(min_rent) < amount {
            return Err(ChainReliefError::InsufficientEscrowFunds.into());
        }

        // Checks-Effects-Interactions: update state before lamport mutation
        prop_data[4] = STATUS_DISBURSED;
        let total_disbursed = read_u64(&camp_mut_ref(&mut camp_data), 144)?
            .checked_add(amount)
            .ok_or(ChainReliefError::InvalidAmount)?;
        write_u64(&mut camp_data, 144, total_disbursed);

        **campaign_info.try_borrow_mut_lamports()? = current_lamports
            .checked_sub(amount)
            .ok_or(ChainReliefError::InsufficientEscrowFunds)?;
        **vendor_info.try_borrow_mut_lamports()? = vendor_info
            .lamports()
            .checked_add(amount)
            .ok_or(ChainReliefError::InvalidAmount)?;

        msg!("Quorum 5/7 reached! Auto-disbursed {} lamports to verified vendor", amount);
    }

    Ok(())
}

fn camp_mut_ref<'a>(d: &'a mut [u8]) -> &'a [u8] {
    d
}

pub fn process_flag_dispute(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Real-time Auditor intervention: requires both (2/2) active Sector-2 auditors to freeze a proposal
    if data.len() < 32 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    if data[0..32] == [0u8; 32] {
        return Err(ChainReliefError::EmptyHash.into());
    }

    let account_iter = &mut accounts.iter();
    let auditor_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let proposal_info = next_account_info(account_iter)?;

    if !auditor_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id || proposal_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    let cons_data = consortium_info.try_borrow_data()?;
    if cons_data[0] != TAG_CONSORTIUM {
        return Err(ChainReliefError::NotInitialized.into());
    }
    let v_idx = find_active_auditor_index(&cons_data, auditor_signer.key)
        .ok_or(ChainReliefError::UnauthorizedActor)?;

    let mut prop_data = proposal_info.try_borrow_mut_data()?;
    if prop_data[0] != TAG_PROPOSAL {
        return Err(ChainReliefError::NotInitialized.into());
    }
    if prop_data[4] != STATUS_VOTING {
        return Err(ChainReliefError::InvalidProposalStatus.into());
    }

    let bit = 1u8 << v_idx;
    if (prop_data[5] & bit) != 0 {
        return Err(ChainReliefError::DuplicateApproval.into());
    }

    prop_data[5] |= bit;
    prop_data[6] = prop_data[5].count_ones() as u8;
    let freeze_votes = prop_data[6];
    prop_data[216..248].copy_from_slice(&data[0..32]);
    write_u64(&mut prop_data, 248, Clock::get()?.slot);

    if freeze_votes >= FREEZE_QUORUM {
        prop_data[4] = STATUS_FROZEN_BY_AUDITOR;
        msg!(
            "Auditor #{} voted to freeze ({}/{}) -> proposal FROZEN!",
            v_idx,
            freeze_votes,
            FREEZE_QUORUM
        );
    } else {
        msg!(
            "Auditor #{} voted to freeze proposal ({}/{})",
            v_idx,
            freeze_votes,
            FREEZE_QUORUM
        );
    }

    Ok(())
}
