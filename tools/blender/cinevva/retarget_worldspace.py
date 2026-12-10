"""
World-space delta retarget (Cinevva-style) from KinemIQ/Quaternius UE bones
onto Mixamo Character_mixamorig armature. Run inside Blender 5.x via MCP.
"""
import os
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ROGUE = f"{ROOT}/src/assets/models/rogue.glb"
ANIMS_EXISTING = f"{ROOT}/src/assets/models/rogue_anims.glb"
SRC_DIR = f"{ROOT}/assets/work/cinevva/kinemiq_glb/GLB"
OUT_GLB = f"{ROOT}/assets/work/cinevva/rogue_cinevva_anims.glb"
OUT_DEPLOY = f"{ROOT}/src/assets/models/rogue_anims.glb"

# target Mixamo bone -> source UE/KinemIQ bone
BONE_MAP = {
	"Character_mixamorig:Hips": "pelvis",
	"Character_mixamorig:Spine": "spine_01",
	"Character_mixamorig:Spine1": "spine_02",
	"Character_mixamorig:Spine2": "spine_03",
	"Character_mixamorig:Neck": "neck_01",
	"Character_mixamorig:Head": "Head",
	"Character_mixamorig:LeftShoulder": "clavicle_l",
	"Character_mixamorig:LeftArm": "upperarm_l",
	"Character_mixamorig:LeftForeArm": "lowerarm_l",
	"Character_mixamorig:LeftHand": "hand_l",
	"Character_mixamorig:RightShoulder": "clavicle_r",
	"Character_mixamorig:RightArm": "upperarm_r",
	"Character_mixamorig:RightForeArm": "lowerarm_r",
	"Character_mixamorig:RightHand": "hand_r",
	"Character_mixamorig:LeftUpLeg": "thigh_l",
	"Character_mixamorig:LeftLeg": "calf_l",
	"Character_mixamorig:LeftFoot": "foot_l",
	"Character_mixamorig:LeftToeBase": "ball_l",
	"Character_mixamorig:RightUpLeg": "thigh_r",
	"Character_mixamorig:RightLeg": "calf_r",
	"Character_mixamorig:RightFoot": "foot_r",
	"Character_mixamorig:RightToeBase": "ball_r",
	# fingers (optional — skip if missing)
	"Character_mixamorig:LeftHandThumb1": "thumb_01_l",
	"Character_mixamorig:LeftHandThumb2": "thumb_02_l",
	"Character_mixamorig:LeftHandThumb3": "thumb_03_l",
	"Character_mixamorig:LeftHandIndex1": "index_01_l",
	"Character_mixamorig:LeftHandIndex2": "index_02_l",
	"Character_mixamorig:LeftHandIndex3": "index_03_l",
	"Character_mixamorig:LeftHandMiddle1": "middle_01_l",
	"Character_mixamorig:LeftHandMiddle2": "middle_02_l",
	"Character_mixamorig:LeftHandMiddle3": "middle_03_l",
	"Character_mixamorig:LeftHandRing1": "ring_01_l",
	"Character_mixamorig:LeftHandRing2": "ring_02_l",
	"Character_mixamorig:LeftHandRing3": "ring_03_l",
	"Character_mixamorig:LeftHandPinky1": "pinky_01_l",
	"Character_mixamorig:LeftHandPinky2": "pinky_02_l",
	"Character_mixamorig:LeftHandPinky3": "pinky_03_l",
	"Character_mixamorig:RightHandThumb1": "thumb_01_r",
	"Character_mixamorig:RightHandThumb2": "thumb_02_r",
	"Character_mixamorig:RightHandThumb3": "thumb_03_r",
	"Character_mixamorig:RightHandIndex1": "index_01_r",
	"Character_mixamorig:RightHandIndex2": "index_02_r",
	"Character_mixamorig:RightHandIndex3": "index_03_r",
	"Character_mixamorig:RightHandMiddle1": "middle_01_r",
	"Character_mixamorig:RightHandMiddle2": "middle_02_r",
	"Character_mixamorig:RightHandMiddle3": "middle_03_r",
	"Character_mixamorig:RightHandRing1": "ring_01_r",
	"Character_mixamorig:RightHandRing2": "ring_02_r",
	"Character_mixamorig:RightHandRing3": "ring_03_r",
	"Character_mixamorig:RightHandPinky1": "pinky_01_r",
	"Character_mixamorig:RightHandPinky2": "pinky_02_r",
	"Character_mixamorig:RightHandPinky3": "pinky_03_r",
}

# source file stem -> export clip name (game aliases)
CLIPS = [
	("Walk_crouched_forwards", "Walk_crouched_forwards"),
	("Run_jog_forwards", "Run_sprint"),  # jog as run — better than sprint
	("Run_sprint", "Run_sprint_alt"),
	("Hit_to_the_chest", "Hit"),
	("Idle_crouching", "Idle_crouching"),
]

KEEP_MIXAMO = {"Idle", "Idle2", "Walk", "CrouchIdle"}


def clear_scene():
	bpy.ops.object.select_all(action="SELECT")
	bpy.ops.object.delete(use_global=False)
	for block in (bpy.data.actions, bpy.data.armatures, bpy.data.meshes,
				  bpy.data.materials, bpy.data.images, bpy.data.collections):
		for b in list(block):
			block.remove(b)


def import_glb(path):
	before = set(bpy.data.objects)
	bpy.ops.import_scene.gltf(filepath=path)
	return [o for o in bpy.data.objects if o not in before]


def find_armature(objects):
	arms = [o for o in objects if o.type == "ARMATURE"]
	if not arms:
		raise RuntimeError("No armature in import")
	# Prefer Character / mixamo named
	for a in arms:
		if "mixamo" in a.name.lower() or "character" in a.name.lower() or "rogue" in a.name.lower():
			return a
	return arms[0]


def ensure_quaternion(arm):
	for pb in arm.pose.bones:
		pb.rotation_mode = "QUATERNION"


def action_frame_range(arm):
	ad = arm.animation_data
	if not ad or not ad.action:
		return 1, 1
	act = ad.action
	frames = []
	# Blender 5 layered
	if hasattr(act, "layers"):
		for layer in act.layers:
			for strip in layer.strips:
				for bag in getattr(strip, "channelbags", []):
					for fc in bag.fcurves:
						for kp in fc.keyframe_points:
							frames.append(kp.co[0])
	if hasattr(act, "fcurves") and act.fcurves:
		for fc in act.fcurves:
			for kp in fc.keyframe_points:
				frames.append(kp.co[0])
	if not frames and hasattr(act, "frame_range"):
		return int(act.frame_range[0]), int(act.frame_range[1])
	if not frames:
		return 1, 1
	return int(min(frames)), int(max(frames))


def rest_world(arm, pb):
	return arm.matrix_world @ pb.bone.matrix_local


def pose_world(arm, pb):
	return arm.matrix_world @ pb.matrix


def apply_delta_pose(src, tgt, bone_map, hips_name, src_hips, in_place=True):
	"""Apply one frame of world-space rest-delta retarget onto tgt pose."""
	# Hips location first (scale by height ratio, kill horizontal root motion)
	sp_h = src.pose.bones[src_hips]
	tp_h = tgt.pose.bones[hips_name]
	src_rest = rest_world(src, sp_h)
	src_pose = pose_world(src, sp_h)
	tgt_rest = rest_world(tgt, tp_h)

	delta_loc = src_pose.to_translation() - src_rest.to_translation()
	# Scale by hip height ratio
	src_h = abs(src_rest.to_translation().z) or 1.0
	tgt_h = abs(tgt_rest.to_translation().z) or 1.0
	scale = tgt_h / src_h
	delta_loc = delta_loc * scale
	if in_place:
		delta_loc.x = 0.0
		delta_loc.y = 0.0
		# keep vertical bob
	desired_hips = tgt_rest.copy()
	desired_hips.translation = tgt_rest.to_translation() + delta_loc

	# Rotations for all mapped bones
	for tgt_bn, src_bn in bone_map.items():
		if tgt_bn not in tgt.pose.bones or src_bn not in src.pose.bones:
			continue
		sp = src.pose.bones[src_bn]
		tp = tgt.pose.bones[tgt_bn]
		s_rest = rest_world(src, sp)
		s_pose = pose_world(src, sp)
		delta = s_pose @ s_rest.inverted()
		t_rest = rest_world(tgt, tp)
		desired = delta @ t_rest
		if tgt_bn == hips_name:
			desired = desired.copy()
			desired.translation = desired_hips.to_translation()
		# armature space
		desired_arm = tgt.matrix_world.inverted() @ desired
		tp.matrix = desired_arm


def keyframe_pose(arm, frame, bone_names):
	for name in bone_names:
		pb = arm.pose.bones.get(name)
		if not pb:
			continue
		pb.keyframe_insert("location", frame=frame)
		pb.keyframe_insert("rotation_quaternion", frame=frame)


def push_action_to_nla(arm, action, name):
	if not arm.animation_data:
		arm.animation_data_create()
	track = arm.animation_data.nla_tracks.new()
	track.name = name
	start = int(action.frame_range[0]) if hasattr(action, "frame_range") else 1
	track.strips.new(name, start, action)
	arm.animation_data.action = None


def copy_keep_actions_from_existing(tgt):
	"""Import existing Mixamo clips we want to keep onto tgt via NLA."""
	if not os.path.isfile(ANIMS_EXISTING):
		print("No existing anims to keep")
		return
	imported = import_glb(ANIMS_EXISTING)
	src_arm = find_armature(imported)
	# Existing file may only have actions on armature via NLA or action
	kept = []
	# Collect actions by name
	for act in list(bpy.data.actions):
		base = act.name.split("|")[-1] if "|" in act.name else act.name
		base = base.replace("Armature|", "").split("|")[0]
		# normalize
		clean = act.name
		for k in KEEP_MIXAMO:
			if k.lower() in act.name.lower() or k.lower() in base.lower():
				# Duplicate action data onto target by pushing NLA from a retarget
				# Simpler: if bone paths already match mixamorig, assign strip
				kept.append((k, act))
				break
	print("candidate keep actions:", [a.name for _, a in kept])

	# Remove imported armature/meshes; keep action datablocks
	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)


def retarget_clip(tgt, src_path, out_name):
	imported = import_glb(src_path)
	src = find_armature(imported)
	ensure_quaternion(src)
	ensure_quaternion(tgt)

	# mute other objects
	f0, f1 = action_frame_range(src)
	print(f"retarget {src_path} -> {out_name} frames {f0}-{f1}")

	# New action on target
	act = bpy.data.actions.new(name=out_name)
	if not tgt.animation_data:
		tgt.animation_data_create()
	tgt.animation_data.action = act

	# Blender 5: ensure a layer/strip exists for keying
	if hasattr(act, "layers") and len(act.layers) == 0:
		layer = act.layers.new("Layer")
		strip = layer.strips.new(type="KEYFRAME")
		strip.name = out_name

	mapped = {t: s for t, s in BONE_MAP.items()
			  if t in tgt.pose.bones and s in src.pose.bones}
	print(f"  mapped bones: {len(mapped)}")
	hips = "Character_mixamorig:Hips"
	src_hips = mapped[hips]

	bone_names = list(mapped.keys())
	scene = bpy.context.scene
	scene.frame_start = f0
	scene.frame_end = f1

	for f in range(f0, f1 + 1):
		scene.frame_set(f)
		bpy.context.view_layer.update()
		apply_delta_pose(src, tgt, mapped, hips, src_hips, in_place=True)
		bpy.context.view_layer.update()
		keyframe_pose(tgt, f, bone_names)

	# Clear active action into NLA for glTF multi-clip export
	push_action_to_nla(tgt, act, out_name)

	# Delete source objects
	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)
	return act


def import_mixamo_keep_clips(tgt):
	"""Pull Idle/Idle2/Walk/CrouchIdle from existing rogue_anims if bone paths match."""
	if not os.path.isfile(ANIMS_EXISTING):
		return
	before_actions = set(bpy.data.actions)
	imported = import_glb(ANIMS_EXISTING)
	new_actions = [a for a in bpy.data.actions if a not in before_actions]
	# Also old actions that came with import
	all_acts = list(bpy.data.actions)
	chosen = {}
	for act in all_acts:
		for k in KEEP_MIXAMO:
			if k == act.name or act.name.endswith(k) or f"|{k}|" in act.name or act.name.startswith(k):
				chosen[k] = act
	print("keep chosen:", {k: v.name for k, v in chosen.items()})
	for name, act in chosen.items():
		# If action already targets mixamorig bones, push to NLA
		push_action_to_nla(tgt, act, name)
	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)


def strip_meshes_keep_armature(arm):
	for o in list(bpy.data.objects):
		if o != arm and o.type != "ARMATURE":
			bpy.data.objects.remove(o, do_unlink=True)
		elif o.type == "ARMATURE" and o != arm:
			bpy.data.objects.remove(o, do_unlink=True)


def export_anims(arm, path):
	bpy.ops.object.select_all(action="DESELECT")
	arm.hide_set(False)
	arm.select_set(True)
	bpy.context.view_layer.objects.active = arm
	# Parent empties etc.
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
	print("exported", path, "size", os.path.getsize(path))


def main():
	clear_scene()
	objs = import_glb(ROGUE)
	tgt = find_armature(objs)
	tgt.name = "RogueTarget"
	ensure_quaternion(tgt)
	print("target bones", len(tgt.data.bones))

	# Clear any embedded actions / NLA from rogue
	if tgt.animation_data:
		tgt.animation_data_clear()
		tgt.animation_data_create()

	# Keep Mixamo locomotion from current anims pack
	import_mixamo_keep_clips(tgt)

	for stem, out_name in CLIPS:
		path = os.path.join(SRC_DIR, f"{stem}.glb")
		if not os.path.isfile(path):
			print("missing", path)
			continue
		retarget_clip(tgt, path, out_name)

	strip_meshes_keep_armature(tgt)
	export_anims(tgt, OUT_GLB)
	# Deploy copy
	import shutil
	shutil.copy2(OUT_GLB, OUT_DEPLOY)
	print("deployed", OUT_DEPLOY)

	# Report NLA
	if tgt.animation_data:
		print("NLA tracks:", [t.name for t in tgt.animation_data.nla_tracks])


if __name__ == "__main__":
	main()
