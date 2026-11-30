use solana_program::program_error::ProgramError;
use solana_program::pubkey::Pubkey;

pub const TAG_CONSORTIUM: u8 = 1;
pub const TAG_CAMPAIGN: u8 = 2;
pub const TAG_PROPOSAL: u8 = 3;
pub const TAG_PROOF: u8 = 4;
pub const TAG_CLOSURE: u8 = 5;

pub const VALIDATOR_COUNT: usize = 7;
pub const SECTOR_COUNT: usize = 5;
pub const MAX_PER_SECTOR: u8 = 2;
pub const PBFT_QUORUM: u8 = 5;
pub const SECTOR_AUDITOR: u8 = 2;
pub const FREEZE_QUORUM: u8 = 2;

pub const CONSORTIUM_SIZE: usize = 416;
pub const CAMPAIGN_SIZE: usize = 168;
pub const PROPOSAL_SIZE: usize = 256;
pub const PROOF_SIZE: usize = 152;
pub const CLOSURE_SIZE: usize = 192;

pub const STATUS_VOTING: u8 = 0;
pub const STATUS_DISBURSED: u8 = 1;
pub const STATUS_FROZEN_BY_AUDITOR: u8 = 2;
pub const STATUS_DELIVERY_FINALIZED: u8 = 3;

pub const CLOSE_VOTING: u8 = 0;
pub const CLOSE_DONE: u8 = 1;
pub const CLOSE_FROZEN: u8 = 2;

#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChainReliefError {
    InvalidInstruction = 6000,
    InvalidPda = 6001,
    AlreadyInitialized = 6002,
    NotInitialized = 6003,
    InvalidSector = 6004,
    SectorQuotaExceeded = 6005,
    DuplicateValidator = 6006,
    ConflictOfInterest = 6007,
    UnauthorizedActor = 6008,
    InsufficientQuorum = 6009,
    DuplicateApproval = 6010,
    InvalidProposalStatus = 6011,
    InsufficientEscrowFunds = 6012,
    InvalidAmount = 6013,
    ProofHashMismatch = 6014,
    DuplicateAttestation = 6015,
    EmptyHash = 6016,
    CampaignClosed = 6017,
    InvalidCloseDestination = 6018,
    InvalidCloseStatus = 6019,
}

impl From<ChainReliefError> for ProgramError {
    fn from(e: ChainReliefError) -> Self {
        ProgramError::Custom(e as u32)
    }
}

pub fn read_pubkey(buf: &[u8], offset: usize) -> Result<Pubkey, ProgramError> {
    let slice = buf
        .get(offset..offset + 32)
        .ok_or(ChainReliefError::InvalidInstruction)?;
    let arr: [u8; 32] = slice.try_into().map_err(|_| ChainReliefError::InvalidInstruction)?;
    Ok(Pubkey::new_from_array(arr))
}

pub fn write_pubkey(buf: &mut [u8], offset: usize, pk: &Pubkey) {
    buf[offset..offset + 32].copy_from_slice(pk.as_ref());
}

pub fn read_u64(buf: &[u8], offset: usize) -> Result<u64, ProgramError> {
    let slice = buf
        .get(offset..offset + 8)
        .ok_or(ChainReliefError::InvalidInstruction)?;
    let arr: [u8; 8] = slice.try_into().map_err(|_| ChainReliefError::InvalidInstruction)?;
    Ok(u64::from_le_bytes(arr))
}

pub fn write_u64(buf: &mut [u8], offset: usize, val: u64) {
    buf[offset..offset + 8].copy_from_slice(&val.to_le_bytes());
}

pub fn validator_slot_offset(index: usize) -> usize {
    40 + index * 34
}

pub fn find_active_validator_index(consortium_data: &[u8], candidate: &Pubkey) -> Option<usize> {
    for i in 0..VALIDATOR_COUNT {
        let off = validator_slot_offset(i);
        let active = consortium_data[off + 33];
        if active == 1 && &consortium_data[off..off + 32] == candidate.as_ref() {
            return Some(i);
        }
    }
    None
}

pub fn find_active_auditor_index(consortium_data: &[u8], candidate: &Pubkey) -> Option<usize> {
    for i in 0..VALIDATOR_COUNT {
        let off = validator_slot_offset(i);
        let sector = consortium_data[off + 32];
        let active = consortium_data[off + 33];
        if active == 1
            && sector == SECTOR_AUDITOR
            && &consortium_data[off..off + 32] == candidate.as_ref()
        {
            return Some(i);
        }
    }
    None
}

pub fn is_any_validator(consortium_data: &[u8], candidate: &Pubkey) -> bool {
    for i in 0..VALIDATOR_COUNT {
        let off = validator_slot_offset(i);
        if &consortium_data[off..off + 32] == candidate.as_ref() {
            return true;
        }
    }
    false
}
