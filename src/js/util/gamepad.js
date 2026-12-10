'use strict';

const { map, distinctUntilChanged, share, startWith } = require('rxjs/operators');
const { fromEvent, merge } = require('rxjs');

const time = require('./time');

// W3C standard indices + 8BitDo M30 X-Input names (Start+X).
// M30 quirk (official FAQ): L→LB, R→LT, Z→RB, C→RT — not L/R→bumpers.
const STANDARD = {
	buttons: {
		a: 0, b: 1, x: 2, y: 3,
		l: 4, // LB
		z: 5, // RB  (face Z, not right shoulder)
		r: 6, // LT  (right shoulder — analog)
		c: 7, // RT  (face C — analog)
		lb: 4, rb: 5, lt: 6, rt: 7,
		select: 8, start: 9,
		l3: 10, r3: 11,
		up: 12, down: 13, left: 14, right: 15
	},
	axes: {
		lx: 0, ly: 1, rx: 2, ry: 3
	}
};

const padsEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const parsePad = pad => pad && ({
	axes: Array.from(pad.axes || []),
	buttons: Array.from(pad.buttons || []).map(button => ({
		pressed: !!button.pressed,
		touched: !!button.touched,
		value: button.value
	})),
	connected: !!pad.connected,
	id: pad.id,
	index: pad.index,
	mapping: pad.mapping || '',
	timestamp: pad.timestamp
}) || null;

const rawList = () => {
	if (typeof navigator === 'undefined') return [];
	const getter = navigator.getGamepads || navigator.webkitGetGamepads;
	if (!getter) return [];
	try {
		return Array.from(getter.call(navigator) || []);
	} catch (err) {
		return [];
	}
};

const list = () => rawList().map(parsePad);

const present = () => list().filter(Boolean);

const connected = () => present().filter(pad => pad.connected);

const pickPad = (pads, padIndex) => {
	const pool = (pads && pads.length ? pads : present()).filter(Boolean);
	if (padIndex != null) {
		const byIndex = pool.find(p => p.index === padIndex);
		if (byIndex) return byIndex;
		if (pool[padIndex]) return pool[padIndex];
	}
	return connected()[0] || pool[0] || null;
};

const changes = () => time.frame()
	.pipe(
		map(list),
		distinctUntilChanged(padsEqual),
		share()
	);

const applyDeadzone = (value, deadzone) =>
	Math.abs(value) < deadzone ? 0 : value;

const createReader = (actionMap, opts = {}) => {
	const profile = opts.profile || STANDARD;
	const deadzone = opts.deadzone != null ? opts.deadzone : 0.25;
	const padIndex = opts.index;
	const prev = Object.create(null);

	return () => {
		const pad = pickPad(present(), padIndex);
		if (!pad) {
			Object.keys(prev).forEach(k => { prev[k] = false; });
			return null;
		}

		const out = {
			id: pad.id,
			index: pad.index,
			mapping: pad.mapping
		};

		Object.keys(actionMap).forEach(action => {
			const bind = actionMap[action];
			if (bind.button != null) {
				const idx = profile.buttons[bind.button];
				const btn = (idx != null && pad.buttons[idx]) || { pressed: false, value: 0 };
				const pressed = !!btn.pressed || btn.value > 0.5;
				const justPressed = pressed && !prev[action];
				prev[action] = pressed;
				out[action] = { pressed, justPressed, value: btn.value };
				return;
			}
			if (bind.axis != null) {
				const idx = profile.axes[bind.axis];
				let v = (idx != null && pad.axes[idx]) || 0;
				v = applyDeadzone(v, deadzone);
				if (bind.invert) v = -v;
				out[action] = v;
			}
		});

		return out;
	};
};

const probe = () => {
	const raw = rawList();
	const slots = raw.map((pad, i) => pad
		? {
			index: i,
			id: pad.id,
			connected: !!pad.connected,
			mapping: pad.mapping || '',
			buttons: pad.buttons.length,
			axes: pad.axes.length
		}
		: null);
	return {
		api: !!(navigator.getGamepads || navigator.webkitGetGamepads),
		secureContext: typeof window !== 'undefined' ? !!window.isSecureContext : false,
		origin: typeof location !== 'undefined' ? location.origin : '',
		slotCount: raw.length,
		slots,
		presentCount: slots.filter(Boolean).length
	};
};

const connections = () => {
	if (typeof window === 'undefined') {
		return time.frame().pipe(map(() => probe()), share());
	}
	return merge(
		fromEvent(window, 'gamepadconnected'),
		fromEvent(window, 'gamepaddisconnected')
	).pipe(
		map(ev => ({
			type: ev.type,
			id: ev.gamepad && ev.gamepad.id,
			index: ev.gamepad && ev.gamepad.index,
			probe: probe()
		})),
		startWith({ type: 'init', id: null, index: null, probe: probe() }),
		share()
	);
};

module.exports = {
	STANDARD,
	list,
	present,
	connected,
	pickPad,
	probe,
	connections,
	changes,
	createReader
};
