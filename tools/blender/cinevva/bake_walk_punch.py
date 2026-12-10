"""Bake WalkPunch_Jab / WalkPunch_Cross: walk hips+legs + full punch upper.

Lean-back is applied in-engine (character.js), not here.
"""
import os
import shutil
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ROGUE = f"{ROOT}/src/assets/models/rogue.glb"
ANIMS = f"{ROOT}/src/assets/models/rogue_anims.glb"
OUT = f"{ROOT}/assets/work/cinevva/rogue_cinevva_anims.glb"
DEPLOY = ANIMS

KEEP = [
	"Idle", "Idle2", "Walk", "CrouchIdle",
	"Walk_crouched_forwards", "Run_sprint", "Hit", "Idle_crouching",
	"Jump_Start", "Jump_Loop", "Jump_Land",
	"Punch_Jab", "Punch_Cross", "Kick",
]

LOWER_SUBSTR = (
	"Hips", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase", "LeftToe_End",
	"RightUpLeg", "RightLeg", "RightFoot", "RightToeBase", "RightToe_End",
)

BAKES = [
	("Punch_Jab", "Walk", "WalkPunch_Jab"),
	("Punch_Cross", "Walk", "WalkPunch_Cross"),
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


def is_lower(bone_name):
	return any(s in bone_name for s in LOWER_SUBSTR)


def action_frames(act):
	fr = act.frame_range
	return int(round(fr[0])), int(round(fr[1]))


def ensure_pose_slot(arm, action):
	if not arm.animation_data:
		arm.animation_data_create()
	arm.animation_data.action = action
	if hasattr(action, "slots") and len(action.slots) > 0:
		try:
			arm.animation_data.action_slot = action.slots[0]
		except Exception:
			pass


def capture_pose(arm):
	pose = {}
	for pb in arm.pose.bones:
		pose[pb.name] = (
			pb.location.copy(),
			pb.matrix_basis.to_quaternion().copy(),
			pb.scale.copy(),
		)
	return pose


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


def bake_mix(tgt, punch_act, walk_act, out_name):
	p0, p1 = action_frames(punch_act)
	w0, w1 = action_frames(walk_act)
	walk_len = max(1, w1 - w0)
	print(f"bake {out_name}: punch {p0}-{p1}, walk cycle {walk_len}")

	existing = bpy.data.actions.get(out_name)
	if existing:
		existing.use_fake_user = False
		bpy.data.actions.remove(existing)

	bake_act = bpy.data.actions.new(out_name)
	bake_act.use_fake_user = True

	bpy.context.view_layer.objects.active = tgt
	tgt.select_set(True)
	bpy.ops.object.mode_set(mode="POSE")
	for pb in tgt.pose.bones:
		pb.rotation_mode = "QUATERNION"

	scene = bpy.context.scene
	for f in range(p0, p1 + 1):
		ensure_pose_slot(tgt, walk_act)
		wf = w0 + ((f - p0) % walk_len)
		scene.frame_set(wf)
		bpy.context.view_layer.update()
		lower = {n: v for n, v in capture_pose(tgt).items() if is_lower(n)}

		ensure_pose_slot(tgt, punch_act)
		scene.frame_set(f)
		bpy.context.view_layer.update()
		full = capture_pose(tgt)

		ensure_pose_slot(tgt, bake_act)
		scene.frame_set(f)
		for pb in tgt.pose.bones:
			loc, rot, scl = lower[pb.name] if (is_lower(pb.name) and pb.name in lower) else full[pb.name]
			pb.location = loc
			pb.rotation_quaternion = rot
			pb.scale = scl
			pb.keyframe_insert(data_path="location", frame=f)
			pb.keyframe_insert(data_path="rotation_quaternion", frame=f)
			pb.keyframe_insert(data_path="scale", frame=f)

	bpy.ops.object.mode_set(mode="OBJECT")
	# keyframe_insert may have switched to a new action — prefer named
	act = bpy.data.actions.get(out_name)
	if tgt.animation_data and tgt.animation_data.action:
		act = tgt.animation_data.action
		act.name = out_name
	act.use_fake_user = True
	keys = action_key_density(act)
	print(f"  {out_name} keys={keys} range={tuple(act.frame_range)}")
	if keys < 500:
		raise RuntimeError(f"{out_name} too empty ({keys})")
	return act


def main():
	hard_clear()
	objs = import_glb(ROGUE)
	tgt = find_arm(objs, mixamo=True)
	tgt.name = "RogueTarget"
	wipe(tgt)
	keeps = harvest(KEEP)
	for name, act in keeps.items():
		act.name = name

	baked = {}
	for punch_name, walk_name, out_name in BAKES:
		punch = keeps.get(punch_name) or bpy.data.actions.get(punch_name)
		walk = keeps.get(walk_name) or bpy.data.actions.get(walk_name)
		if not punch or not walk:
			raise RuntimeError(f"missing {punch_name} or {walk_name}")
		baked[out_name] = bake_mix(tgt, punch, walk, out_name)

	wipe(tgt)
	order = KEEP + [b[2] for b in BAKES]
	all_acts = dict(keeps)
	all_acts.update(baked)
	for name in order:
		act = all_acts.get(name) or bpy.data.actions.get(name)
		if not act:
			print("skip", name)
			continue
		act.name = name
		push_nla(tgt, act, name)

	print("NLA", [t.name for t in tgt.animation_data.nla_tracks])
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
