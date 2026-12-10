'use strict';

const { fromEvent, merge, Observable } = require('rxjs');
const { map, filter, scan, share, distinctUntilChanged, startWith } = require('rxjs/operators');

const {obj} = require('iblokz-data');

const keyDown$ = fromEvent(document, 'keydown');
const keyUp$ = fromEvent(document, 'keyup');
const keyAction$ = merge(keyDown$, keyUp$);

const keyAliases = {
	'ArrowUp': 'up',
	'ArrowDown': 'down',
	'ArrowLeft': 'left',
	'ArrowRight': 'right',
	' ': 'space',
	'Shift': 'shift'
};

// Physical codes stay stable with Shift (ev.key can become "W" vs "w")
const codeAliases = {
	ArrowUp: 'up',
	ArrowDown: 'down',
	ArrowLeft: 'left',
	ArrowRight: 'right',
	ShiftLeft: 'shift',
	ShiftRight: 'shift',
	KeyW: 'w',
	KeyA: 'a',
	KeyS: 's',
	KeyD: 'd',
	KeyC: 'c',
	KeyF: 'f',
	KeyG: 'g',
	Space: 'space'
};

const parseKey = ev =>
	codeAliases[ev.code] ||
	keyAliases[ev.key] ||
	(typeof ev.key === 'string' ? ev.key.toLowerCase() : '') ||
	null;

// Shared synchronous pressed set — source of truth for movement (avoids stuck keys)
const pressed = new Set();

const syncKey = (ev, isDown) => {
	const key = parseKey(ev);
	if (!key) return null;
	if (isDown) pressed.add(key);
	else pressed.delete(key);
	// Both shift keys map to 'shift'; clear only when neither is down
	if (key === 'shift' && !isDown) {
		// if the other shift is still held, keep shift pressed
		// (can't know easily without tracking codes; track codes separately)
	}
	return key;
};

const shiftCodes = new Set();

fromEvent(document, 'keydown').subscribe(ev => {
	if (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
		shiftCodes.add(ev.code);
		pressed.add('shift');
		return;
	}
	syncKey(ev, true);
});

fromEvent(document, 'keyup').subscribe(ev => {
	if (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
		shiftCodes.delete(ev.code);
		if (shiftCodes.size === 0) pressed.delete('shift');
		return;
	}
	syncKey(ev, false);
});

fromEvent(window, 'blur').subscribe(() => {
	pressed.clear();
	shiftCodes.clear();
});

const isPressed = key => pressed.has(key);

const snapshot = keyList => {
	const keys = {};
	keyList.forEach(key => { keys[key] = pressed.has(key); });
	return keys;
};

const watch = keyList => merge(
	keyAction$.pipe(map(ev => ({src: 'key', ev}))),
	fromEvent(window, 'blur').pipe(map(() => ({src: 'blur'})))
).pipe(
	map(msg => {
		if (msg.src === 'blur') {
			return keyList.reduce((acc, key) => obj.patch(acc, key, false), {});
		}
		return snapshot(keyList);
	}),
	// always emit after key events / blur (snapshot reflects sync set)
	startWith(snapshot(keyList)),
	distinctUntilChanged((a, b) =>
		keyList.every(key => !!a[key] === !!b[key])
	),
	share()
);

const on = key => keyDown$.pipe(filter(ev => parseKey(ev) === key));

module.exports = {
	watch,
	on,
	isPressed,
	snapshot,
	parseKey
};
