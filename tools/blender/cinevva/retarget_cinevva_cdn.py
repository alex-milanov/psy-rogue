"""
Retarget Cinevva CDN clips (UE bones) onto Mixamo rogue via Bulletproof.
Source: https://cdn.cinevva.com/rt/clips/1/<file>.glb
"""
import os
import shutil
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ROGUE = f"{ROOT}/src/assets/models/rogue.glb"
SRC_DIR = f"{ROOT}/assets/work/cinevva/clips"
OUT_GLB = f"{ROOT}/assets/work/cinevva/rogue_cinevva_anims.glb"
OUT_DEPLOY = f"{ROOT}/src/assets/models/rogue_anims.glb"
WORK_BLEND = f"{ROOT}/assets/work/cinevva/rogue_cinevva_retarget.blend"

# (cdn filename, export clip name, expected min frames)
CLIPS = [
	("crouch-fwd-loop.glb", "Walk_crouched_forwards", 40),
	("jog-fwd-loop.glb", "Run_sprint", 20),
	("hit-chest.glb", "Hit", 5),
	("crouch-idle-loop.glb", "Idle_crouching", 40),
]
KEEP_MIXAMO = ("Idle", "Idle2", "Walk", "CrouchIdle")


def hard_clear():
	bpy.ops.object.select_all(action="SELECT")
	bpy.ops.object.delete(use_global=False)
	for act in list(bpy.data.actions):
		act.use_fake_user = False
	for coll in (bpy.data.actions, bpy.data.armatures, bpy.data.meshes,
				 bpy.data.materials, bpy.data.images):
		for b in list(coll):
			try:
				coll.remove(b)
			except Exception:
				pass


def import_glb(path):
	before = set(bpy.data.objects)
	bpy.ops.import_scene.gltf(filepath=path)
	return [o for o in bpy.data.objects if o not in before]


def find_armature(objects, prefer_mixamo=False):
	arms = [o for o in objects if o.type == "ARMATURE"]
	if not arms:
		raise RuntimeError(f"No armature in {[o.name for o in objects]}")
	if prefer_mixamo:
		for a in arms:
			if any("mixamorig" in b.name for b in a.data.bones):
				return a
	for a in arms:
		if any(b.name == "pelvis" for b in a.data.bones):
			return a
	return arms[0]


def wipe_anim(arm):
	if arm.animation_data:
		arm.animation_data_clear()
	arm.animation_data_create()


def exact_action(name):
	return bpy.data.actions.get(name)


def push_nla(arm, action, track_name):
	if action is None:
		print("skip NLA", track_name)
		return
	if not arm.animation_data:
		arm.animation_data_create()
	for t in list(arm.animation_data.nla_tracks):
		if t.name == track_name:
			arm.animation_data.nla_tracks.remove(t)
	track = arm.animation_data.nla_tracks.new()
	track.name = track_name
	start = int(action.frame_range[0]) if hasattr(action, "frame_range") else 1
	strip = track.strips.new(track_name, max(start, 1), action)
	strip.name = track_name
	arm.animation_data.action = None


def harvest_keep(tgt):
	result = {}
	for name in KEEP_MIXAMO:
		act = bpy.data.actions.get(name)
		if act is None:
			continue
		dup = act.copy()
		dup.name = name + "__keep"
		dup.use_fake_user = True
		result[name] = dup
	wipe_anim(tgt)
	print("keep:", {k: v.name for k, v in result.items()})
	return result


def retarget_one(tgt, filename, out_name, min_frames):
	path = os.path.join(SRC_DIR, filename)
	imported = import_glb(path)
	src = find_armature(imported, prefer_mixamo=False)
	src.name = f"SRC_{out_name}"
	src_act = src.animation_data.action if src.animation_data else None
	if src_act is None:
		# glTF sometimes puts action only as named datablock
		for a in bpy.data.actions:
			if a.name.replace(" ", "_").lower() in filename.replace("-", "_").lower() or \
			   out_name.lower() in a.name.lower() or \
			   a.name in ("Crouch_Fwd_Loop", "Jog_Fwd_Loop", "Hit_Chest",
						  "Crouch_Idle_Loop", "Sprint_Loop"):
				src_act = a
				break
	if src_act is None:
		# take any new-ish action with matching stem
		stem = filename.replace(".glb", "").replace("-", "_")
		for a in bpy.data.actions:
			if stem.split("_")[0].lower() in a.name.lower():
				src_act = a
				break
	if src_act is None:
		raise RuntimeError(f"No action for {filename}; have {[a.name for a in bpy.data.actions]}")
	if not src.animation_data:
		src.animation_data_create()
	src.animation_data.action = src_act
	print(f"=== {filename} -> {out_name} action={src_act.name}")

	s = bpy.context.scene.bp_retarget
	s.source = src
	s.target = tgt
	s.action = src_act
	s.use_batch = False
	s.range_mode = "ACTION"
	s.root_motion = "IN_PLACE"
	s.root_target = "AUTO"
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
	s.name_template = out_name

	bpy.ops.bpr.auto_map()
	print("  mapped", len(s.mapping), s.detected_source, "->", s.detected_target)
	bpy.ops.bpr.retarget()
	print(" ", s.last_report.strip().split("\n")[0],
		  "frames", s.last_frames)

	if s.last_frames < min_frames:
		raise RuntimeError(
			f"{out_name} bake too short ({s.last_frames} < {min_frames}) — wrong source?"
		)

	act = exact_action(out_name) or exact_action(s.last_action)
	if act is None:
		raise RuntimeError(f"Missing result {out_name}")
	if act.name != out_name:
		conflict = exact_action(out_name)
		if conflict and conflict != act:
			conflict.use_fake_user = False
			bpy.data.actions.remove(conflict)
		act.name = out_name
	act.use_fake_user = True

	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)
	return act


def plant_hip_z(arm, action_name):
	act = exact_action(action_name)
	if not act:
		return
	wipe_anim(arm)
	arm.animation_data.action = act
	scene = bpy.context.scene
	f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
	feet = [
		"Character_mixamorig:LeftFoot",
		"Character_mixamorig:RightFoot",
		"Character_mixamorig:LeftToeBase",
		"Character_mixamorig:RightToeBase",
	]
	min_z = 1e9
	step = max(1, (f1 - f0) // 12)
	for f in range(f0, f1 + 1, step):
		scene.frame_set(f)
		bpy.context.view_layer.update()
		for fn in feet:
			pb = arm.pose.bones.get(fn)
			if pb:
				min_z = min(min_z, (arm.matrix_world @ pb.matrix).to_translation().z)
	print(f"plant {action_name}: min foot Z={min_z:.4f}")
	if min_z <= 0.05:
		return
	delta = -min_z + 0.01

	def iter_fcurves(action):
		if hasattr(action, "layers"):
			for layer in action.layers:
				for strip in layer.strips:
					for bag in getattr(strip, "channelbags", []):
						yield from bag.fcurves
		if hasattr(action, "fcurves"):
			yield from action.fcurves

	hips_paths = (
		'pose.bones["Character_mixamorig:Hips"].location',
		"pose.bones['Character_mixamorig:Hips'].location",
	)
	edited = 0
	for fc in iter_fcurves(act):
		if fc.data_path in hips_paths and fc.array_index == 2:
			for kp in fc.keyframe_points:
				kp.co[1] += delta
				kp.handle_left[1] += delta
				kp.handle_right[1] += delta
			edited += 1
	print(f"  hip Z += {delta:.4f} on {edited} fcurve(s)")


def strip_to_armature(arm):
	for o in list(bpy.data.objects):
		if o != arm:
			bpy.data.objects.remove(o, do_unlink=True)


def export_nla(arm, path):
	bpy.ops.object.select_all(action="DESELECT")
	arm.hide_set(False)
	arm.select_set(True)
	bpy.context.view_layer.objects.active = arm
	os.makedirs(os.path.dirname(path), exist_ok=True)
	bpy.ops.export_scene.gltf(
		filepath=path,
		export_format="GLB",
		use_selection=True,
		export_animations=True,
		export_nla_strips=True,
		export_animation_mode="NLA_TRACKS",
		export_skins=True,
		export_morph=False,
		export_apply=False,
	)
	print("exported", path, os.path.getsize(path))


def main():
	hard_clear()
	objs = import_glb(ROGUE)
	tgt = find_armature(objs, prefer_mixamo=True)
	tgt.name = "RogueTarget"
	print("target bones", len(tgt.data.bones))
	keep = harvest_keep(tgt)
	if len(keep) < len(KEEP_MIXAMO):
		raise RuntimeError(f"Missing Mixamo keeps: {keep.keys()}")

	for filename, out_name, min_frames in CLIPS:
		retarget_one(tgt, filename, out_name, min_frames)

	plant_hip_z(tgt, "Walk_crouched_forwards")

	wipe_anim(tgt)
	for name in KEEP_MIXAMO:
		act = keep[name]
		act.name = name
		push_nla(tgt, act, name)
	for _, out_name, _ in CLIPS:
		push_nla(tgt, exact_action(out_name), out_name)

	print("NLA:", [t.name for t in tgt.animation_data.nla_tracks])
	print("frames:", {
		t.name: int(t.strips[0].action.frame_range[1] - t.strips[0].action.frame_range[0] + 1)
		if t.strips and t.strips[0].action else None
		for t in tgt.animation_data.nla_tracks
	})

	strip_to_armature(tgt)
	export_nla(tgt, OUT_GLB)
	shutil.copy2(OUT_GLB, OUT_DEPLOY)
	bpy.ops.wm.save_as_mainfile(filepath=WORK_BLEND)
	print("deployed", OUT_DEPLOY)


if __name__ == "__main__":
	main()
