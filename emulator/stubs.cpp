// What the upstream DeSmuME WebAssembly port (44670/desmume-wasm) calls but does not define in its published source, and our own hooks for the Soul Link
// Tracker's page. GPL-2.0-or-later, like the emulator it is compiled into (see emulator/README.md).
#include "types.h"
#include "emufile.h"
#include "saves.h"
#include "NDSSystem.h"
#include <vector>
#include "utils/decrypt/decrypt.h"
#include "utils/decrypt/header.h"

extern int emuLastError;

// The port strips out decryption of a ROM's secure area (it would need the key tables from a real DS's BIOS). A ROM whose secure area is already readable (the usual
// dump) loads; one that is still encrypted is refused with -1001, the error the page can tell the player about.
bool DecryptSecureArea(u8 *romheader, u8 *secure)
{
	int type = DetectRomType(*(Header *)romheader, (char *)secure);
	if (type == ROMTYPE_ENCRSECURE || type == ROMTYPE_INVALID)
	{
		emuLastError = -1001;
		return false;
	}
	return true;
}

// The microphone is fed by wasm-port/main.cpp (Mic_ReadSample): these are the rest of what the DS system code calls, and there is nothing to set up or keep.
BOOL Mic_Init(void) { return TRUE; }
void Mic_Reset(void) {}

// Save states ask the microphone for its part of the state. There is none to keep: a "no microphone" mark on the way out (what DeSmuME's own sample generator writes), and
// whatever a state holds there is skipped on the way in.
void mic_savestate(EMUFILE &os) { os.write_32LE(-1); }
bool mic_loadstate(EMUFILE &is, int size) { is.fseek(size, SEEK_CUR); return true; }

// The patched ARM9 core (patches/linkcable-desmume.patch) calls this whenever the game's ARM9 halts, so a page could run a game function at an idle moment. We do not
// use that: reading the game needs no calls into it.
void onArm9Halt() {}

// Save states (our own hooks; DeSmuME's savestate code does the work). A state is the whole machine: RAM, the CPUs, the screens, the sound chip, the game's own
// battery save. The page asks for a snapshot, then reads the bytes out of the core's memory at stateGetPointer(); to load one it puts the bytes there first.
static std::vector<u8> stateBytes;

extern "C" {

// Takes a snapshot. `level` is zlib's (1 fastest to 9 smallest) or 0 for none: uncompressed is about ten megabytes but takes a few milliseconds, which lets the page
// squeeze it in the background without holding the game up. Returns its length in bytes, or -1.
int stateSave(int level)
{
	EMUFILE_MEMORY out;
	if (!savestate_save(out, level)) return -1;
	stateBytes.assign(out.buf(), out.buf() + out.size());
	return (int)stateBytes.size();
}

// Where the snapshot's bytes are. Given a size, makes room for a state of that length first (to load one the page has).
u8 *stateGetPointer(int size)
{
	if (size > 0) stateBytes.resize(size);
	return stateBytes.data();
}

// Loads the `size` bytes at stateGetPointer(). Returns 1, or 0 when they are not a state this core can read (the game then keeps running as it was only when the
// header was refused: a state that fails halfway leaves the machine reset, and the page must reload its last good one).
int stateLoad(int size)
{
	if (size <= 0 || (size_t)size > stateBytes.size()) return 0;
	EMUFILE_MEMORY in(stateBytes.data(), size);
	return savestate_load(in) ? 1 : 0;
}

// Keeps channels of the sound chip out of what is heard, so that the page can leave the game's sound effects out while the music goes on (the Soul Link Tracker drives the game's
// menus unseen; see web/src/emulator/effectMute.ts). Bit n of `mask` is channel n. A muted channel still runs, as DeSmuME's own channel mute does (its notes keep time and use up
// their envelopes): only what it adds to the output is left out, so nothing the game does is changed. It is not part of a save state.
void setSpuMute(int mask)
{
	for (int i = 0; i < 16; i++) CommonSettings.spu_muteChannels[i] = ((mask >> i) & 1) != 0;
}

}
