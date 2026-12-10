"""
Batch Bulletproof world-space retarget of KinemIQ (Quaternius CC0) FBX clips
onto Mixamo rogue → rogue_anims.glb
"""
import os
import shutil
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ROGUE = f"{ROOT}/src/assets/models/rogue.glb"
ANIMS_EXISTING = f"{ROOT}/src/assets/models/rogue_anims.glb"
SRC_DIR = f"{ROOT}/assets/work/cinevva/kinemiq_fbx/FBX"
OUT_GLB = f"{ROOT}/assets/work/cinevva/rogue_cinevva_anims.glb"
OUT_DEPLOY = f"{ROOT}/src/assets/models/rogue_anims.glb"
WORK_BLEND = f"{ROOT}/assets/work/cinevva/rogue_cinevva_retarget.blend"

CLIPS = [
	("Walk_crouched_forwards", "Walk_crouched_forwards"),
	("Run_jog_forwards", "Run_sprint"),
	("Hit_to_the_chest", "Hit"),
	("Idle_crouching", "Idle_crouching"),
]
KEEP_MIXAMO = ("Idle", "Idle2", "Walk", "CrouchIdle")


def hard_clear():
	bpy.ops.object.select_all(action="SELECT")
	bpy.ops.object.delete(use_global=False)
	# Drop fake users so datablocks can die
	for act in list(bpy.data.actions):
		act.use_fake_user = False
	for coll in (bpy.data.actions, bpy.data.armatures, bpy.data.meshes,
				 bpy.data.materials, bpy.data.images):
		for b in list(coll):
			try:
				coll.remove(b)
			except Exception:
				pass


def import_asset(path):
	before = set(bpy.data.objects)
	if path.lower().endswith(".fbx"):
		bpy.ops.import_scene.fbx(
			filepath=path, automatic_bone_orientation=False, use_anim=True
		)
	else:
		bpy.ops.import_scene.gltf(filepath=path)
	return [o for o in bpy.data.objects if o not in before]


def find_armature(objects):
	arms = [o for o in objects if o.type == "ARMATURE"]
	if not arms:
		raise RuntimeError(f"No armature in {[o.name for o in objects]}")
	for a in arms:
		if any("mixamorig" in b.name for b in a.data.bones):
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
	strip = track.strips.new(track_name, start or 1, action)
	strip.name = track_name
	arm.animation_data.action = None


def harvest_keep_from_target(tgt):
	"""Copy Mixamo idle/walk clips already on the imported rogue armature."""
	result = {}
	for name in KEEP_MIXAMO:
		act = bpy.data.actions.get(name)
		if act is None:
			continue
		dup = act.copy()
		dup.name = name + "__keep"
		dup.use_fake_user = True
		result[name] = dup
	print("keep from rogue.glb:", {k: v.name for k, v in result.items()})
	# Clear embedded NLA/action so BP writes cleanly onto tgt
	wipe_anim(tgt)
	return result


def retarget_one(tgt, stem, out_name):
	path = os.path.join(SRC_DIR, f"{stem}.fbx")
	if not os.path.isfile(path):
		raise FileNotFoundError(path)
	imported = import_asset(path)
	src = find_armature(imported)
	src.name = f"SRC_{stem}"
	src_act = src.animation_data.action if src.animation_data else None
	if src_act is None:
		raise RuntimeError(f"No action on {src.name}")
	print(f"=== {stem} action={src_act.name}")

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
	print("  mapped", len(s.mapping), s.detected_source, "->", s.detected_target,
		  "prop_action", s.action.name if s.action else None)

	bpy.ops.bpr.retarget()
	print(" ", s.last_report.strip().split("\n")[0])
	print("  last_action", s.last_action, "frames", s.last_frames)

	act = exact_action(out_name) or exact_action(s.last_action)
	if act is None:
		raise RuntimeError(f"Missing result action {out_name}")
	if act.name != out_name:
		# Ensure final name
		if exact_action(out_name):
			old = exact_action(out_name)
			old.name = out_name + "_old"
			old.use_fake_user = False
			bpy.data.actions.remove(old)
		act.name = out_name
	act.use_fake_user = True

	# Sanity: crouch should not be 20 frames (sprint length)
	if stem == "Walk_crouched_forwards" and s.last_frames < 40:
		raise RuntimeError(f"Crouch bake too short ({s.last_frames}) — wrong source action")
	if stem == "Run_jog_forwards" and not (20 <= s.last_frames <= 40):
		print("  WARN unexpected jog frame count", s.last_frames)

	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)
	return act


def plant_crouch(arm, action_name):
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
			if not pb:
				continue
			min_z = min(min_z, (arm.matrix_world @ pb.matrix).to_translation().z)
	print(f"plant {action_name}: min foot Z={min_z:.4f}")
	if min_z <= 0.05:
		return act
	delta = -min_z + 0.01
	print(f"  hips world Z -= {delta:.4f}")
	hips = arm.pose.bones["Character_mixamorig:Hips"]
	hips.rotation_mode = "QUATERNION"
	new = bpy.data.actions.new(action_name + "_planted")
	arm.animation_data.action = new
	# Need Blender 5 keying setup
	if hasattr(new, "layers") and len(new.layers) == 0:
		layer = new.layers.new("Layer")
		layer.strips.new(type="KEYFRAME")
	# Evaluate old action, offset, key
	for f in range(f0, f1 + 1):
		arm.animation_data.action = act
		scene.frame_set(f)
		bpy.context.view_layer.update()
		# copy pose
		mw = arm.matrix_world @ hips.matrix
		mw = mw.copy()
		mw.translation.z += delta
		arm.animation_data.action = new
		hips.matrix = arm.matrix_world.inverted() @ mw
		# also copy other bones from act-evaluated pose — too heavy.
		# Simpler: only offset hip location channels in the action datablock.
		break

	# Channel-level Z offset on hips location (more reliable)
	# Revert experimental new action; edit fcurves on original
	arm.animation_data.action = act
	try:
		bpy.data.actions.remove(new)
	except Exception:
		pass

	# Blender 5 layered fcurves
	def iter_fcurves(action):
		if hasattr(action, "layers"):
			for layer in action.layers:
				for strip in layer.strips:
					for bag in getattr(strip, "channelbags", []):
						for fc in bag.fcurves:
							yield fc
		if hasattr(action, "fcurves"):
			for fc in action.fcurves:
				yield fc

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
	print(f"  edited hip Z fcurves: {edited}")
	# If no local Z channel (hips keyed in different space), world bake offset instead
	if edited == 0:
		print("  no hip Z fcurve; skipping channel plant (clamp_feet should handle)")
	return act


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
	objs = import_asset(ROGUE)
	tgt = find_armature(objs)
	tgt.name = "RogueTarget"
	wipe_anim(tgt)
	print("target bones", len(tgt.data.bones))

	keep = harvest_keep_from_target(tgt)
	if len(keep) < len(KEEP_MIXAMO):
		raise RuntimeError(f"Missing Mixamo keeps on rogue.glb: {keep.keys()}")

	produced = {}
	for stem, out_name in CLIPS:
		produced[out_name] = retarget_one(tgt, stem, out_name)

	plant_crouch(tgt, "Walk_crouched_forwards")

	wipe_anim(tgt)
	for name in KEEP_MIXAMO:
		act = keep.get(name)
		if act:
			# Rename keep copy to final export name
			final = exact_action(name)
			if final and final != act:
				final.use_fake_user = False
				try:
					bpy.data.actions.remove(final)
				except Exception:
					pass
			act.name = name
			push_nla(tgt, act, name)
	for _, out_name in CLIPS:
		push_nla(tgt, exact_action(out_name), out_name)

	print("NLA:", [t.name for t in tgt.animation_data.nla_tracks])
	print("frame counts:", {
		t.name: (
			int(t.strips[0].action.frame_range[1] - t.strips[0].action.frame_range[0] + 1)
			if t.strips and t.strips[0].action else None
		)
		for t in tgt.animation_data.nla_tracks
	})

	strip_to_armature(tgt)
	export_nla(tgt, OUT_GLB)
	shutil.copy2(OUT_GLB, OUT_DEPLOY)
	bpy.ops.wm.save_as_mainfile(filepath=WORK_BLEND)
	print("deployed", OUT_DEPLOY)


if __name__ == "__main__":
	main()
