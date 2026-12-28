-- The Nuzlocke Tracker's reader for Pokemon games in DeSmuME.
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
        -- The story numbers ("vars"), two bytes each, just before the flags. A few gifts are recorded only here (the Poke Balls on Route 202).
        vars = {0xDAC, 576},
        -- The rival's name, as the player typed it (8 characters of 2 bytes). Found in PKHeX's SAV4Pt.
        rival = {0x27E8, 16},
        -- Where the player is: the game's Location struct (map number, warp, x, z, facing: five 4-byte numbers). The map
        -- number is kept up to date on every map change; x and z only when the game leaves the field (a battle, a menu).
        -- From pokeplatinum (FieldOverworldState.player) and PKHeX SAV4Pt; checked against a real save's dumps.
        location = {0x1280, 20},
        -- The bag: its eight pockets one after another (items, key items, TMs and HMs, mail, medicine, berries, balls, battle items), each slot an item number
        -- and a count of two bytes each. From PKHeX's SAV4Pt; checked against dumps of a real run (Journal, Town Map, TM27, Potions and Poke Balls where they should be).
        bag = {0x630, 0x770},
        -- Where the player is RIGHT NOW (every step), by following pointers from the same fixed address as the save:
        -- save pointer -> +0x1C FieldSystem -> +0x3C PlayerAvatar -> +0x30 the player's MapObject (x at +0x64, z at +0x6C,
        -- facing at +0x28); the map number is the first number of the Location the FieldSystem points to (+0x1C).
        -- From pokeplatinum (SaveData, FieldSystem, PlayerAvatar, MapObject); watched stay valid through doors and maps.
        position = {field_system = 0x1C, location = 0x1C, avatar = 0x3C, map_object = 0x30, x = 0x64, z = 0x6C, facing = 0x28},
    },
}

local script_path = debug.getinfo(1, "S").source
local script_dir = script_path:match("^@(.*[/\\])") or ""
local OUTPUT_PATH = script_dir .. "snapshot.json"
local TEMP_PATH = OUTPUT_PATH .. ".tmp"

-- The player's position is sampled twice a second and written to its own tiny file, only when it changed (and every few
-- seconds when it has not, so the website knows the game is still running). The big snapshot is never touched for it.
local POSITION_PATH = script_dir .. "position.json"
local POSITION_TEMP = POSITION_PATH .. ".tmp"
local SECONDS_BETWEEN_POSITIONS = 0.5
local SECONDS_BETWEEN_SAME_POSITIONS = 4
local active_game -- the entry of GAMES for the game being read, once a snapshot has recognised it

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
        active_game = nil
        return nil, header .. ',"state":"wrong_game"}', "unsupported game " .. game_code
    end
    active_game = game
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
        game.location and (',"location":"' .. read_hex(save + game.location[1], game.location[2]) .. '"') or "",
        game.bag and (',"bag":"' .. read_hex(save + game.bag[1], game.bag[2]) .. '"') or "",
        game.vars and (',"vars":"' .. read_hex(save + game.vars[1], game.vars[2]) .. '"') or "",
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

local last_position_at, last_position_text
local last_position_written_at = 0

local function pointer_ok(value)
    return value >= 0x02000000 and value < 0x02400000
end

-- The player's position as a line of JSON, or nil while it cannot be read (a title screen, no save loaded). A handful of
-- memory reads: following the pointers from the save to the player's map object (see GAMES).
local function read_position(game)
    local spec = game.position
    local save_pointer = memory.readdword(game.base_pointer)
    if not pointer_ok(save_pointer) then return nil end
    local field_system = memory.readdword(save_pointer + spec.field_system)
    if not pointer_ok(field_system) then return nil end
    local avatar = memory.readdword(field_system + spec.avatar)
    if not pointer_ok(avatar) then return nil end
    local map_object = memory.readdword(avatar + spec.map_object)
    local location = memory.readdword(field_system + spec.location)
    if not pointer_ok(map_object) or not pointer_ok(location) then return nil end
    return string.format('{"map":%d,"x":%d,"z":%d,"facing":%d}', memory.readdword(location),
        memory.readdword(map_object + spec.x), memory.readdword(map_object + spec.z), memory.readdword(map_object + spec.facing))
end

-- Runs from the frame callback like the snapshot, and costs the same kind of nothing: a clock comparison on almost every
-- frame, and a few reads twice a second.
local function sample_position()
    local game = active_game
    if not game or not game.position then return end
    local now = os.clock()
    if last_position_at and now - last_position_at < SECONDS_BETWEEN_POSITIONS then return end
    last_position_at = now
    local text = read_position(game)
    if not text then return end
    if text == last_position_text and now - last_position_written_at < SECONDS_BETWEEN_SAME_POSITIONS then return end
    local file = io.open(POSITION_TEMP, "w")
    if not file then return end
    file:write(text)
    file:close()
    os.remove(POSITION_PATH)
    if os.rename(POSITION_TEMP, POSITION_PATH) then
        last_position_text, last_position_written_at = text, now
    end
end

-- Runs after every emulated frame. DeSmuME calls it itself, so the emulator keeps control of
-- its own frame loop (and its speed-up button). Almost every call only compares the clock.
local function on_frame()
    pcall(sample_position)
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
