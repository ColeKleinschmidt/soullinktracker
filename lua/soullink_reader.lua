-- Soul link tracker reader for Pokemon games in DeSmuME.
--
-- This script only reads memory. It copies the raw party and PC bytes to
-- snapshot.json in its own folder; the tracker website does all decoding.

-- Real time, so fast-forwarding does not cause extra reads. os.clock() measures
-- elapsed time on Windows, which is what this DeSmuME script targets.
local SECONDS_BETWEEN_SNAPSHOTS = 1
-- The PC is most of the bytes and changes rarely, so it is read in full only when the party has changed or every
-- few snapshots; in between, the copy from last time is sent again. That keeps a snapshot a second cheap.
local PC_EVERY_SNAPSHOTS = 3

local GAME_CODE_ADDRESS = 0x023FFE0C -- copy of the ROM header in RAM

-- Where each game keeps its save data in memory, by the game code in its header. To support
-- another game, add an entry here (and teach tracker/ to decode it).
local GAMES = {
    CPUE = { -- Pokemon Platinum (US)
        base_pointer = 0x02101D2C,
        save_from_pointer = 0xCFF4, -- start of the save data held in RAM
        -- Offsets from the start of the save data.
        trainer = {0x68, 0x20},
        party_header = {0x98, 8},
        party = {0xA0, 6 * 236},
        pc = {0xCF30, 18 * 30 * 136},
        -- The game's event flags. A trainer's "defeated" flag is flag 1360 plus their number in
        -- the game's trainer list (928 trainers), so 2288 flags, one bit each. Found by comparing
        -- the save before and after fights (see save_dump.lua).
        flags = {0xFEC, 286},
        -- The rival's name, as the player typed it (8 characters of 2 bytes). Found in PKHeX's SAV4Pt.
        rival = {0x27E8, 16},
    },
}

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

-- The PC is big (18 boxes of 30 Pokemon), so it is read one box per frame instead of all
-- at once. Doing it all in one frame is a long stall on the emulator's thread.
local BOX_BYTES = 30 * 136
local BOXES = 18

-- The last full copy of the PC (as hex), the save it came from, the party it was read with, and how many snapshots ago.
local pc_copy, pc_pointer, pc_party, pc_age

-- Returns a list of steps; each step is a function that does a small piece of the work.
-- The last step returns the finished snapshot text and a description.
local function start_snapshot(sequence)
    local game_code = read_game_code()
    local header = string.format('{"format":1,"sequence":%d,"game_code":"%s"', sequence, game_code)

    local game = GAMES[game_code]
    if not game then
        return nil, header .. ',"state":"wrong_game"}', "unsupported game " .. game_code
    end
    local pc_offset, pc_bytes = game.pc[1], game.pc[2]

    local pointer = memory.readdword(game.base_pointer)
    if pointer < 0x02000000 or pointer >= 0x02400000 - (game.save_from_pointer + pc_offset + pc_bytes) then
        return nil, header .. ',"state":"no_save"}', "waiting for a save to load"
    end
    local save = pointer + game.save_from_pointer
    if memory.readdword(save + game.party_header[1]) ~= 6 then
        return nil, header .. ',"state":"no_save"}', "waiting for a save to load"
    end

    local party = read_hex(save + game.party[1], game.party[2])
    local fields = {
        header,
        ',"state":"ok"',
        ',"trainer":"', read_hex(save + game.trainer[1], game.trainer[2]), '"',
        ',"party_header":"', read_hex(save + game.party_header[1], game.party_header[2]), '"',
        ',"trainer_flags":"', read_hex(save + game.flags[1], game.flags[2]), '"',
        ',"party":"', party, '"',
        game.rival and (',"rival":"' .. read_hex(save + game.rival[1], game.rival[2]) .. '"') or "",
        ',"pc":"',
    }
    -- Nothing in the party changed and the last full copy of the PC is recent: send that copy again.
    if pc_copy and pc_pointer == pointer and pc_party == party and pc_age < PC_EVERY_SNAPSHOTS then
        pc_age = pc_age + 1
        return {function()
            if memory.readdword(game.base_pointer) ~= pointer then
                pc_copy = nil
                return false
            end
            fields[#fields + 1] = pc_copy
            fields[#fields + 1] = '"}'
            return true, table.concat(fields), "sending party and PC data"
        end}
    end
    local boxes = {}
    local steps = {}
    for box = 0, BOXES - 1 do
        steps[#steps + 1] = function()
            -- The save moved (a different save was loaded): start over rather than mix two saves.
            if memory.readdword(game.base_pointer) ~= pointer then
                return false
            end
            boxes[#boxes + 1] = read_hex(save + pc_offset + box * BOX_BYTES, BOX_BYTES)
        end
    end
    steps[#steps + 1] = function()
        pc_copy, pc_pointer, pc_party, pc_age = table.concat(boxes), pointer, party, 1
        fields[#fields + 1] = pc_copy
        fields[#fields + 1] = '"}'
        return true, table.concat(fields), "sending party and PC data"
    end
    return steps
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

local function finish(contents, description)
    local written, problem = write_snapshot(contents)
    report(written and description or problem)
end

local steps, next_step

-- Runs after every emulated frame. DeSmuME calls it itself, so the emulator keeps control of
-- its own frame loop (and its speed-up button). Almost every call only compares the clock.
local function on_frame()
    if not steps then
        local now = os.clock()
        if last_snapshot_at and now - last_snapshot_at < SECONDS_BETWEEN_SNAPSHOTS then
            return
        end
        last_snapshot_at = now
        sequence = sequence + 1
        local started, contents, description = start_snapshot(sequence)
        if not started then
            finish(contents, description)
            return
        end
        steps, next_step = started, 1
        return
    end
    local step = steps[next_step]
    local done, contents, description = step()
    if done == false then
        steps = nil -- try again at the next interval
    elseif done then
        steps = nil
        finish(contents, description)
    else
        next_step = next_step + 1
    end
end

emu.registerafter(function()
    local ok, problem = pcall(on_frame)
    if not ok then
        steps = nil
        report("error: " .. tostring(problem))
    end
end)
