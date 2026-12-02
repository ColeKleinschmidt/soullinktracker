-- Soul link tracker reader for Pokemon Platinum (US) in DeSmuME.
--
-- This script only reads memory. It copies the raw party and PC bytes to
-- snapshot.json in its own folder; the tracker website does all decoding.

local EXPECTED_GAME_CODE = "CPUE"
-- Real time, so fast-forwarding does not cause extra reads. os.clock() measures
-- elapsed time on Windows, which is what this DeSmuME script targets.
local SECONDS_BETWEEN_SNAPSHOTS = 3

local GAME_CODE_ADDRESS = 0x023FFE0C -- copy of the ROM header in RAM
local BASE_POINTER_ADDRESS = 0x02101D2C
local SAVE_FROM_POINTER = 0xCFF4 -- start of the save data held in RAM

-- Offsets from the start of the save data.
local TRAINER_OFFSET, TRAINER_BYTES = 0x68, 0x20
local PARTY_HEADER_OFFSET, PARTY_HEADER_BYTES = 0x98, 8
local PARTY_OFFSET, PARTY_BYTES = 0xA0, 6 * 236
local PC_OFFSET, PC_BYTES = 0xCF30, 18 * 30 * 136
-- The game's event flags. A trainer's "defeated" flag is flag 1360 plus their number in
-- the game's trainer list (928 trainers), so 2288 flags, one bit each. Found by comparing
-- the save before and after fights (see save_dump.lua).
local FLAGS_OFFSET, FLAGS_BYTES = 0xFEC, 286

local script_path = debug.getinfo(1, "S").source
local script_dir = script_path:match("^@(.*[/\\])") or ""
local OUTPUT_PATH = script_dir .. "snapshot.json"
local TEMP_PATH = OUTPUT_PATH .. ".tmp"

local HEX = {}
for value = 0, 255 do
    HEX[value] = string.format("%02x", value)
end

local function read_hex(address, length)
    local bytes = memory.readbyterange(address, length)
    local parts = {}
    for i = 1, length do
        parts[i] = HEX[bytes[i] or 0]
    end
    return table.concat(parts)
end

local function read_game_code()
    local characters = {}
    for i = 0, 3 do
        local byte = memory.readbyte(GAME_CODE_ADDRESS + i)
        -- Keep only letters and digits so the JSON stays valid.
        local character = string.char(byte)
        characters[#characters + 1] = character:match("%w") or "?"
    end
    return table.concat(characters)
end

local function build_snapshot(sequence)
    local game_code = read_game_code()
    local header = string.format('{"format":1,"sequence":%d,"game_code":"%s"', sequence, game_code)

    if game_code ~= EXPECTED_GAME_CODE then
        return header .. ',"state":"wrong_game"}', "unsupported game " .. game_code
    end

    local pointer = memory.readdword(BASE_POINTER_ADDRESS)
    if pointer < 0x02000000 or pointer >= 0x02400000 - (SAVE_FROM_POINTER + PC_OFFSET + PC_BYTES) then
        return header .. ',"state":"no_save"}', "waiting for a save to load"
    end
    local save = pointer + SAVE_FROM_POINTER
    if memory.readdword(save + PARTY_HEADER_OFFSET) ~= 6 then
        return header .. ',"state":"no_save"}', "waiting for a save to load"
    end

    local fields = {
        header,
        ',"state":"ok"',
        ',"trainer":"', read_hex(save + TRAINER_OFFSET, TRAINER_BYTES), '"',
        ',"party_header":"', read_hex(save + PARTY_HEADER_OFFSET, PARTY_HEADER_BYTES), '"',
        ',"trainer_flags":"', read_hex(save + FLAGS_OFFSET, FLAGS_BYTES), '"',
        ',"party":"', read_hex(save + PARTY_OFFSET, PARTY_BYTES), '"',
        ',"pc":"', read_hex(save + PC_OFFSET, PC_BYTES), '"}',
    }
    return table.concat(fields), "sending party and PC data"
end

-- Write to a temporary file first so the tracker never reads half a snapshot.
local function write_snapshot(contents)
    local file, problem = io.open(TEMP_PATH, "w")
    if not file then
        return false, "cannot write " .. tostring(problem)
    end
    file:write(contents)
    file:close()
    os.remove(OUTPUT_PATH)
    local renamed = os.rename(TEMP_PATH, OUTPUT_PATH)
    if not renamed then
        return false, "snapshot file is busy, retrying"
    end
    return true
end

print("Soul link reader started. Writing to " .. OUTPUT_PATH)

local sequence = 0
local last_snapshot_at -- nil takes the first snapshot immediately
local last_message

local function report(message)
    if message ~= last_message then
        print("Soul link reader: " .. message)
        last_message = message
    end
end

local function take_snapshot()
    sequence = sequence + 1
    local contents, description = build_snapshot(sequence)
    local written, problem = write_snapshot(contents)
    report(written and description or problem)
end

while true do
    local now = os.clock()
    if not last_snapshot_at or now - last_snapshot_at >= SECONDS_BETWEEN_SNAPSHOTS then
        last_snapshot_at = now
        local ok, problem = pcall(take_snapshot)
        if not ok then
            report("error: " .. tostring(problem))
        end
    end
    emu.frameadvance()
end
