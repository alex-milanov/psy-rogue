'use strict';

// lib
const { withLatestFrom } = require('rxjs/operators');

// util
const time = require('../../util/time');

// Guard AI and game logic
// Runtime guard AI state — seeded from level.guards on boot / level.load
// (see actions/level toGameGuards). Keep empty here; index syncs from level.
const initial = {
	guards: []
};

const updateGuard = (guard) => {
	if (guard.mode === 'idle') {
		guard.frame++;
		if (guard.frame >= 60) { // Wait 60 frames (1 second at 60fps)
			guard.mode = 'walk';
			guard.frame = 0;
		}
	} else if (guard.mode === 'walk') {
		// Move towards next waypoint
		const target = guard.route[guard.routeIndex];
		const dx = target[0] - guard.position[0];
		const dz = target[2] - guard.position[2];
		const distance = Math.sqrt(dx * dx + dz * dz);
		
		// Update rotation to face target
		guard.rotation = Math.atan2(dx, dz);
		
		if (distance < 0.12) {
			// Reached waypoint
			guard.position = [...target];
			guard.routeIndex++;
			
			if (guard.routeIndex >= guard.route.length) {
				// End of route, reverse direction
				guard.route = [...guard.route].reverse();
				guard.routeIndex = 1; // Next waypoint after current
			}
			guard.mode = 'idle';
			guard.frame = 0;
		} else {
			// Move towards target
			const speed = 0.08;
			const ratio = Math.min(speed / distance, 1);
			guard.position[0] += dx * ratio;
			guard.position[2] += dz * ratio;
		}
	}
	
	return guard;
};

const isGuardActionPaused = (state, guardId) => {
	const anim = state.editor && state.editor.anim;
	const sel = state.editor && state.editor.selection;
	return !!(anim && anim.paused && sel && sel.kind === 'guard' && sel.guardId === guardId);
};

const loop = ({state}) => {
	const guards = state.game.guards.map(guard =>
		isGuardActionPaused(state, guard.id) ? guard : updateGuard(guard)
	);
	return {guards};
};

const actions = {
	initial
};

let unhook = () => {};

const hook = ({state$, actions}) => {
	let subs = [];

	// Game loop - update guard AI
	subs.push(
		time.frame()
			.pipe(
				withLatestFrom(state$, (dt, state) => ({dt, state}))
			)
			.subscribe(({dt, state}) => {
				if (state.game) {
					const updates = loop({state});
					actions.set('game', updates);
				}
			})
	);

	unhook = () => subs.forEach(sub => sub.unsubscribe());
};

module.exports = {
	actions,
	hook,
	unhook: () => unhook()
};


