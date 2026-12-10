# Rogue animations — Cinevva / KinemIQ pipeline

Mesh and clips are split at runtime:

| File | Role |
|------|------|
| `src/assets/models/rogue.glb` | Mixamo mesh + skin (no clip dependency) |
| `src/assets/models/rogue_anims.glb` | Animation clips only (deploy target) |

| Location | Role |
|----------|------|
| `tools/blender/cinevva/` | Blender scripts + `fetch-clips.sh` (**committed**) |
| `assets/work/cinevva/` | Downloaded/unpacked sources, blends, intermediates (**gitignored**) |

Runtime binding: `src/js/services/scene/character.js` (`MODEL_URL` / `ANIMS_URL` + `CLIP_ALIASES`).

## Sources

### Cinevva CDN (UE mannequin GLBs)

- Base: `https://cdn.cinevva.com/rt/clips/1/<file>.glb`
- Catalog is in their app JS (`rigClips`); list API needs a paid key. Individual files are fetchable once you know the name.
- Local copies (gitignored): `assets/work/cinevva/clips/`
- Fetch:

```bash
./tools/blender/cinevva/fetch-clips.sh
```

Manifest: `tools/blender/cinevva/clips.manifest`.

### KinemIQ Free Animation Pack (CC0)

- Quaternius Universal / UE-style skeleton, 30 fps
- Unpack locally into `assets/work/cinevva/kinemiq_fbx/` and/or `kinemiq_glb/` (gitignored; not auto-fetched)
- Used by `retarget_bp_batch.py` / `retarget_worldspace.py`

### Mixamo (kept from original rogue)

Kept through most scripts as `KEEP_MIXAMO`:

- `Idle`, `Idle2`, `Walk`, `CrouchIdle`

## Retarget approach

Target armature: Mixamo bones on `rogue.glb`.

1. **Bulletproof** (UE → Mixamo) — preferred  
   - Install the addon locally (zip under `assets/work/`, gitignored)  
   - Scripts: `retarget_cinevva_cdn.py`, `retarget_bp_batch.py`
2. **World-space delta** — experimental / MCP Blender path  
   - `retarget_worldspace.py`

Work blends and intermediate `rogue_cinevva_anims.glb` stay under `assets/work/cinevva/` (gitignored). Deploy copies into `src/assets/models/rogue_anims.glb`.

## Scripts (Blender)

Path: `tools/blender/cinevva/`. Run from Blender (script text / MCP / CLI). Repo root is derived from the script location.

| Script | Purpose |
|--------|---------|
| `retarget_cinevva_cdn.py` | CDN clips → Mixamo (`Walk_crouched_forwards`, `Run_sprint`, `Hit`, `Idle_crouching`) |
| `retarget_bp_batch.py` | KinemIQ FBX → same clip names via Bulletproof |
| `retarget_worldspace.py` | Alternate UE→Mixamo world-space retarget |
| `rebuild_crouch_walk.py` | Replace only `Walk_crouched_forwards` |
| `add_jump_clips.py` / `fix_jump_clips.py` | `Jump_Start` / `Jump_Loop` / `Jump_Land` |
| `add_fight_clips.py` | `Punch_Jab` / `Punch_Cross` / `Kick` |
| `bake_walk_punch.py` | Optional `WalkPunch_*` bake; lean-back is in-engine |

## Clip names ↔ game slots

`character.js` resolves slots by name (first match wins):

| Slot | Clip names tried |
|------|------------------|
| idle | `Idle` |
| idle2 | `Idle2` |
| walk | `Walk` |
| crouchIdle | `Idle_crouching`, `CrouchIdle` |
| run | `Run_sprint`, `Run` |
| crouchWalk | `Walk_crouched_forwards` |
| jumpStart / jumpAir / jumpLand | `Jump_Start` / `Jump_Loop` / `Jump_Land` |
| punchJab / punchCross / kick | `Punch_Jab` / `Punch_Cross` / `Kick` |

Walk+punch: hips/legs from loco + punch upper body; spine lean-back is applied in JS (`WALK_PUNCH_LEAN_BACK`).

## Runtime note

Guards / NPCs may still use embedded clips on their own GLBs. The player path is always mesh `rogue.glb` + clips `rogue_anims.glb`.
