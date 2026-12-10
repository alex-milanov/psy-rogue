'use strict';

// lib
const { map } = require('rxjs/operators');

// threejs
const THREE = require('three');
window.THREE = window.THREE || THREE;

let clock = new THREE.Clock();

const gltfLoader = require('../../util/three/loader/gltf.js');

const buildGuardActor = (gltf, id) => {
	const guard = gltfLoader.clone(gltf);
	const model = guard.scene;
	const animations = guard.animations;

	model.castShadow = true;
	model.receiveShadow = true;
	model.scale.set(4, 4, 4);
	model.traverse(function(object) {
		if (object.isMesh) {
			object.castShadow = true;
			object.receiveShadow = true;
		}
	});

	const skeleton = new THREE.SkeletonHelper(model);
	skeleton.visible = false;
	const mixer = new THREE.AnimationMixer(model);
	const idleAction = mixer.clipAction(animations[0]);
	const walkAction = mixer.clipAction(animations[1]);
	const acts = [idleAction, walkAction];
	const fallbackNames = ['idle', 'walk'];
	const clips = animations.map((clip, i) => ({
		index: i,
		name: clip.name || fallbackNames[i] || `clip-${i}`,
		duration: clip.duration
	}));
	acts.forEach(function(action) {
		action.setEffectiveWeight(0);
		action.play();
	});

	model.name = 'guard';
	model.guardId = id;
	model.userData = {
		kind: 'guard',
		selectable: true,
		guardId: id
	};

	return {model, mixer, acts, clips};
};

/** Spawn one actor per level/game guard def (`id` required). */
const init = (guardDefs = []) => gltfLoader.load('assets/models/guard.glb')
	.pipe(map(gltf => {
		if (!guardDefs.length) return [];
		return guardDefs.map((def, index) =>
			buildGuardActor(gltf, def.id || `guard-${index + 1}`)
		);
	}));

const refresh = ({scene, guards, state}) => {
	let mixerUpdateDelta = clock.getDelta();

	if (state.game && state.game.guards && guards) {
		guards.forEach(guard => {
			const gameGuard = state.game.guards.find(g => g.id === guard.model.guardId);
			if (!gameGuard) return;

			const gizmoOnThis = state.editor && state.editor.gizmoDragging &&
				state.editor.selection &&
				state.editor.selection.kind === 'guard' &&
				state.editor.selection.guardId === guard.model.guardId;

			if (!gizmoOnThis) {
				guard.model.position.copy(new THREE.Vector3().fromArray(gameGuard.position));
				guard.model.rotation.y = gameGuard.rotation;
			}

			const anim = state.editor && state.editor.anim;
			const previewClips = anim && state.editor.selection &&
				state.editor.selection.kind === 'guard' &&
				state.editor.selection.guardId === guard.model.guardId &&
				Array.isArray(anim.clipIndices) && anim.clipIndices.length > 0
				? anim.clipIndices
				: null;

			const actionPaused = !!(anim && anim.paused &&
				state.editor.selection &&
				state.editor.selection.kind === 'guard' &&
				state.editor.selection.guardId === guard.model.guardId);

			if (previewClips) {
				guard.acts.forEach((action, i) => {
					action.setEffectiveWeight(previewClips.indexOf(i) !== -1 ? 1 : 0);
				});
			} else if (actionPaused || gameGuard.mode !== 'walk') {
				guard.acts[1].setEffectiveWeight(0);
				guard.acts[0].setEffectiveWeight(1);
			} else {
				guard.acts[1].setEffectiveWeight(1);
				guard.acts[0].setEffectiveWeight(0);
			}

			if (guard.mixer) guard.mixer.update(mixerUpdateDelta);
		});
	}

	return guards;
};

module.exports = {
	init,
	refresh
};
