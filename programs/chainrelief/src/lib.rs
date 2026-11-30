#![allow(unexpected_cfgs, deprecated)]

pub mod closure;
pub mod escrow;
pub mod governance;
pub mod proof;
pub mod state;

use solana_program::{
    account_info::AccountInfo, entrypoint, entrypoint::ProgramResult, pubkey::Pubkey,
};
use state::ChainReliefError;

entrypoint!(process_instruction);

pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    let (&opcode, payload) = instruction_data
        .split_first()
        .ok_or(ChainReliefError::InvalidInstruction)?;

    match opcode {
        0 => governance::process_initialize_consortium(program_id, accounts, payload),
        1 => governance::process_rotate_validator(program_id, accounts, payload),
        2 => governance::process_update_actor_role(program_id, accounts, payload),
        3 => escrow::process_create_campaign(program_id, accounts, payload),
        4 => escrow::process_donate(program_id, accounts, payload),
        5 => escrow::process_create_proposal(program_id, accounts, payload),
        6 => escrow::process_approve_proposal(program_id, accounts),
        7 => escrow::process_flag_dispute(program_id, accounts, payload),
        8 => proof::process_submit_or_attest_proof(program_id, accounts, payload),
        9 => closure::process_request_campaign_close(program_id, accounts, payload),
        10 => closure::process_approve_campaign_close(program_id, accounts),
        11 => closure::process_freeze_campaign_close(program_id, accounts, payload),
        _ => Err(ChainReliefError::InvalidInstruction.into()),
    }
}
