// What the upstream DeSmuME WebAssembly port (44670/desmume-wasm) calls but does not define in its published source, and our own hooks for the Soul Link
// Tracker's page. GPL-2.0-or-later, like the emulator it is compiled into (see emulator/README.md).
#include "types.h"
#include "emufile.h"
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

// The patched ARM9 core (patches/linkcable-desmume.patch) calls this whenever the game's ARM9 halts, so a page could run a game function at an idle moment. We do not
// use that: reading the game needs no calls into it.
void onArm9Halt() {}
