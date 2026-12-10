# Blender tools — rogue / Cinevva retarget

Scripts run inside Blender (Text Editor, CLI, or MCP). They resolve the repo root from this folder and read/write:

| Path | Role |
|------|------|
| `assets/work/cinevva/clips/` | Downloaded Cinevva GLBs (**gitignored**) |
| `assets/work/cinevva/kinemiq_*` | Unpacked KinemIQ pack (**gitignored**) |
| `assets/work/cinevva/*.blend` | Work files (**gitignored**) |
| `src/assets/models/rogue.glb` | Mixamo mesh (committed) |
| `src/assets/models/rogue_anims.glb` | Deployed clips (committed) |

Pipeline overview: [`docs/cinevva-anims.md`](../../../docs/cinevva-anims.md).

## Fetch Cinevva clips

```bash
./tools/blender/cinevva/fetch-clips.sh
# FORCE=1 ./tools/blender/cinevva/fetch-clips.sh   # re-download
```

Filenames: `clips.manifest`. CDN base override: `CINEVVA_CDN=…`.

## KinemIQ

Not auto-fetched (third-party zip). Unpack the CC0 pack into:

- `assets/work/cinevva/kinemiq_fbx/` (for `retarget_bp_batch.py`)
- `assets/work/cinevva/kinemiq_glb/` (for `retarget_worldspace.py`)

## Scripts

| Script | Purpose |
|--------|---------|
| `retarget_cinevva_cdn.py` | CDN clips → Mixamo via Bulletproof |
| `retarget_bp_batch.py` | KinemIQ FBX → Mixamo via Bulletproof |
| `retarget_worldspace.py` | Alternate UE→Mixamo world-space retarget |
| `rebuild_crouch_walk.py` | Replace only crouch-walk |
| `add_jump_clips.py` / `fix_jump_clips.py` | Jump set |
| `add_fight_clips.py` | Jab / cross / kick |
| `bake_walk_punch.py` | Optional walk+punch bake |
