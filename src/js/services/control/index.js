'use strict';

// lib
const {fromEvent} = require('rxjs');
const { filter, distinctUntilChanged, withLatestFrom } = require('rxjs/operators');

// util
const keyboard = require('../../util/keyboard');
const time = require('../../util/time');

const isEditing = state => !!(state.editor && state.editor.enabled);

const LOOK_SENS = 2.4;

// Arrows always move; WASD only outside edit (Qoole uses M/R/S there)
const getDirection = (keys, editing) => ([
	(keys.left || (!editing && keys.a)) && 1 || (keys.right || (!editing && keys.d)) && -1 || 0,
	0,
	(keys.up || (!editing && keys.w)) && 1 || (keys.down || (!editing && keys.s)) && -1 || 0
]);

const getForce = (keys, editing) =>
	(keys.shift && 0.32 || 0.1) *
	(keys.c && 0.5 || 1) *
		((
			keys.left || keys.right || keys.up || keys.down
			|| (!editing && (keys.a || keys.d || keys.w || keys.s))
		) ? 1 : 0);

let unhook = () => {};

const hook = ({state$, actions}) => {
	let subs = [];
	// Require inside hook so HMR picks up new gamepad/camera exports
	const cameraControl = require('./camera');
	const gamepad = require('./gamepad');

	// Hook camera control (angle calculation)
	cameraControl.hook({state$, actions});
	// Pad connections + mapped read (config/pad-map.yml)
	gamepad.hook({state$, actions});

	// M: gizmo move in edit (Qoole), otherwise minimap
	subs.push(
		keyboard.on('m')
			.pipe(withLatestFrom(state$, (ev, state) => state))
			.subscribe(state => {
				if (isEditing(state)) {
					actions.setGizmoMode('translate');
				} else {
					actions.toggle(['minimap', 'enabled']);
				}
			})
	);

	// First-person / hybrid toggle (V key) — does not change hybrid orbit math
	subs.push(
		keyboard.on('v')
			.subscribe(() => actions.toggleView())
	);

	// Free mouse-look without drag (L key)
	subs.push(
		keyboard.on('l')
			.subscribe(() => actions.toggle(['controls', 'mouseLook']))
	);

	// Virux-style free orbit around player / edit selection (O key)
	subs.push(
		keyboard.on('o')
			.subscribe(() => actions.toggleOrbitMode())
	);

	// Edit mode: click-to-select (E key)
	subs.push(
		keyboard.on('e')
			.subscribe(() => actions.toggleEditMode())
	);

	// Qoole-style gizmo modes in edit: M move, R rotate, S scale
	[
		['r', 'rotate'],
		['s', 'scale']
	].forEach(([key, mode]) => {
		subs.push(
			keyboard.on(key)
				.pipe(withLatestFrom(state$, (ev, state) => state))
				.subscribe(state => {
					if (isEditing(state)) actions.setGizmoMode(mode);
				})
		);
	});

	// Undo / redo (Ctrl/Cmd+Z, Ctrl/Cmd+Y or Shift+Z)
	subs.push(
		fromEvent(document, 'keydown').subscribe(ev => {
			if (!(ev.ctrlKey || ev.metaKey)) return;
			const key = (ev.key || '').toLowerCase();
			if (key === 'z' && !ev.shiftKey) {
				ev.preventDefault();
				actions.undo();
			} else if (key === 'y' || (key === 'z' && ev.shiftKey)) {
				ev.preventDefault();
				actions.redo();
			}
		})
	);

	const moveKeys = ['left', 'right', 'up', 'down', 'shift', 'w', 'a', 's', 'd', 'c', 'space', 'f', 'g'];
	let spaceWasDown = false;
	let fWasDown = false;
	let gWasDown = false;

	const readMove = editing => {
		const keys = keyboard.snapshot(moveKeys);
		return {
			keys,
			direction: getDirection(keys, editing),
			force: getForce(keys, editing)
		};
	};

	// Movement + crouch/run/jump/fight: poll keyboard + gamepad every frame
	subs.push(
		time.frame().pipe(
			withLatestFrom(state$, (t, state) => state)
		).subscribe(state => {
			const anim = state.editor && state.editor.anim;
			const sel = state.editor && state.editor.selection;
			const editing = isEditing(state);
			const {keys, direction: keyDir, force: keyForce} = readMove(editing);
			// Always poll so justPressed edges stay coherent across connect/edit toggles
			const padRaw = gamepad.read({state, actions});
			const pad = (!editing && state.controls.on) ? padRaw : null;

			const spaceDown = !!keys.space;
			const spacePressed = spaceDown && !spaceWasDown;
			spaceWasDown = spaceDown;
			const fDown = !editing && !!keys.f;
			const fPressed = fDown && !fWasDown;
			fWasDown = fDown;
			const gDown = !editing && !!keys.g;
			const gPressed = gDown && !gWasDown;
			gWasDown = gDown;

			const padJump = pad && pad.jump && pad.jump.justPressed;
			const padPunch = pad && pad.punch && pad.punch.justPressed;
			const padKick = pad && pad.kick && pad.kick.justPressed;
			const crouching = !!(keys.c || (pad && pad.crouch && pad.crouch.pressed));
			const running = !!(keys.shift || (pad && pad.run && pad.run.pressed));

			if (crouching !== !!state.player.crouching) {
				actions.set(['player', 'crouching'], crouching);
			}
			if (running !== !!state.player.running) {
				actions.set(['player', 'running'], running);
			}

			if (anim && anim.paused && sel && sel.kind === 'player') {
				if (state.player.force !== 0) {
					actions.set('player', {force: 0, direction: [0, 0, 0]});
				}
				return;
			}

			const punchPressed = fPressed || padPunch;
			const kickPressed = gPressed || padKick;
			if (punchPressed) actions.startAttack('punch');
			if (kickPressed) actions.startAttack('kick');
			if (state.player.attacking || punchPressed || kickPressed) {
				actions.tickAttack();
			}

			const jumpPressed = spacePressed || padJump;
			if (jumpPressed && !state.player.attacking) {
				actions.startJump();
			}
			if (state.player.jumping || jumpPressed) {
				actions.tickJump();
			}

			const padMove = gamepad.getPadMove(pad, running, crouching);
			const direction = padMove ? padMove.direction : keyDir;
			const force = padMove ? padMove.force : keyForce;

			// Kick plants in place; punches can walk
			const kicking = kickPressed ||
				(state.player.attacking && state.player.attackMove === 'kick');
			const moveForce = kicking ? 0 : force;
			if (moveForce > 0) {
				actions.move(direction, moveForce);
			}
			if (moveForce !== state.player.force ||
				direction.join(',') !== (state.player.direction || []).join(',')) {
				actions.set('player', {force: moveForce, direction});
			}

			// Right stick look — only if the pad map exposes look axes (not on Sega 6-button)
			if (pad && pad.lookX != null && pad.lookY != null &&
				state.camera.mode !== 'orbit' &&
				!(state.editor && state.editor.gizmoDragging) &&
				(Math.abs(pad.lookX) > 0 || Math.abs(pad.lookY) > 0)) {
				actions.set(['player', 'rotation'],
					Number((
						(state.camera.range.h + state.player.rotation -
							pad.lookX * LOOK_SENS) % state.camera.range.h))
				);
				if (state.camera.view === 'first') {
					const pitch = Math.max(-85, Math.min(85,
						(state.camera.pitch || 0) - pad.lookY * LOOK_SENS
					));
					actions.set(['camera', 'pitch'], pitch);
				}
			}
		})
	);

	const looking = state =>
		state.viewport.mouse.down ||
		(state.controls.mouseLook && state.viewport.mouse.overCanvas);

	// Mouse look: yaw updates player facing; pitch only in first-person
	// With controls.mouseLook, works on move over canvas without holding button
	subs.push(
		time.frame().pipe(
			withLatestFrom(state$, (t, state) => state),
			distinctUntilChanged((a, b) =>
				a.viewport.mouse.changeX === b.viewport.mouse.changeX &&
				a.viewport.mouse.changeY === b.viewport.mouse.changeY &&
				a.viewport.mouse.down === b.viewport.mouse.down &&
				a.viewport.mouse.overCanvas === b.viewport.mouse.overCanvas &&
				a.camera.view === b.camera.view &&
				a.controls.mouseLook === b.controls.mouseLook
			),
			filter(state => looking(state) &&
				state.camera.mode !== 'orbit' &&
				!(state.editor && state.editor.gizmoDragging) &&
				(state.viewport.mouse.changeX !== 0 || state.viewport.mouse.changeY !== 0))
		).subscribe(state => {
			actions.set(['player', 'rotation'],
				Number((
					(state.camera.range.h + state.player.rotation -
						state.viewport.mouse.changeX * 0.3) % state.camera.range.h))
			);
			if (state.camera.view === 'first') {
				const pitch = Math.max(-85, Math.min(85,
					(state.camera.pitch || 0) - state.viewport.mouse.changeY * 0.3
				));
				actions.set(['camera', 'pitch'], pitch);
			}
		})
	);

	unhook = () => {
		subs.forEach(sub => sub.unsubscribe());
		cameraControl.unhook();
		gamepad.unhook();
	};
};

module.exports = {
	hook,
	unhook: () => unhook()
};
