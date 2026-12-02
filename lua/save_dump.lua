-- Developer tool: saves a copy of the game's save data in memory, to find where
-- the game keeps things such as defeated trainers and badges.
--
-- It does nothing until you ask. To ask, either press P in the game window, or
-- run  py tools/request_dump.py before-roark  (which creates a text file called
-- dump.txt in this folder; what it holds becomes the name of the dump).
-- DeSmuME uses F1 to F10 for save states, so those keys are not used here.
-- Each dump is saved to the "dumps" folder next to this script as <name>.bin.
--
-- Typical use, to find a trainer's flag:
--   1. Load your save, stand next to a trainer you have not fought.
--   2. Take a dump called "before".
--   3. Beat the trainer, wait until you can move, take a dump called "after".
--   4. py tools/diff_save_dumps.py dumps/before.bin dumps/after.bin
--
-- Like the reader, this only reads memory. It takes one reading when asked and
-- otherwise only checks for a key press and, once a second, a file.

local EXPECTED_GAME_CODE = "CPUE"
-- While this is true, every key you press is named in this window, to find one that works.
local SHOW_KEYS = true
local HOTKEY = "P"

local GAME_CODE_ADDRESS = 0x023FFE0C
local BASE_POINTER_ADDRESS = 0x02101D2C
local SAVE_FROM_POINTER = 0xCFF4
-- The general data and the PC boxes lie within this much from the start of the save.
local DUMP_BYTES = 0x20000

local script_path = debug.getinfo(1, "S").source
local script_dir = script_path:match("^@(.*[/\\])") or ""
local TRIGGER_PATH = script_dir .. "dump.txt"
local DUMP_DIR = script_dir .. "dumps"

local function read_game_code()
    local characters = {}
    for i = 0, 3 do
        local character = string.char(memory.readbyte(GAME_CODE_ADDRESS + i))
        characters[#characters + 1] = character:match("%w") or "?"
    end
    return table.concat(characters)
end

local function safe_name(text)
    local name = (text or ""):gsub("^%s+", ""):gsub("%s+$", ""):gsub("[^%w_%-]", "_")
    return name ~= "" and name or nil
end

local counter = 0

local function take_dump(label)
    local game_code = read_game_code()
    if game_code ~= EXPECTED_GAME_CODE then
        print("Save dump: this is game " .. game_code .. ", not " .. EXPECTED_GAME_CODE)
        return
    end
    local pointer = memory.readdword(BASE_POINTER_ADDRESS)
    local save = pointer + SAVE_FROM_POINTER
    if pointer < 0x02000000 or save + DUMP_BYTES > 0x02400000 then
        print("Save dump: no save is loaded yet")
        return
    end

    os.execute('mkdir "' .. DUMP_DIR .. '" 2>nul')
    counter = counter + 1
    local name = safe_name(label) or string.format("dump_%03d", counter)
    local bytes = memory.readbyterange(save, DUMP_BYTES)
    local characters = {}
    for i = 1, DUMP_BYTES do
        characters[i] = string.char(bytes[i] or 0)
    end

    local path = DUMP_DIR .. "\\" .. name .. ".bin"
    local file, problem = io.open(path, "wb")
    if not file then
        print("Save dump: cannot write " .. path .. " (" .. tostring(problem) .. ")")
        return
    end
    file:write(table.concat(characters))
    file:close()
    print(string.format("Save dump: wrote %s (%d bytes, save data at 0x%08X)", path, DUMP_BYTES, save))
end

local function trigger_label()
    local file = io.open(TRIGGER_PATH, "r")
    if not file then
        return nil
    end
    local label = file:read("*a")
    file:close()
    os.remove(TRIGGER_PATH)
    return label or ""
end

print("Save dump tool ready. Press " .. HOTKEY .. " in the game, or create " .. TRIGGER_PATH .. ", to take a dump.")

-- A key tap is shorter than a second, so keys are checked every frame. That is a
-- small table lookup; the file is checked about once a second.
local last_look_at = 0
local key_was_down = false
local shown = {}
while true do
    local ok, problem = pcall(function()
        local keys = input.get()
        local pressed = false
        if keys then
            pressed = keys[HOTKEY] and true or false
            if SHOW_KEYS then
                for name, down in pairs(keys) do
                    if down and not shown[name] then
                        print("Save dump: saw key " .. tostring(name))
                    end
                    shown[name] = down and true or nil
                end
            end
        end
        local label
        local now = os.clock()
        if now - last_look_at >= 1 then
            last_look_at = now
            label = trigger_label()
        end
        -- Only the moment the key goes down counts, not holding it.
        if label ~= nil or (pressed and not key_was_down) then
            take_dump(label)
        end
        key_was_down = pressed
    end)
    if not ok then
        print("Save dump error: " .. tostring(problem))
    end
    emu.frameadvance()
end
