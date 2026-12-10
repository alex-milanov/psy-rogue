
// lib
const { map, distinctUntilChanged, filter } = require('rxjs/operators');

// iblokz
const vdom = require('iblokz-snabbdom-helpers');
const {obj} = require('iblokz-data');
const {createState, dispatch} = require('iblokz-state');

// actions and state
const actionsTree = require('./actions');
const {actions, state$} = createState(actionsTree);
const ui = require('./ui');

// services
const game = require('./services/game');
const scene = require('./services/scene');
const viewport = require('./services/viewport.js');
const audio = require('./services/audio');
const control = require('./services/control');
const minimap = require('./services/minimap');

// Runtime AI guards are owned by the level document — seed from level.guards
dispatch(state => ({
	...state,
	game: {
		...state.game,
		guards: actionsTree.level.toGameGuards(state.level.guards)
	}
}));

const equals = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Log actions for debugging
actions.stream
	.pipe(
		filter(action => action.path && ['game', 'viewport.mouse', 'gamepad'].indexOf(
			[].concat(action.payload[0]).join('.')
		) === -1)
	)
	.subscribe(action => console.log(action.path.join('.'), 	[].concat(action.payload[0]).join('.'),action.payload));

// logging
state$
	.pipe(
		map(state => obj.filter(state, key => ['game', 'viewport'].indexOf(key) === -1)),
		distinctUntilChanged(
			(a, b) => equals(
				obj.filter(a, key => ['game', 'viewport'].indexOf(key) === -1),
				obj.filter(b, key => ['game', 'viewport'].indexOf(key) === -1)
			)
		)
	)
	.subscribe(state => console.log(state));

// services
game.hook({state$, actions});
minimap.hook({state$, actions});
scene.hook({state$, actions, minimap});
viewport.hook({state$, actions});
audio.hook({state$, actions});
control.hook({state$, actions});

// state -> ui
const ui$ = state$.pipe(map(state => ui({state, actions})));
const patchSubscription = vdom.patchStream(ui$, '#ui');

// Parcel HMR — entry dispose/accept (synthwave-visualizer pattern).
// Per-service hot.accept does not reliably refresh nested requires in Parcel;
// snapshot state, tear everything down, re-run the module, then restore.
if (module.hot) {
	module.hot.dispose(data => {
		data.state = state$.getValue();
		control.unhook();
		scene.unhook();
		game.unhook();
		minimap.unhook();
		viewport.unhook();
		audio.unhook();
		if (patchSubscription && patchSubscription.unsubscribe) {
			patchSubscription.unsubscribe();
		}
		state$.complete();
		if (ui$ && ui$.complete) ui$.complete();
	});
	module.hot.accept(() => {
		const prev = module.hot.data && module.hot.data.state;
		if (prev) dispatch(() => prev);
	});
}
