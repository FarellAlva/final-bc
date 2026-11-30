// Campaign closure: any validator requests it, 5 of 7 validators (not the requester) approve it,
// the BPK auditor can freeze it. At quorum the campaign is deactivated and its leftover SOL
// moves into another active campaign's escrow. Nothing is deleted.
//
// Closure account layout (CLOSURE_SIZE = 192 bytes):
//   0 tag | 1 bump | 2 approval bitmap | 3 approval count | 4 status | 5 requester index
//   8 campaign | 40 requester | 72 destination campaign | 104 reason hash | 136 evidence hash
//   168 amount moved (u64) | 176 last update slot (u64)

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
    find_active_validator_index, read_pubkey, read_u64, write_pubkey, write_u64, ChainReliefError,
    CAMPAIGN_SIZE, CLOSE_DONE, CLOSE_FROZEN, CLOSE_VOTING, CLOSURE_SIZE, TAG_CAMPAIGN,
    TAG_CLOSURE, TAG_CONSORTIUM,
};

/// Checks that `dest` is an active campaign of `consortium`, other than `source`.
fn check_destination(
    program_id: &Pubkey,
    consortium: &Pubkey,
    source: &AccountInfo,
    dest: &AccountInfo,
) -> ProgramResult {
    if dest.key == source.key || dest.owner != program_id {
        return Err(ChainReliefError::InvalidCloseDestination.into());
    }
    let d = dest.try_borrow_data()?;
    if d.len() < CAMPAIGN_SIZE || d[0] != TAG_CAMPAIGN || d[2] != 1 || &read_pubkey(&d, 8)? != consortium {
        return Err(ChainReliefError::InvalidCloseDestination.into());
    }
    Ok(())
}

pub fn process_request_campaign_close(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Data: destination_campaign_id(8) + reason_sha256(32) = 40 bytes
    if data.len() < 40 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    let destination_id = read_u64(data, 0)?;
    if data[8..40] == [0u8; 32] {
        return Err(ChainReliefError::EmptyHash.into());
    }

    let account_iter = &mut accounts.iter();
    let payer = next_account_info(account_iter)?;
    let validator_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let campaign_info = next_account_info(account_iter)?;
    let destination_info = next_account_info(account_iter)?;
    let closure_info = next_account_info(account_iter)?;
    let system_program = next_account_info(account_iter)?;

    if !payer.is_signer || !validator_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id || campaign_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }

    let requester_index = {
        let cons = consortium_info.try_borrow_data()?;
        if cons[0] != TAG_CONSORTIUM {
            return Err(ChainReliefError::NotInitialized.into());
        }
        find_active_validator_index(&cons, validator_signer.key).ok_or(ChainReliefError::UnauthorizedActor)?
    };

    {
        let camp = campaign_info.try_borrow_data()?;
        if camp[0] != TAG_CAMPAIGN || &read_pubkey(&camp, 8)? != consortium_info.key {
            return Err(ChainReliefError::InvalidPda.into());
        }
        if camp[2] != 1 {
            return Err(ChainReliefError::CampaignClosed.into());
        }
    }

    let (expected_dest, _) = Pubkey::find_program_address(
        &[b"campaign", consortium_info.key.as_ref(), &destination_id.to_le_bytes()],
        program_id,
    );
    if destination_info.key != &expected_dest {
        return Err(ChainReliefError::InvalidCloseDestination.into());
    }
    check_destination(program_id, consortium_info.key, campaign_info, destination_info)?;

    let (expected_closure, bump) =
        Pubkey::find_program_address(&[b"closure", campaign_info.key.as_ref()], program_id);
    if closure_info.key != &expected_closure {
        return Err(ChainReliefError::InvalidPda.into());
    }

    if closure_info.data_is_empty() {
        let rent = Rent::get()?;
        invoke_signed(
            &system_instruction::create_account(
                payer.key,
                closure_info.key,
                rent.minimum_balance(CLOSURE_SIZE),
                CLOSURE_SIZE as u64,
                program_id,
            ),
            &[payer.clone(), closure_info.clone(), system_program.clone()],
            &[&[b"closure", campaign_info.key.as_ref(), &[bump]]],
        )?;
    } else {
        // Only a frozen close request may be asked for again.
        if closure_info.owner != program_id {
            return Err(ProgramError::IncorrectProgramId);
        }
        let existing = closure_info.try_borrow_data()?;
        if existing[0] != TAG_CLOSURE || existing[4] != CLOSE_FROZEN {
            return Err(ChainReliefError::InvalidCloseStatus.into());
        }
    }

    let slot = Clock::get()?.slot;
    let mut out = closure_info.try_borrow_mut_data()?;
    out.fill(0);
    out[0] = TAG_CLOSURE;
    out[1] = bump;
    out[4] = CLOSE_VOTING;
    out[5] = requester_index as u8;
    write_pubkey(&mut out, 8, campaign_info.key);
    write_pubkey(&mut out, 40, validator_signer.key);
    write_pubkey(&mut out, 72, destination_info.key);
    out[104..136].copy_from_slice(&data[8..40]);
    write_u64(&mut out, 176, slot);

    msg!("Close requested by validator #{} (destination campaign #{})", requester_index, destination_id);
    Ok(())
}

pub fn process_approve_campaign_close(program_id: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let account_iter = &mut accounts.iter();
    let validator_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let campaign_info = next_account_info(account_iter)?;
    let destination_info = next_account_info(account_iter)?;
    let closure_info = next_account_info(account_iter)?;

    if !validator_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id
        || campaign_info.owner != program_id
        || closure_info.owner != program_id
    {
        return Err(ProgramError::IncorrectProgramId);
    }

    let (quorum, v_idx) = {
        let cons = consortium_info.try_borrow_data()?;
        if cons[0] != TAG_CONSORTIUM {
            return Err(ChainReliefError::NotInitialized.into());
        }
        let idx = find_active_validator_index(&cons, validator_signer.key).ok_or(ChainReliefError::UnauthorizedActor)?;
        (cons[2], idx)
    };
    // The campaign must belong to the consortium whose validators are voting; anyone can
    // create another consortium, so without this a foreign validator could vote here.
    {
        let camp = campaign_info.try_borrow_data()?;
        if camp[0] != TAG_CAMPAIGN || &read_pubkey(&camp, 8)? != consortium_info.key {
            return Err(ChainReliefError::InvalidPda.into());
        }
    }

    let mut closure = closure_info.try_borrow_mut_data()?;
    if closure[0] != TAG_CLOSURE {
        return Err(ChainReliefError::NotInitialized.into());
    }
    if &read_pubkey(&closure, 8)? != campaign_info.key || &read_pubkey(&closure, 72)? != destination_info.key {
        return Err(ChainReliefError::InvalidPda.into());
    }
    if closure[4] != CLOSE_VOTING {
        return Err(ChainReliefError::InvalidCloseStatus.into());
    }
    // Separation of duties: the validator that asked to close cannot approve it.
    if &read_pubkey(&closure, 40)? == validator_signer.key {
        return Err(ChainReliefError::ConflictOfInterest.into());
    }
    let bit = 1u8 << v_idx;
    if closure[2] & bit != 0 {
        return Err(ChainReliefError::DuplicateApproval.into());
    }

    closure[2] |= bit;
    closure[3] = closure[2].count_ones() as u8;
    let approvals = closure[3];
    write_u64(&mut closure, 176, Clock::get()?.slot);
    msg!("Validator #{} approved campaign close ({}/{})", v_idx, approvals, quorum);

    if approvals < quorum {
        return Ok(());
    }

    // Quorum reached: re-check both campaigns, then effects, then the lamport move.
    check_destination(program_id, consortium_info.key, campaign_info, destination_info)?;
    let min_rent = Rent::get()?.minimum_balance(CAMPAIGN_SIZE);
    let source_lamports = campaign_info.lamports();
    let amount = source_lamports.saturating_sub(min_rent);
    {
        let mut camp = campaign_info.try_borrow_mut_data()?;
        if camp[0] != TAG_CAMPAIGN || camp[2] != 1 {
            return Err(ChainReliefError::CampaignClosed.into());
        }
        camp[2] = 0;
    }
    write_u64(&mut closure, 168, amount);
    closure[4] = CLOSE_DONE;
    drop(closure);

    **campaign_info.try_borrow_mut_lamports()? = source_lamports
        .checked_sub(amount)
        .ok_or(ChainReliefError::InsufficientEscrowFunds)?;
    **destination_info.try_borrow_mut_lamports()? = destination_info
        .lamports()
        .checked_add(amount)
        .ok_or(ChainReliefError::InvalidAmount)?;

    msg!("Quorum reached: campaign closed, {} lamports moved to destination escrow", amount);
    Ok(())
}

pub fn process_freeze_campaign_close(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    // Data: evidence_sha256(32)
    if data.len() < 32 {
        return Err(ChainReliefError::InvalidInstruction.into());
    }
    if data[0..32] == [0u8; 32] {
        return Err(ChainReliefError::EmptyHash.into());
    }

    let account_iter = &mut accounts.iter();
    let auditor_signer = next_account_info(account_iter)?;
    let consortium_info = next_account_info(account_iter)?;
    let campaign_info = next_account_info(account_iter)?;
    let closure_info = next_account_info(account_iter)?;

    if !auditor_signer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if consortium_info.owner != program_id || campaign_info.owner != program_id || closure_info.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }
    {
        let camp = campaign_info.try_borrow_data()?;
        if camp[0] != TAG_CAMPAIGN || &read_pubkey(&camp, 8)? != consortium_info.key {
            return Err(ChainReliefError::InvalidPda.into());
        }
    }

    {
        let cons = consortium_info.try_borrow_data()?;
        if cons[0] != TAG_CONSORTIUM {
            return Err(ChainReliefError::NotInitialized.into());
        }
        let expected_auditor = read_pubkey(&cons, 374)?;
        if auditor_signer.key != &expected_auditor
            || find_active_validator_index(&cons, auditor_signer.key).is_none()
        {
            return Err(ChainReliefError::UnauthorizedActor.into());
        }
    }

    let mut closure = closure_info.try_borrow_mut_data()?;
    if closure[0] != TAG_CLOSURE {
        return Err(ChainReliefError::NotInitialized.into());
    }
    if &read_pubkey(&closure, 8)? != campaign_info.key {
        return Err(ChainReliefError::InvalidPda.into());
    }
    if closure[4] != CLOSE_VOTING {
        return Err(ChainReliefError::InvalidCloseStatus.into());
    }
    closure[4] = CLOSE_FROZEN;
    closure[136..168].copy_from_slice(&data[0..32]);
    write_u64(&mut closure, 176, Clock::get()?.slot);

    msg!("BPK auditor froze the campaign close request");
    Ok(())
}
