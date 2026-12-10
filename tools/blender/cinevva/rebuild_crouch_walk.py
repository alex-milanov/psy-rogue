"""
Rebuild only Walk_crouched_forwards from fresh Cinevva crouch-fwd-loop.glb,
keeping all other clips in rogue_anims.glb.
"""
import os
import shutil
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ROGUE = f"{ROOT}/src/assets/models/rogue.glb"
ANIMS = f"{ROOT}/src/assets/models/rogue_anims.glb"
CROUCH_SRC = f"{ROOT}/assets/work/cinevva/clips/crouch-fwd-loop.glb"
OUT_GLB = f"{ROOT}/assets/work/cinevva/rogue_cinevva_anims.glb"
OUT_DEPLOY = ANIMS
WORK_BLEND = f"{ROOT}/assets/work/cinevva/rogue_crouch_rebuild.blend"

KEEP = (
	"Idle", "Idle2", "Walk", "CrouchIdle",
	"Run_sprint", "Hit", "Idle_crouching",
)
CROUCH_NAME = "Walk_crouched_forwards"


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


def find_armature(objects, want_mixamo=False):
	arms = [o for o in objects if o.type == "ARMATURE"]
	if not arms:
		raise RuntimeError("no armature")
	if want_mixamo:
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


def push_nla(arm, action, name):
	if not arm.animation_data:
		arm.animation_data_create()
	for t in list(arm.animation_data.nla_tracks):
		if t.name == name:
			arm.animation_data.nla_tracks.remove(t)
	track = arm.animation_data.nla_tracks.new()
	track.name = name
	start = int(action.frame_range[0]) if hasattr(action, "frame_range") else 1
	strip = track.strips.new(name, max(start, 1), action)
	strip.name = name
	arm.animation_data.action = None


def harvest_keeps_from_anims():
	"""Copy existing non-crouch-walk clips from current rogue_anims.glb."""
	result = {}
	imported = import_glb(ANIMS)
	for name in KEEP:
		act = bpy.data.actions.get(name)
		if act is None:
			# tolerate .001 from double names
			for a in bpy.data.actions:
				if a.name == name or a.name.startswith(name + "."):
					act = a
					break
		if act is None:
			print("WARN missing keep", name)
			continue
		dup = act.copy()
		dup.name = name + "__keep"
		dup.use_fake_user = True
		result[name] = dup
	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)
	# drop leftover actions except keeps
	keep_ids = set(result.values())
	for a in list(bpy.data.actions):
		if a in keep_ids:
			continue
		a.use_fake_user = False
		try:
			bpy.data.actions.remove(a)
		except Exception:
			pass
	print("kept:", {k: v.name for k, v in result.items()})
	return result


def retarget_crouch(tgt):
	imported = import_glb(CROUCH_SRC)
	src = find_armature(imported, want_mixamo=False)
	src.name = "SRC_CrouchFwd"
	src_act = src.animation_data.action if src.animation_data else None
	if src_act is None:
		src_act = bpy.data.actions.get("Crouch_Fwd_Loop")
	if src_act is None:
		raise RuntimeError(f"no crouch action; {[a.name for a in bpy.data.actions]}")
	if not src.animation_data:
		src.animation_data_create()
	src.animation_data.action = src_act
	print("source action", src_act.name, "range", tuple(src_act.frame_range))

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
	s.name_template = CROUCH_NAME

	bpy.ops.bpr.auto_map()
	print("mapped", len(s.mapping), s.detected_source, "->", s.detected_target)
	bpy.ops.bpr.retarget()
	print(s.last_report)
	if s.last_frames < 40:
		raise RuntimeError(f"crouch bake too short: {s.last_frames}")

	act = bpy.data.actions.get(CROUCH_NAME) or bpy.data.actions.get(s.last_action)
	if act is None:
		raise RuntimeError("missing crouch result action")
	act.name = CROUCH_NAME
	act.use_fake_user = True

	for o in imported:
		bpy.data.objects.remove(o, do_unlink=True)
	return act


def plant_feet(arm, act):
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
	step = max(1, (f1 - f0) // 15)
	samples = []
	for f in range(f0, f1 + 1, step):
		scene.frame_set(f)
		bpy.context.view_layer.update()
		zs = []
		for fn in feet:
			pb = arm.pose.bones.get(fn)
			if pb:
				z = (arm.matrix_world @ pb.matrix).to_translation().z
				zs.append(z)
				min_z = min(min_z, z)
		samples.append((f, zs))
	print("foot samples", samples[:5], "... min", min_z)
	if min_z <= 0.02:
		print("already grounded")
		return act

	delta = -min_z + 0.005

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
	print(f"planted hips Z += {delta:.4f} ({edited} fcurves)")
	# re-check
	scene.frame_set((f0 + f1) // 2)
	bpy.context.view_layer.update()
	mid = []
	for fn in feet[:2]:
		pb = arm.pose.bones.get(fn)
		if pb:
			mid.append((arm.matrix_world @ pb.matrix).to_translation().z)
	print("mid-frame foot Z after plant", mid)
	return act


def export_nla(arm, path):
	bpy.ops.object.select_all(action="DESELECT")
	arm.hide_set(False)
	arm.select_set(True)
	bpy.context.view_layer.objects.active = arm
	for o in list(bpy.data.objects):
		if o != arm:
			bpy.data.objects.remove(o, do_unlink=True)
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
	tgt = find_armature(objs, want_mixamo=True)
	tgt.name = "RogueTarget"
	wipe_anim(tgt)

	keeps = harvest_keeps_from_anims()
	# Also ensure Mixamo crouch idle keep if anims lacked Idle_crouching only
	if "Idle" not in keeps:
		# fallback from rogue itself
		pass

	crouch = retarget_crouch(tgt)
	plant_feet(tgt, crouch)

	wipe_anim(tgt)
	order = list(KEEP) + [CROUCH_NAME]
	# Prefer a stable order matching previous pack
	order = [
		"Idle", "Idle2", "Walk", "CrouchIdle",
		CROUCH_NAME, "Run_sprint", "Hit", "Idle_crouching",
	]
	for name in order:
		if name == CROUCH_NAME:
			push_nla(tgt, crouch, name)
			continue
		act = keeps.get(name)
		if act is None:
			print("skip missing", name)
			continue
		act.name = name
		push_nla(tgt, act, name)

	print("NLA", [t.name for t in tgt.animation_data.nla_tracks])
	export_nla(tgt, OUT_GLB)
	shutil.copy2(OUT_GLB, OUT_DEPLOY)
	bpy.ops.wm.save_as_mainfile(filepath=WORK_BLEND)
	print("deployed", OUT_DEPLOY)


if __name__ == "__main__":
	main()
