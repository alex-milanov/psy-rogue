'use strict';

// lib
const { forkJoin } = require('rxjs');
const { map } = require('rxjs/operators');

// threejs
const THREE = require('three');
window.THREE = window.THREE || THREE;

let clock = new THREE.Clock();

const gltfLoader = require('../../util/three/loader/gltf.js');
const degreeToRadiant = deg => Math.PI / (180 / deg);

// Mesh stays on the original model; clips live in a separate anims GLB.
const MODEL_URL = 'assets/models/rogue.glb';
const ANIMS_URL = 'assets/models/rogue_anims.glb';

const CLIP_ALIASES = {
	idle: ['Idle', 'idle'],
	idle2: ['Idle2', 'idle2'],
	walk: ['Walk', 'walk'],
	crouchIdle: ['Idle_crouching', 'CrouchIdle', 'crouchIdle'],
	run: ['Run_sprint', 'Run', 'run'],
	crouchWalk: ['Walk_crouched_forwards', 'crouchWalk'],
	jumpStart: ['Jump_Start', 'jumpStart'],
	jumpAir: ['Jump_Loop', 'Jump_Air', 'jumpAir'],
	jumpLand: ['Jump_Land', 'jumpLand'],
	punchJab: ['Punch_Jab', 'punchJab'],
	punchCross: ['Punch_Cross', 'punchCross'],
	kick: ['Kick', 'kick']
};

const findClip = (animations, names, fallbackIndex) => {
	for (let i = 0; i < names.length; i++) {
		const found = animations.find(clip => clip.name === names[i]);
		if (found) return found;
	}
	return animations[fallbackIndex] || null;
};

// Walk-punch mix: hips+legs from loco, full punch upper; static lean baked into Spine track
const LOWER_BODY_RE = /(Hips|LeftUpLeg|LeftLeg|LeftFoot|LeftToeBase|LeftToe_End|RightUpLeg|RightLeg|RightFoot|RightToeBase|RightToe_End)(\.|$)/;
const SPINE_QUAT_RE = /mixamorigSpine\.quaternion$/;
const WALK_PUNCH_LEAN_BACK = new THREE.Quaternion().setFromEuler(
	new THREE.Euler(-20 * Math.PI / 180, 0, 0, 'XYZ')
);
const _leanQ = new THREE.Quaternion();

const filterClipTracks = (clip, keepLower) => {
	if (!clip) return null;
	const tracks = clip.tracks.filter(track => {
		const isLower = LOWER_BODY_RE.test(track.name);
		return keepLower ? isLower : !isLower;
	});
	if (!tracks.length) return null;
	const suffix = keepLower ? '_Lower' : '_Upper';
	return new THREE.AnimationClip(clip.name + suffix, clip.duration, tracks);
};

/** Full punch upper with a fixed lean-back on Spine (parent-space), no per-frame bone hacks. */
const buildPunchUpperLean = (clip) => {
	const upper = filterClipTracks(clip, false);
	if (!upper) return null;
	const tracks = upper.tracks.map(track => {
		if (!SPINE_QUAT_RE.test(track.name)) return track;
		const times = track.times.slice();
		const values = track.values.slice();
		const n = values.length / 4;
		for (let i = 0; i < n; i++) {
			_leanQ.fromArray(values, i * 4);
			// lean ⊗ anim — tip whole upper body back from hip, keep punch motion
			_leanQ.premultiply(WALK_PUNCH_LEAN_BACK);
			values[i * 4] = _leanQ.x;
			values[i * 4 + 1] = _leanQ.y;
			values[i * 4 + 2] = _leanQ.z;
			values[i * 4 + 3] = _leanQ.w;
		}
		return new THREE.QuaternionKeyframeTrack(track.name, times, values);
	});
	return new THREE.AnimationClip(upper.name + 'Lean', upper.duration, tracks);
};

const init = () => forkJoin({
	model: gltfLoader.load(MODEL_URL),
	anims: gltfLoader.load(ANIMS_URL)
}).pipe(map(({model, anims}) => {
		let character = model.scene;
		// player.rotation.y = -180 * Math.PI / 180;
		character.name = 'player';
		character.userData = {kind: 'player', selectable: true};
		character.castShadow = true;
		character.receiveShadow = true;
		character.scale.set(4, 4, 4);
		character.position.set(0, 0.2, 0);
		character.traverse(function(object) {
			if (object.isMesh) {
				// object.castShadow = true;
				// object.receiveShadow = true;
				const reMat = object.material.clone();
				const alpha = 0.3; // cell.side === 0 ? 0 : 1;
				const beta = 0.3;
				const gamma = 0.3;
				let specularColor = new THREE.Color(beta * 0.2, beta * 0.2, beta * 0.2);
				let specularShininess = Math.pow(2, alpha * 10);
				let diffuseColor = new THREE.Color().setHSL(alpha,
					0,
					1
					// gamma * 0.5 + 0.1).multiplyScalar(1 - beta * 0.2
				);
				// object.material.color = diffuseColor;
				// object.material.specular = specularColor;
				// object.material.reflectivity = beta;
				// object.material.shininess = specularShininess;
				object.material = new THREE.MeshToonMaterial({
					color: diffuseColor,
					specular: specularColor,
					reflectivity: beta,
					shininess: specularShininess,
					skinning: true,
					map: reMat.map,
					normalMap: reMat.normalMap
				});
				// .copy(reMat);
				// object.material.specular = new THREE.Color(`#aaa`);
				// object.material.wireframe = true;
			}
		});

		// skeleton
		let skeleton = new THREE.SkeletonHelper(character);
		skeleton.visible = false;
		// Prefer clips from the anims file (same bone names as rogue.glb).
		// Fall back to whatever is embedded on the model if anims are missing.
		let animations = (anims && anims.animations && anims.animations.length)
			? anims.animations
			: model.animations;
		let mixer = new THREE.AnimationMixer(character);
		console.log(character, skeleton, animations.map(c => c.name));

		// Full list for editor preview (index ↔ clips)
		let acts = animations.map(clip => mixer.clipAction(clip));
		const clips = animations.map((clip, index) => ({
			index,
			name: clip.name || `clip-${index}`,
			duration: clip.duration
		}));

		const slotClips = {
			idle: findClip(animations, CLIP_ALIASES.idle, 0),
			idle2: findClip(animations, CLIP_ALIASES.idle2, 1),
			walk: findClip(animations, CLIP_ALIASES.walk, 2),
			crouchIdle: findClip(animations, CLIP_ALIASES.crouchIdle, 3),
			run: findClip(animations, CLIP_ALIASES.run, 4),
			crouchWalk: findClip(animations, CLIP_ALIASES.crouchWalk, 5),
			jumpStart: findClip(animations, CLIP_ALIASES.jumpStart, 8),
			jumpAir: findClip(animations, CLIP_ALIASES.jumpAir, 9),
			jumpLand: findClip(animations, CLIP_ALIASES.jumpLand, 10),
			punchJab: findClip(animations, CLIP_ALIASES.punchJab, 11),
			punchCross: findClip(animations, CLIP_ALIASES.punchCross, 12),
			kick: findClip(animations, CLIP_ALIASES.kick, 13)
		};
		// Full punch upper (spine→hands, static lean on Spine) + loco hips/legs
		slotClips.punchJabUpper = buildPunchUpperLean(slotClips.punchJab);
		slotClips.punchCrossUpper = buildPunchUpperLean(slotClips.punchCross);
		slotClips.walkLower = filterClipTracks(slotClips.walk, true);
		slotClips.runLower = filterClipTracks(slotClips.run, true);
		slotClips.crouchWalkLower = filterClipTracks(slotClips.crouchWalk, true);

		const slots = {};
		Object.keys(slotClips).forEach(key => {
			slots[key] = slotClips[key] ? mixer.clipAction(slotClips[key]) : null;
		});

		acts.forEach(function(action) {
			action.setEffectiveWeight(0);
			action.play();
		});
		['punchJabUpper', 'punchCrossUpper', 'walkLower', 'runLower', 'crouchWalkLower']
			.forEach(key => {
				if (!slots[key]) return;
				slots[key].setEffectiveWeight(0);
				slots[key].play();
			});

		if (slots.idle2) slots.idle2.setEffectiveWeight(1);
		return {character, skeleton, mixer, acts, clips, slots};
	}));

let lookAwayFrom = (me, target) => {
	let v = new THREE.Vector3();
	v.subVectors(me.position, target.position).add(me.position);
	v.y = me.position.y;
	me.lookAt(v);
};

let lastJumpPhase = null;
let lastAttackMove = null;
let lastMoveYaw = null; // keep body facing after walk/run/jump
const LOCOMOTION_BLEND = 0.22; // seconds idle↔walk↔run
const JUMP_BLEND = 0.08;
const ATTACK_BLEND = 0.06;
const ATTACK_SLOT = {jab: 'punchJab', cross: 'punchCross', kick: 'kick'};

const setSlotWeights = (slots, activeKeys) => {
	if (!slots) return;
	const active = {};
	(activeKeys || []).forEach(key => { active[key] = true; });
	Object.keys(slots).forEach(key => {
		const action = slots[key];
		if (action) action.setEffectiveWeight(active[key] ? 1 : 0);
	});
};

/** Soft-blend slot weights toward targets (morph between locomotion clips). */
const blendSlotWeights = (slots, activeKeys, dt, blendSec) => {
	if (!slots) return;
	const active = {};
	(activeKeys || []).forEach(key => { active[key] = true; });
	const t = Math.min(1, Math.max(0, (dt || 0.016) / (blendSec || LOCOMOTION_BLEND)));
	Object.keys(slots).forEach(key => {
		const action = slots[key];
		if (!action) return;
		const target = active[key] ? 1 : 0;
		const w = action.getEffectiveWeight();
		action.setEffectiveWeight(w + (target - w) * t);
	});
};

const playJumpSlot = (slots, phase, dt, moving) => {
	const key = phase === 'land' ? 'jumpLand'
		: phase === 'start' ? 'jumpStart'
		: 'jumpAir';
	const fallback = slots[key] ? key
		: (slots.jumpAir && 'jumpAir') || (slots.jumpStart && 'jumpStart') || null;
	if (!fallback) return;
	if (phase !== lastJumpPhase) {
		const action = slots[fallback];
		if (action) {
			action.reset();
			action.play();
		}
		lastJumpPhase = phase;
	}
	// Landing while moving: morph into walk/run early instead of holding full land
	if (phase === 'land' && moving) {
		const loco = (slots.run && moving === 'run') ? 'run' : (slots.walk ? 'walk' : null);
		const targets = loco ? {[fallback]: 0.25, [loco]: 0.75} : {[fallback]: 1};
		const t = Math.min(1, (dt || 0.016) / 0.12);
		Object.keys(slots).forEach(k => {
			const action = slots[k];
			if (!action) return;
			const target = targets[k] || 0;
			const w = action.getEffectiveWeight();
			action.setEffectiveWeight(w + (target - w) * t);
		});
		return;
	}
	blendSlotWeights(slots, [fallback], dt, JUMP_BLEND);
};

const UPPER_ATTACK = {jab: 'punchJabUpper', cross: 'punchCrossUpper'};

const playAttackSlot = (slots, move, dt, locoMode) => {
	// Moving: full punch upper + walk legs; lean-back applied after mixer on Spine
	const wantSplit = !!locoMode && (move === 'jab' || move === 'cross');
	const upperKey = UPPER_ATTACK[move];
	const lowerKey = locoMode === 'run' && slots.runLower ? 'runLower'
		: locoMode === 'crouch' && slots.crouchWalkLower ? 'crouchWalkLower'
		: slots.walkLower ? 'walkLower' : null;
	const canSplit = wantSplit && upperKey && slots[upperKey] && lowerKey;

	const fullKey = ATTACK_SLOT[move] || 'punchJab';
	const attackKey = canSplit ? upperKey
		: (slots[fullKey] ? fullKey
			: (slots.punchJab && 'punchJab') || (slots.kick && 'kick') || null);
	if (!attackKey) return;

	const modeTag = canSplit ? `${attackKey}+${lowerKey}` : attackKey;
	if (modeTag !== lastAttackMove) {
		const action = slots[attackKey];
		if (action) {
			action.reset();
			action.setLoop(THREE.LoopOnce, 1);
			action.clampWhenFinished = true;
			action.play();
		}
		lastAttackMove = modeTag;
	}

	const active = canSplit ? [attackKey, lowerKey] : [attackKey];
	blendSlotWeights(slots, active, dt, ATTACK_BLEND);
};

const refresh = ({scene, character, mixer, acts, slots, state, camera}) => {
	const newPos = new THREE.Vector3().fromArray(state.player.position);

	let walking = false;
	let running = !!state.player.running;
	let crouching = state.player.crouching;
	const jumping = !!state.player.jumping;
	const jumpPhase = state.player.jumpPhase;
	const attacking = !!state.player.attacking;
	const attackMove = state.player.attackMove;
	const sel = state.editor && state.editor.selection;
	const gizmoOnPlayer = state.editor && state.editor.gizmoDragging &&
		sel && sel.kind === 'player';

	const mixerUpdateDelta = clock.getDelta();

	if (character && character.position) {
		character.visible = state.camera.view !== 'first';
		if (!gizmoOnPlayer) {
			// Use input force, not position delta — delta can lag/stick a frame after keyup.
			walking = state.camera.view !== 'first' && state.player.force > 0;
			// Face horizontal move dir from delta (not lookAt — lookAt euler.y flips 180° on stop).
			if (walking) {
				const dx = newPos.x - character.position.x;
				const dz = newPos.z - character.position.z;
				if (dx * dx + dz * dz > 1e-8) {
					// Mixamo rogue faces +Z; yaw so +Z follows move delta
					lastMoveYaw = Math.atan2(dx, dz);
				}
			}
			if (lastMoveYaw != null) {
				character.rotation.set(0, lastMoveYaw, 0);
			} else if (state.camera.followPlayer) {
				character.rotation.set(0, degreeToRadiant(state.player.rotation), 0);
			}
			character.position.copy(newPos);
		}
		const skybox = scene.getObjectByName('skybox');
		if (skybox) skybox.position.copy(gizmoOnPlayer ? character.position : newPos);
	}

	// sunLight.lookAt(newPos);

	// Editor multi-select overrides play weights; empty clipIndices → game state
	const anim = state.editor && state.editor.anim;
	const previewClips = anim && state.editor.selection &&
		state.editor.selection.kind === 'player' &&
		Array.isArray(anim.clipIndices) && anim.clipIndices.length > 0
		? anim.clipIndices
		: null;

	if (acts) {
		if (previewClips) {
			acts.forEach((action, index) => {
				action.setEffectiveWeight(previewClips.indexOf(index) !== -1 ? 1 : 0);
			});
		} else if (slots) {
			if (slots.walk) slots.walk.setEffectiveTimeScale(1);
			if (slots.run) slots.run.setEffectiveTimeScale(walking && running ? 1.2 : 1);
			let targetKeys = ['idle2'];
			if (attacking) {
				lastJumpPhase = null;
				const locoMode = walking
					? (crouching ? 'crouch' : (running && (slots.runLower || slots.run) ? 'run' : 'walk'))
					: null;
				playAttackSlot(slots, attackMove || 'jab', mixerUpdateDelta, locoMode);
				targetKeys = null;
			} else if (jumping) {
				lastAttackMove = null;
				const moveMode = walking ? (running && slots.run ? 'run' : 'walk') : false;
				playJumpSlot(slots, jumpPhase || 'air', mixerUpdateDelta, moveMode);
				targetKeys = null; // jump handler blends itself
			} else if (crouching && walking) {
				lastJumpPhase = null;
				lastAttackMove = null;
				targetKeys = slots.crouchWalk ? ['crouchWalk'] : ['walk', 'crouchIdle'];
			} else if (crouching) {
				lastJumpPhase = null;
				lastAttackMove = null;
				targetKeys = ['crouchIdle'];
			} else if (walking && running && slots.run) {
				lastJumpPhase = null;
				lastAttackMove = null;
				// Soft morph walk→run instead of a hard cut
				targetKeys = slots.walk ? ['run', 'walk'] : ['run'];
			} else if (walking) {
				lastJumpPhase = null;
				lastAttackMove = null;
				targetKeys = ['walk'];
			} else {
				lastJumpPhase = null;
				lastAttackMove = null;
				targetKeys = ['idle2'];
			}
			if (targetKeys) {
				// Zero non-slot leftover acts once; slots blend toward targets
				acts.forEach(action => {
					const isSlot = Object.keys(slots).some(k => slots[k] === action);
					if (!isSlot) action.setEffectiveWeight(0);
				});
				if (walking && running && slots.run && slots.walk && targetKeys.indexOf('walk') !== -1) {
					// Bias toward run while keeping a little walk for morph
					const active = {run: 0.85, walk: 0.15};
					const t = Math.min(1, mixerUpdateDelta / LOCOMOTION_BLEND);
					Object.keys(slots).forEach(key => {
						const action = slots[key];
						if (!action) return;
						const target = active[key] || 0;
						const w = action.getEffectiveWeight();
						action.setEffectiveWeight(w + (target - w) * t);
					});
				} else {
					blendSlotWeights(slots, targetKeys, mixerUpdateDelta, LOCOMOTION_BLEND);
				}
			}
		} else {
			// Legacy index fallback
			if (walking) {
				acts[1].setEffectiveWeight(0);
				acts[2].setEffectiveWeight(1);
			} else {
				acts[1].setEffectiveWeight(1);
				acts[2].setEffectiveWeight(0);
			}
			if (acts[3]) acts[3].setEffectiveWeight(crouching ? 1 : 0);
		}
	}
	if (mixer) mixer.update(mixerUpdateDelta);
};

module.exports = {
	init,
	refresh
};
