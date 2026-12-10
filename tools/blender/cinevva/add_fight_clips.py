"""Add Cinevva unarmed fight clips (Oni-style jab/cross/kick) to rogue_anims.glb.

Uses MIX_* result names so source actions cannot collide (same fix as jumps).
"""
import os
import shutil
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ROGUE = f"{ROOT}/src/assets/models/rogue.glb"
ANIMS = f"{ROOT}/src/assets/models/rogue_anims.glb"
SRC_DIR = f"{ROOT}/assets/work/cinevva/clips"
OUT = f"{ROOT}/assets/work/cinevva/rogue_cinevva_anims.glb"
DEPLOY = ANIMS

KEEP = [
	"Idle", "Idle2", "Walk", "CrouchIdle",
	"Walk_crouched_forwards", "Run_sprint", "Hit", "Idle_crouching",
	"Jump_Start", "Jump_Loop", "Jump_Land",
]
FIGHTS = [
	("punch-jab.glb", "Punch_Jab", 20),
	("punch-cross.glb", "Punch_Cross", 20),
	("kick.glb", "Kick", 20),
]


def hard_clear():
	bpy.ops.object.select_all(action="SELECT")
	bpy.ops.object.delete(use_global=False)
	for act in list(bpy.data.actions):
		act.use_fake_user = False
	for coll in (bpy.data.actions, bpy.data.armatures, bpy.data.meshes):
		for b in list(coll):
			try:
				coll.remove(b)
			except Exception:
				pass


def import_glb(path):
	before = set(bpy.data.objects)
	bpy.ops.import_scene.gltf(filepath=path)
	return [o for o in bpy.data.objects if o not in before]


def find_arm(objects, mixamo=False):
	arms = [o for o in objects if o.type == "ARMATURE"]
	if mixamo:
		for a in arms:
			if any("mixamorig" in b.name for b in a.data.bones):
				return a
	for a in arms:
		if any(b.name == "pelvis" for b in a.data.bones):
			return a
	return arms[0]


def wipe(arm):
	if arm.animation_data:
		arm.animation_data_clear()
	arm.animation_data_create()


def push_nla(arm, action, name):
	if not arm.animation_data:
		arm.animation_data_create()
	for t in list(arm.animation_data.nla_tracks):
		if t.name == name:
			arm.animation_data.nla_tracks.remove(t)
	track = arm.animation_data.nla_tracks.new()
	track.name = name
	start = int(action.frame_range[0]) if hasattr(action, "frame_range") else 1
	track.strips.new(name, max(start, 1), action)
	arm.animation_data.action = None


def action_key_density(action):
	n = 0
	if hasattr(action, "layers"):
		for layer in action.layers:
			for strip in layer.strips:
				for bag in getattr(strip, "channelbags", []):
					for fc in bag.fcurves:
						n += len(fc.keyframe_points)
	if hasattr(action, "fcurves"):
		for fc in action.fcurves:
			n += len(fc.keyframe_points)
	return n


def harvest(names):
	result = {}
	imported = import_glb(ANIMS)
	for name in names:
		act = bpy.data.actions.get(name)
		if not act:
			for a in bpy.data.actions:
				if a.name.startswith(name + "."):
					act = a
					break
		if not act:
			print("WARN missing", name)
			continue
		dup = act.copy()
		dup.name = name + "__keep"
		dup.use_fake_user = True
		result[name] = dup
	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)
	keep_ids = set(result.values())
	for a in list(bpy.data.actions):
		if a in keep_ids:
			continue
		a.use_fake_user = False
		try:
			bpy.data.actions.remove(a)
		except Exception:
			pass
	print("kept", list(result))
	return result


def retarget_fight(tgt, filename, out_name, min_frames):
	path = os.path.join(SRC_DIR, filename)
	imported = import_glb(path)
	src = find_arm(imported, mixamo=False)
	src.name = "SRC_" + out_name

	src_act = src.animation_data.action if src.animation_data else None
	if src_act is None:
		stem = filename.replace(".glb", "").replace("-", "_").lower()
		for a in bpy.data.actions:
			n = a.name.lower().replace(" ", "_").replace("-", "_")
			if stem in n or out_name.lower() in n:
				src_act = a
				break
	if src_act is None:
		raise RuntimeError(f"no source action for {filename}: {[a.name for a in bpy.data.actions]}")

	# Avoid name collision with Mixamo result (was baking empty/T-pose strips)
	src_act.name = "SRC_ACT_" + out_name
	if not src.animation_data:
		src.animation_data_create()
	src.animation_data.action = src_act
	print("===", filename, "src", src_act.name, "keys", action_key_density(src_act))

	result_name = "MIX_" + out_name
	old = bpy.data.actions.get(result_name)
	if old:
		old.use_fake_user = False
		bpy.data.actions.remove(old)

	s = bpy.context.scene.bp_retarget
	s.source = src
	s.target = tgt
	s.action = src_act
	s.use_batch = False
	s.range_mode = "ACTION"
	s.root_motion = "IN_PLACE"
	s.clamp_feet = True
	s.use_fingers = True
	s.scale_mode = "AUTO"
	s.align_facing = True
	s.rest_mode = "REST"
	s.use_aim = True
	s.overwrite = True
	s.fake_user = True
	s.assign_result = True
	s.isolate_action = True
	s.fast_bake = True
	s.name_template = result_name

	bpy.ops.bpr.auto_map()
	bpy.ops.bpr.retarget()
	print(" ", s.last_report.strip().split("\n")[0],
		  "last_action", s.last_action, "frames", s.last_frames)

	act = bpy.data.actions.get(s.last_action) or bpy.data.actions.get(result_name)
	if act is None:
		raise RuntimeError(f"missing retarget result for {out_name}")
	keys = action_key_density(act)
	print("  result", act.name, "keys", keys, "range", tuple(act.frame_range))
	if s.last_frames < min_frames or keys < 500:
		raise RuntimeError(
			f"{out_name} looks empty/static (frames={s.last_frames}, keys={keys})"
		)

	conflict = bpy.data.actions.get(out_name)
	if conflict and conflict != act:
		conflict.use_fake_user = False
		bpy.data.actions.remove(conflict)
	act.name = out_name
	act.use_fake_user = True

	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)
	src_left = bpy.data.actions.get("SRC_ACT_" + out_name)
	if src_left:
		src_left.use_fake_user = False
		try:
			bpy.data.actions.remove(src_left)
		except Exception:
			pass
	return act


def main():
	hard_clear()
	objs = import_glb(ROGUE)
	tgt = find_arm(objs, mixamo=True)
	tgt.name = "RogueTarget"
	wipe(tgt)
	keeps = harvest(KEEP)

	fights = {}
	for filename, out_name, min_f in FIGHTS:
		fights[out_name] = retarget_fight(tgt, filename, out_name, min_f)

	wipe(tgt)
	order = KEEP + [f[1] for f in FIGHTS]
	for name in order:
		act = fights.get(name) or keeps.get(name)
		if not act:
			print("skip", name)
			continue
		if name in keeps:
			act.name = name
		push_nla(tgt, act, name)

	print("NLA", [t.name for t in tgt.animation_data.nla_tracks])
	print("fight keys", {n: action_key_density(a) for n, a in fights.items()})
	for o in list(bpy.data.objects):
		if o != tgt:
			bpy.data.objects.remove(o, do_unlink=True)
	bpy.ops.object.select_all(action="DESELECT")
	tgt.select_set(True)
	bpy.context.view_layer.objects.active = tgt
	bpy.ops.export_scene.gltf(
		filepath=OUT,
		export_format="GLB",
		use_selection=True,
		export_animations=True,
		export_nla_strips=True,
		export_animation_mode="NLA_TRACKS",
		export_skins=True,
		export_morph=False,
		export_apply=False,
	)
	shutil.copy2(OUT, DEPLOY)
	dist = f"{ROOT}/dist/assets/models/rogue_anims.glb"
	if os.path.isdir(os.path.dirname(dist)):
		shutil.copy2(OUT, dist)
	print("deployed", os.path.getsize(DEPLOY))


if __name__ == "__main__":
	main()
