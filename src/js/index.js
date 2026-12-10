
// lib
const { map, distinctUntilChanged, filter } = require('rxjs/operators');

// iblokz
const vdom = require('iblokz-snabbdom-helpers');
const {obj, arr} = require('iblokz-data');
const {createState} = require('iblokz-state');


// actions and state
let actionsTree = require('./actions');
let {actions, state$} = createState(actionsTree);
let ui = require('./ui');
let actions$;

// services
let game = require('./services/game');
let scene = require('./services/scene');
let viewport = require('./services/viewport.js');
let audio = require('./services/audio');
let control = require('./services/control');
let minimap = require('./services/minimap');

const equals = (a, b) => {
	return JSON.stringify(a) === JSON.stringify(b);
};

// hot reloading
if (module.hot) {
	const rehookControl = () => {
		control.unhook();
		control = require('./services/control');
		control.hook({state$, actions});
		actions.stream.next(state => state);
	};

	// actions — keep live state$ (old code rebuilt createState and orphaned services)
	module.hot.accept("./actions", function() {
		actionsTree = require('./actions');
		// New action fns need a full reload; this only forces a UI pass
		actions.stream.next(state => state);
	});
	// ui
	module.hot.accept("./ui", function() {
		ui = require('./ui');
		actions.stream.next(state => state);
	});
	// control (+ gamepad) — unhook/rehook is safe; needs time.frame teardown
	module.hot.accept('./services/control', rehookControl);
	module.hot.accept('./services/control/gamepad', rehookControl);
	module.hot.accept('./services/control/camera', rehookControl);

	// Three.js scene graph cannot safely partial-HMR — dispose + rehook
	const rehookScene = () => {
		scene.unhook();
		scene = require('./services/scene');
		scene.hook({state$, actions, minimap});
		actions.stream.next(state => state);
	};
	[
		'./services/scene',
		'./services/scene/character',
		'./services/scene/level',
		'./services/scene/npcs',
		'./services/scene/camera',
		'./services/scene/gizmo',
		'./services/scene/select'
	].forEach(mod => module.hot.accept(mod, rehookScene));

	module.hot.accept('./services/game', () => {
		game.unhook();
		game = require('./services/game');
		game.hook({state$, actions});
		actions.stream.next(state => state);
	});
	module.hot.accept('./services/minimap', () => {
		minimap.unhook();
		minimap = require('./services/minimap');
		minimap.hook({state$, actions});
		actions.stream.next(state => state);
	});
	module.hot.accept('./services/viewport.js', () => {
		viewport.unhook();
		viewport = require('./services/viewport.js');
		viewport.hook({state$, actions});
		actions.stream.next(state => state);
	});
	module.hot.accept('./services/audio', () => {
		audio.unhook();
		audio = require('./services/audio');
		audio.hook({state$, actions});
		actions.stream.next(state => state);
	});
}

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
vdom.patchStream(ui$, '#ui');
