# Plugins, skills and tools worth using for this project

Researched 2026-12-04 from Claude Code's official plugin marketplace (317 plugins, already added on this machine) and public searches. Nothing here is installed yet: plugins are installed by the owner with `/plugin install <name>@claude-plugins-official`, and each one runs third-party instructions or code, so install only what is wanted. Ranked by how much it would help *this* project (a Python and TypeScript tracker plus Nintendo DS reverse engineering), not by popularity.

## Worth installing

| Rank | Plugin or tool | What it gives | Why it helps here |
|---|---|---|---|
| 1 | **A browser the agent can see** (`playwright` or `chrome-devtools-mcp`, both official; this session may already have Claude in Chrome and a built-in browser) | Open the preview, take a screenshot, read console errors, click through filters | Most of the back-and-forth in building the screens was the owner reporting layout and look problems the agent could not see (cut-off labels, overflowing cards, wrong icons). Seeing the page lets the agent check its own work before reporting. The owner prefers no routine browser runs, so use it when a screen is being changed or when asked. |
| 2 | **`pyright-lsp`, `typescript-lsp`, `lua-lsp`** (official) | Real type checking and go-to-definition for Python, TypeScript and the reader script | The three languages the project uses. `tsc` already runs for the web app; the Python code (`build_map_pack.py` is 1,400 lines) and the Lua reader have no checker. Low risk, cheap. |
| 3 | **Ghidra + NTRGhidra + GhidraMCP** (not in the marketplace; [Ghidra](https://github.com/NationalSecurityAgency/ghidra), [NTRGhidra](https://github.com/pedro-javierf/NTRGhidra), [GhidraMCP](https://github.com/LaurieWired/GhidraMCP)) | Disassemble the DS main program and overlays at their real addresses, and let the agent read the code | When a table cannot be found by its shape, find the code that reads it. Platinum has a decompilation, but Black/White and their sequels have none we know of, and hacks patch code. Needs Ghidra and Java installed and a one-off project setup per game. This is the biggest help for the games without a decompilation. |
| 4 | **`render` and `mongodb`** (official; MongoDB has an Atlas variant) | Deploy status and logs on Render; browse and query the Atlas database | The site runs on Render with Atlas. Checking what the live map pack holds, or why a deploy failed, would no longer need the owner to look. These touch live systems: use a read-only database user and keep live updates in the owner's hands. |
| 5 | **`context7`** (official) | Current documentation for libraries on request | React 19, Tailwind 4, Vite and FastAPI move quickly; avoids answering from memory. Moderate value. |

## Reasonable, smaller gains

- **`superpowers`** (official): brainstorming, systematic debugging, subagent-driven development with review, test-first work. Mostly a discipline layer; this project already works with research subagents and written playbooks. It would help most on long debugging hunts.
- **`serena`** (official): semantic code navigation for big files. Helpful only if the large builder files keep growing.
- **`claude-md-management`**, **`hookify`** (official): keep project memory tidy, and turn "always do X" rules into hooks. A hook could remind the agent to update the skills when a design decision is made.
- **`github`** (official): pull requests and issues through MCP; the `gh` command already does this.
- **`code-review` / `pr-review-toolkit`** (official): multi-agent review of a branch before merging; the `/code-review` command in Claude Code covers the basics.

## Not useful for this project

Almost all the rest of the marketplace: data warehouses, CRMs, payments, cloud vendors, mobile and game-engine plugins (Unity and Unreal ones are for those engines, not for DS ROMs). There is no plugin or public skill for Pokémon DS ROM data; that knowledge is what the `add-game`, `find-rom-data` and `add-rom-hack` skills in this repository hold.

## Public Pokémon DS resources

Documentation, decompilations, save and Pokémon formats, tools, sprites, oracle sites and hack documentation, with every link checked, are in `.claude/skills/add-game/reference/13-sources.md`. Re-check them with `tools/check_links.py`.

## Existing GitHub projects found that touch this work (not used, for reference)

- [Pokemon-Gen4-RNG-Lua-Scripts](https://github.com/splaycosy/Pokemon-Gen4-RNG-Lua-Scripts), [PokeLua Honey Hunter](https://github.com/Valjeri/PokeLua-Honey-Hunter): examples of DeSmuME Lua scripts reading Gen 4 memory.
- [PKHeX](https://github.com/kwsch/PKHeX): the reference for every save and Pokémon format (read its source, do not copy code: GPL).
