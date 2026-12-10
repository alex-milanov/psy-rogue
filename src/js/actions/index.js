'use strict';

const {obj, arr} = require('iblokz-data');

// namespaces
const counter = require('./counter');
const level = require('./level');
const game = require('../services/game');
const editorHistory = require('./level/history');

// initial
const initial = {
	camera: {
		// hybrid = current orbit/elevation morph; first = eye cam (does not alter hybrid math)
		view: 'hybrid', // 'hybrid' | 'first'
		// follow = hybrid chase; orbit = virux free sphere around player/selection
		mode: 'follow', // 'follow' | 'orbit'
		distance: 60,
		range: {
			h: 360,
			hOffset: -180,
			v: 90,
			vOffset: -80
		},
		followPlayer: true,
		angle: {x: 45, y: 210},
		pitch: 0,
		eyeHeight: 5,
		fov: 45,
		fovFirst: 75,
		hybridSnapshot: null
	},
	player: {
		// Matches assets/levels/cyber-audition.json playerStart
		position: [0, 0.2, 18],
		rotation: 180,
		crouching: false,
		running: false,
		jumping: false,
		jumpPhase: null, // 'start' | 'air' | 'land' | null
		vy: 0,
		jumpGroundY: 0.2,
		landTimer: 0,
		// Oni-style unarmed: jab → cross chain (F), kick (G)
		attacking: false,
		attackMove: null, // 'jab' | 'cross' | 'kick'
		attackTimer: 0,
		attackQueued: null, // next move queued in combo window
		comboStep: 0,
		combat: false,
		direction: [0, 0],
		force: 0
	},
	viewport: {
		screen: {
			width: 800,
			height: 600
		},
		mouse: {
			x: 0,
			y: 0,
			changeX: 0,
			changeY: 0,
			down: false,
			overCanvas: false
		}
	},
	audio: {
		playing: true
	},
	controls: {
		on: true,
		camera: false,
		hotkeys: false,
		gamepad: false,
		// rotate / look on mouse move without holding button (when over canvas)
		mouseLook: false
	},
	// Live pad debug snapshot (filled by services/control/gamepad when panel is open)
	gamepad: {
		pads: [],
		mapped: null,
		active: false,
		probe: null,
		lastEvent: null,
		rescanAt: 0
	},
	editor: {
		enabled: false,
		selection: null, // { kind, name, uuid, position, grid?, assetId?, guardId? }
		// Character edit: clip catalog + multi-select override; paused freezes that actor's game action
		anim: null, // { clips, clipIndices: number[], paused: boolean }
		gizmoMode: 'translate', // 'translate' | 'rotate' | 'scale'
		gizmoDragging: false
	},
	minimap: {
		enabled: true,
		size: 200
	},
	game: game.actions.initial
};

// actions
const set = (key, value) => state => obj.patch(state, key, value);
const toggle = key => state => obj.patch(state, key, !obj.sub(state, key));
const arrToggle = (key, value) => state =>
	obj.patch(state, key,
		arr.toggle(obj.sub(state, key), value)
	);

const zoom = amount => state => {
	if (state.camera.view === 'first') {
		const fov = state.camera.fovFirst != null ? state.camera.fovFirst : 75;
		return obj.patch(state, 'camera', {
			fovFirst: Math.max(50, Math.min(100, fov + amount))
		});
	}
	return obj.patch(state, 'camera', {
		distance: Math.max(12, state.camera.distance + amount)
	});
};

const degreeToRadiant = deg => Math.PI / (180 / deg);
const calcucalateAngle = (viewport, range) => ({
	x: (viewport.mouse.x / viewport.screen.width * range.h) + range.hOffset,
	y: (viewport.mouse.y / viewport.screen.height * range.v) + range.vOffset
});

const GROUND_Y = 0.2;
const JUMP_V0 = 0.38;
const GRAVITY = 0.016;
const LAND_FRAMES = 18; // standing land recovery
const LAND_FRAMES_MOVE = 6; // cut short when already steering into walk/run

const move = (direction, force) =>
	state => obj.patch(state, 'player', {
		position: [
			state.player.position[0] +
				// front / back
				(-Math.cos(degreeToRadiant(state.player.rotation + 45)) * direction[2] * force) +
				(Math.cos(degreeToRadiant(state.player.rotation - 45)) * direction[0] * force),
			state.player.position[1],
			state.player.position[2] +
				// front / back
				(Math.sin(degreeToRadiant(state.player.rotation + 45)) * direction[2] * force) +
				(-Math.sin(degreeToRadiant(state.player.rotation - 45)) * direction[0] * force)
		]
	});

const startJump = () => state => {
	if (state.player.jumping) return state;
	// Feet height when grounded — don't hard-require GROUND_Y (level spawn / props vary)
	const groundY = state.player.position[1];
	return obj.patch(state, 'player', {
		jumping: true,
		jumpPhase: 'start',
		vy: JUMP_V0,
		jumpGroundY: groundY,
		landTimer: 0,
		position: [state.player.position[0], groundY, state.player.position[2]]
	});
};

const tickJump = () => state => {
	if (!state.player.jumping) return state;
	const p = state.player;
	let {vy, jumpPhase, landTimer} = p;
	let y = p.position[1];
	const groundY = p.jumpGroundY != null ? p.jumpGroundY : GROUND_Y;

	if (jumpPhase === 'land') {
		const nextTimer = (landTimer || 0) + 1;
		const landLimit = (p.force > 0) ? LAND_FRAMES_MOVE : LAND_FRAMES;
		if (nextTimer >= landLimit) {
			return obj.patch(state, 'player', {
				jumping: false,
				jumpPhase: null,
				vy: 0,
				landTimer: 0,
				position: [p.position[0], groundY, p.position[2]]
			});
		}
		return obj.patch(state, 'player', {
			landTimer: nextTimer,
			position: [p.position[0], groundY, p.position[2]]
		});
	}

	y += vy;
	vy -= GRAVITY;
	if (jumpPhase === 'start' && vy <= 0) jumpPhase = 'air';

	if (y <= groundY) {
		return obj.patch(state, 'player', {
			jumpPhase: 'land',
			vy: 0,
			landTimer: 0,
			position: [p.position[0], groundY, p.position[2]]
		});
	}

	return obj.patch(state, 'player', {
		vy,
		jumpPhase,
		position: [p.position[0], y, p.position[2]]
	});
};

// Clip lengths ~27/31/34 @ 30fps → ~54/62/68 @ 60fps game ticks
const ATTACK_FRAMES = {jab: 50, cross: 58, kick: 62};
const PUNCH_CHAIN = ['jab', 'cross'];
const COMBO_OPEN = 0.45; // fraction of clip when next tap can queue

const startAttack = (kind) => state => {
	if (state.player.jumping) return state;
	const p = state.player;
	if (kind === 'kick') {
		if (p.attacking && p.attackMove === 'kick') return state;
		return obj.patch(state, 'player', {
			attacking: true,
			attackMove: 'kick',
			attackTimer: 0,
			attackQueued: null,
			comboStep: 0,
			combat: true
		});
	}
	// punch: queue into combo window, else open / continue chain
	if (p.attacking && (p.attackMove === 'jab' || p.attackMove === 'cross')) {
		const limit = ATTACK_FRAMES[p.attackMove] || 50;
		if (p.attackTimer / limit >= COMBO_OPEN) {
			return obj.patch(state, 'player', {attackQueued: 'punch'});
		}
		return state;
	}
	if (p.attacking) return state;
	const step = 0;
	const move = PUNCH_CHAIN[step];
	return obj.patch(state, 'player', {
		attacking: true,
		attackMove: move,
		attackTimer: 0,
		attackQueued: null,
		comboStep: step,
		combat: true
	});
};

const tickAttack = () => state => {
	if (!state.player.attacking) return state;
	const p = state.player;
	const move = p.attackMove;
	const limit = ATTACK_FRAMES[move] || 50;
	const nextTimer = (p.attackTimer || 0) + 1;
	if (nextTimer < limit) {
		return obj.patch(state, 'player', {attackTimer: nextTimer});
	}
	if (p.attackQueued === 'punch') {
		const step = ((p.comboStep || 0) + 1) % PUNCH_CHAIN.length;
		return obj.patch(state, 'player', {
			attacking: true,
			attackMove: PUNCH_CHAIN[step],
			attackTimer: 0,
			attackQueued: null,
			comboStep: step,
			combat: true
		});
	}
	return obj.patch(state, 'player', {
		attacking: false,
		attackMove: null,
		attackTimer: 0,
		attackQueued: null,
		comboStep: 0,
		combat: false
	});
};

const toggleView = () => state => {
	if (state.camera.view === 'first') {
		const snap = state.camera.hybridSnapshot || {};
		return obj.patch(state, 'camera', {
			view: 'hybrid',
			angle: snap.angle ? {...snap.angle} : state.camera.angle,
			distance: snap.distance != null ? snap.distance : state.camera.distance,
			hybridSnapshot: null,
			pitch: 0
		});
	}
	return obj.patch(state, 'camera', {
		view: 'first',
		hybridSnapshot: {
			angle: {...(state.camera.angle || {x: 45, y: 210})},
			distance: state.camera.distance
		},
		pitch: 0
	});
};

const toggleEditMode = () => state => {
	const enabling = !state.editor.enabled;
	return obj.patch(state, 'editor', {
		enabled: enabling,
		selection: enabling ? state.editor.selection : null,
		anim: enabling ? state.editor.anim : null,
		gizmoDragging: false,
		gizmoMode: state.editor.gizmoMode || 'translate'
	});
};

const selectObject = (selection, anim) => state => {
	const isActor = selection && (selection.kind === 'player' || selection.kind === 'guard');
	const nextAnim = isActor
		? (anim || state.editor.anim)
		: null;
	return obj.patch(state, 'editor', {
		...state.editor,
		selection,
		anim: nextAnim
			? {
				clips: nextAnim.clips || [],
				// no auto-pick — empty means follow game state (e.g. walk+crouch)
				clipIndices: Array.isArray(nextAnim.clipIndices) ? nextAnim.clipIndices : [],
				// freeze subject movement/AI while inspecting (anims still run)
				paused: nextAnim.paused !== false
			}
			: null
	});
};

const toggleAnimClip = clipIndex => state => {
	if (!state.editor.anim) return state;
	return obj.patch(state, ['editor', 'anim', 'clipIndices'],
		arr.toggle(state.editor.anim.clipIndices || [], clipIndex)
	);
};

const toggleCharacterPaused = () => state => {
	if (!state.editor.anim) return state;
	return obj.patch(state, ['editor', 'anim', 'paused'], !state.editor.anim.paused);
};

const toggleOrbitMode = () => state => {
	if (state.camera.mode === 'orbit') {
		return obj.patch(state, ['camera', 'mode'], 'follow');
	}
	return obj.patch(state, 'camera', {
		mode: 'orbit',
		view: state.camera.view === 'first' ? 'hybrid' : state.camera.view
	});
};

const setGizmoMode = mode => state => {
	if (['translate', 'rotate', 'scale'].indexOf(mode) === -1) return state;
	return obj.patch(state, ['editor', 'gizmoMode'], mode);
};

/**
 * Sync selection (+ player/guard document pose) from a live mesh transform.
 * No history — Qoole records mesh matrix undo/redo in the gizmo instead.
 */
const applyObjectPose = ({position, rotation, rotationY, scale}) => state => {
	const sel = state.editor && state.editor.selection;
	if (!sel) return state;

	const nextRotation = rotation || (
		rotationY != null
			? [
				(sel.rotation && sel.rotation[0]) || 0,
				rotationY,
				(sel.rotation && sel.rotation[2]) || 0
			]
			: sel.rotation
	);

	let next = obj.patch(state, ['editor', 'selection'], {
		...sel,
		position: position || sel.position,
		rotation: nextRotation,
		scale: scale || sel.scale
	});

	if (sel.kind === 'player' && position) {
		const yaw = nextRotation ? nextRotation[1] : rotationY;
		const rotationDeg = yaw != null
			? Number(((yaw * 180) / Math.PI).toFixed(2))
			: next.player.rotation;
		next = obj.patch(next, 'player', {
			...next.player,
			position,
			rotation: rotationDeg
		});
	}

	if (sel.kind === 'guard' && sel.guardId && position && next.game && next.game.guards) {
		const yaw = nextRotation ? nextRotation[1] : rotationY;
		next = obj.patch(next, ['game', 'guards'],
			next.game.guards.map(guard => guard.id !== sel.guardId
				? guard
				: {
					...guard,
					position: [...position],
					rotation: yaw != null ? yaw : guard.rotation
				})
		);
	}

	return next;
};

// Back-compat aliases used by gizmo
const seedSelectionTransform = applyObjectPose;
const commitSelectionTransform = applyObjectPose;

/** Qoole: run stored undo/redo fns (mesh matrix restore + pose sync). */
const undo = () => {
	editorHistory.undo();
	return state => state;
};

const redo = () => {
	editorHistory.redo();
	return state => state;
};

module.exports = {
	initial,
	counter,
	level,
	set,
	toggle,
	arrToggle,
	zoom,
	move,
	startJump,
	tickJump,
	startAttack,
	tickAttack,
	toggleView,
	toggleEditMode,
	selectObject,
	toggleAnimClip,
	toggleCharacterPaused,
	toggleOrbitMode,
	setGizmoMode,
	applyObjectPose,
	seedSelectionTransform,
	commitSelectionTransform,
	undo,
	redo
};
