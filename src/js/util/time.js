'use strict';

// lib
const { Observable } = require('rxjs');
const { filter, share, withLatestFrom } = require('rxjs/operators');

const raf = require('raf');

// One shared RAF stream for the whole app. Previous frame() created a new
// infinite raf loop per call with no teardown — HMR re-hooks stacked them.
let sharedFrame$ = null;

const frame = () => {
	if (!sharedFrame$) {
		sharedFrame$ = new Observable(obs => {
			let alive = true;
			const loop = dt => {
				if (!alive) return;
				obs.next(dt);
				raf(loop);
			};
			raf(loop);
			return () => {
				alive = false;
			};
		}).pipe(
			filter(dt => dt !== 0),
			share()
		);
	}
	return sharedFrame$;
};

const loop = (state$, node) => frame(node).pipe(withLatestFrom(state$, (dt, state) => ({dt, state})));

module.exports = {
	frame,
	loop
};
