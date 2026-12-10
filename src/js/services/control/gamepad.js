'use strict';

// util
const gamepadUtil = require('../../util/gamepad');

// map — physical control → action (see config/pad-map.yml; ide-style)
const padMapYml = require('../../../../config/pad-map.yml');

/** Invert yaml (control → action) into createReader's action → bind map. */
const toActionMap = yml => {
	const map = Object.create(null);
	const buttons = (yml && yml.buttons) || {};
	Object.keys(buttons).forEach(btn => {
		map[buttons[btn]] = {button: btn};
	});
	const axes = (yml && yml.axes) || {};
	Object.keys(axes).forEach(axis => {
		const conf = axes[axis];
		if (typeof conf === 'string') {
			map[conf] = {axis};
			return;
		}
		if (conf && conf.action) {
			map[conf.action] = {axis, invert: !!conf.invert};
		}
	});
	return map;
};

const actionMap = toActionMap(padMapYml);
const deadzone = padMapYml && padMapYml.deadzone != null ? padMapYml.deadzone : 0.25;
const readPad = gamepadUtil.createReader(actionMap, {deadzone});

const getPadMove = (pad, running, crouching) => {
	if (!pad) return null;
	let x = pad.moveX || 0;
	let z = pad.moveZ || 0;
	if (pad.dpadLeft && pad.dpadLeft.pressed) x += 1;
	if (pad.dpadRight && pad.dpadRight.pressed) x -= 1;
	if (pad.dpadUp && pad.dpadUp.pressed) z += 1;
	if (pad.dpadDown && pad.dpadDown.pressed) z -= 1;
	const mag = Math.min(1, Math.hypot(x, z));
	if (mag <= 0) return null;
	return {
		direction: [x / mag, 0, z / mag],
		force: (running ? 0.32 : 0.1) * (crouching ? 0.5 : 1) * mag
	};
};

let unhookFn = () => {};
let lastPadDebug = '';
let lastPadEvent = null;
let lastRescanAt = 0;

const publishDebug = (state, mapped, actions) => {
	if (!(state.controls && state.controls.gamepad)) {
		lastPadDebug = '';
		return;
	}
	const rescanAt = state.gamepad && state.gamepad.rescanAt;
	if (rescanAt && rescanAt !== lastRescanAt) {
		lastRescanAt = rescanAt;
		lastPadDebug = '';
	}
	const snapshot = {
		pads: gamepadUtil.present(),
		mapped,
		active: !!(mapped && state.controls.on && !(state.editor && state.editor.enabled)),
		probe: gamepadUtil.probe(),
		lastEvent: lastPadEvent,
		rescanAt: rescanAt || 0
	};
	const key = JSON.stringify(snapshot);
	if (key === lastPadDebug) return;
	lastPadDebug = key;
	actions.set('gamepad', snapshot);
};

/**
 * Poll mapped pad once per call. Pass {state, actions} so the open
 * Gamepad debug panel stays in sync without a second createReader.
 */
const read = (ctx) => {
	const mapped = readPad();
	if (ctx && ctx.state && ctx.actions) {
		publishDebug(ctx.state, mapped, ctx.actions);
	}
	return mapped;
};

const hook = ({state$, actions}) => {
	const subs = [];

	subs.push(
		gamepadUtil.connections().subscribe(ev => {
			lastPadEvent = {
				type: ev.type,
				id: ev.id,
				index: ev.index,
				at: Date.now()
			};
			lastPadDebug = '';
		})
	);

	unhookFn = () => {
		subs.forEach(sub => sub.unsubscribe());
	};
};

module.exports = {
	hook,
	unhook: () => unhookFn(),
	read,
	getPadMove,
	actionMap
};
