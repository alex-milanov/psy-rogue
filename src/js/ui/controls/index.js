'use strict';

// dom
const {
	header, h1, section, button, span, canvas,
	form, input, label, legend, fieldset, div, i
} = require('iblokz-snabbdom-helpers');
// components
// const counter = require('./counter');

const levelGen = require('../../util/levelGen');
const levelGenDebug = require('../../util/levelGenDebug');

const {obj} = require('iblokz-data');

const isBrave = () =>
	typeof navigator !== 'undefined' &&
	(!!navigator.brave || /Brave/i.test(navigator.userAgent));

const inputControl = ({title, type, value, path}, actions) => div([
	label({style: {paddingLeft: ((path.length - 2) * 10 + 'px')}}, title),
	input({
		attrs: {
			type
		},
		on: {
			input: ev => actions.set(path, type === 'number'
				? parseFloat(ev.target.value)
				: ev.target.value
			)
		},
		props: {
			value
		}
	})
]);

const toggleControl = (path, value, actions) => div('.toggle', {
	on: {click: () => actions.toggle(path)}
}, [
	i('.fa', {class: {'fa-square-o': !value, 'fa-check-square-o': value}}),
	path.slice(-1).pop()
]);

const isPlainObject = value =>
	value !== null && typeof value === 'object' && !Array.isArray(value);

const parseFields = (data, path, actions) => {
	if (!isPlainObject(data)) return [];
	return Object.keys(data)
		.reduce((fields, field) => {
			const value = data[field];
			// typeof null === 'object' — skip null/arrays; only nest plain objects
			if (isPlainObject(value)) {
				return [].concat(fields, div([].concat(
					label({style: {paddingLeft: ((path.length - 1) * 10 + 'px')}}, field),
					parseFields(value, [].concat(path, field), actions)
				)));
			}
			if (typeof value === 'boolean') {
				return [].concat(fields, toggleControl([].concat(path, field), value, actions));
			}
			if (value === null || value === undefined) {
				return fields;
			}
			return [].concat(fields, inputControl({
				title: field,
				type: typeof value === 'number' ? 'number' : 'text',
				value,
				path: [].concat(path, field)
			}, actions));
		}, []);
};

module.exports = ({state, actions}) => form('.controls', [
	fieldset([
		legend('Music'),
		div('.toggle', {
			on: {click: () => actions.toggle(['audio', 'playing'])}
		}, [
			i('.fa', {
				class: {
					'fa-pause': !!(state.audio && state.audio.playing),
					'fa-play': !(state.audio && state.audio.playing)
				}
			}),
			(state.audio && state.audio.playing) ? ' playing' : ' paused'
		])
	]),
	fieldset([].concat(
		legend({
			on: {
				click: () => actions.toggle(['controls', 'camera'])
			}
		}, [
			i('.fa', {
				class: {
					'fa-minus-square-o': state.controls.camera,
					'fa-plus-square-o': !state.controls.camera
				}
			}),
			'Camera'
		]),
		state.controls.camera ? [].concat(
			div('.toggle', {
				on: {click: () => actions.toggleView()}
			}, [
				i('.fa', {
					class: {
						'fa-check-square-o': state.camera.view === 'first',
						'fa-square-o': state.camera.view !== 'first'
					}
				}),
				` first-person — ${state.camera.view || 'hybrid'}`
			]),
			div('.toggle', {
				on: {click: () => actions.toggleOrbitMode()}
			}, [
				i('.fa', {
					class: {
						'fa-check-square-o': state.camera.mode === 'orbit',
						'fa-square-o': state.camera.mode !== 'orbit'
					}
				}),
				` orbit — ${state.camera.mode || 'follow'}`
			]),
			div('.toggle', {
				on: {click: () => actions.toggle(['controls', 'mouseLook'])}
			}, [
				i('.fa', {
					class: {
						'fa-check-square-o': state.controls.mouseLook,
						'fa-square-o': !state.controls.mouseLook
					}
				}),
				' mouse-look without drag'
			]),
			parseFields({
				distance: state.camera.distance,
				followPlayer: state.camera.followPlayer,
				angle: state.camera.angle,
				pitch: state.camera.pitch,
				eyeHeight: state.camera.eyeHeight,
				fovFirst: state.camera.fovFirst
			}, ['camera'], actions)
		) : []
	)),
	fieldset([
		legend('Viewport'),
		div(`Size: ${state.viewport.screen.width} x ${state.viewport.screen.height}`),
		div(`Mouse: ${state.viewport.mouse.x} x ${state.viewport.mouse.y}`)
	]),
	fieldset([].concat(
		legend('Player Debug'),
		div(`Position: [${state.player.position.map(v => v.toFixed(1)).join(', ')}]`),
		div(`Rotation: ${state.player.rotation.toFixed(1)}°`),
		div(`Direction: [${state.player.direction.join(', ')}]`),
		state.camera && state.camera.angle 
			? div(`Camera: [${state.camera.angle.x.toFixed(1)}°, ${state.camera.angle.y.toFixed(1)}°]`)
			: div(),
		div(`Force: ${(state.player.force * 100).toFixed(0)}%`),
		div(`Crouching: ${state.player.crouching ? 'Yes' : 'No'}`),
		// Tile readout only for real grid levels (audition uses a stub map)
		(!(state.level.mode === 'audition') && state.level.map && state.level.map[0])
			? (() => {
				const row = parseInt(
					(state.player.position[2] - 2.5) / 5 + state.level.map.length / 2, 10
				);
				const col = parseInt(
					(state.player.position[0] - 2.5) / 5 + state.level.map[0].length / 2, 10
				);
				const cell = state.level.map[row] && state.level.map[row][col];
				if (cell == null) return div('Tile: (off map)');
				return div(`Tile: ${row} x ${col}: ${['grass', 'pavement'][cell] || cell}`);
			})()
			: div()
	)),
	fieldset([].concat(
		legend('Level Controls'),
		div(`Current: ${state.level.name || 'Grid-based Level'}`),
		div('.toggle', {
			on: {click: () => actions.toggleEditMode()}
		}, [
			i('.fa', {
				class: {
					'fa-check-square-o': state.editor && state.editor.enabled,
					'fa-square-o': !(state.editor && state.editor.enabled)
				}
			}),
			' edit mode — click to select'
		]),
		state.editor && state.editor.enabled
			? div(state.editor.selection
				? `Selected: ${state.editor.selection.kind}` +
					(state.editor.selection.grid
						? ` @ ${state.editor.selection.grid.row},${state.editor.selection.grid.col}`
						: '') +
					(state.editor.selection.assetId != null
						? ` (asset ${state.editor.selection.assetId})`
						: '') +
					(state.editor.selection.guardId
						? ` (${state.editor.selection.guardId})`
						: '') +
					` [${state.editor.selection.position.join(', ')}]`
				: 'Click an object in the view to select it')
			: [],
		state.editor && state.editor.selection
			? button(`[type="button"]`, {
				on: {click: () => actions.selectObject(null)}
			}, 'Clear selection')
			: [],
		state.editor && state.editor.enabled && state.editor.selection
			? div([
				div('Gizmo'),
				div('.toggle', {
					on: {click: () => actions.setGizmoMode('translate')}
				}, [
					i('.fa', {
						class: {
							'fa-check-square-o': state.editor.gizmoMode === 'translate',
							'fa-square-o': state.editor.gizmoMode !== 'translate'
						}
					}),
					' move (M)'
				]),
				div('.toggle', {
					on: {click: () => actions.setGizmoMode('rotate')}
				}, [
					i('.fa', {
						class: {
							'fa-check-square-o': state.editor.gizmoMode === 'rotate',
							'fa-square-o': state.editor.gizmoMode !== 'rotate'
						}
					}),
					' rotate (R)'
				]),
				div('.toggle', {
					on: {click: () => actions.setGizmoMode('scale')}
				}, [
					i('.fa', {
						class: {
							'fa-check-square-o': state.editor.gizmoMode === 'scale',
							'fa-square-o': state.editor.gizmoMode !== 'scale'
						}
					}),
					' scale (S)'
				])
			])
			: [],
		button(`[type="button"]`, {
			on: {
				click: () => {
					const levelData = levelGen.generateCompound({
						gridSize: 29,
						tileSize: 5,
						buildingCount: 3,
						density: 1.0
					});
					console.log(levelGenDebug.gridToASCII(levelData));
					console.log('Player Start:', levelData.playerStart);
					console.log('Guards:', levelData.guards);
					actions.level.load(
						levelData.map,
						levelData.assets,
						levelData.playerStart,
						levelData.guards,
						'procedural'
					);
				}
			}
		}, 'Load Procedural Level'),
		div(`Level: ${state.level.name || '(unnamed)'}`),
		button(`[type="button"]`, {
			on: {click: () => actions.level.save()}
		}, 'Save Level JSON'),
		button(`[type="button"]`, {
			on: {click: () => actions.level.open()}
		}, 'Open Level JSON'),
		button(`[type="button"]`, {
			on: {click: () => actions.level.loadParked('grid-default')}
		}, 'Load parked grid-default'),
		button(`[type="button"]`, {
			on: {click: () => actions.level.loadParked('cyber-audition')}
		}, 'Cyberpunk asset audition'),
		button(`[type="button"]`, {
			on: {click: () => actions.undo()}
		}, 'Undo'),
		button(`[type="button"]`, {
			on: {click: () => actions.redo()}
		}, 'Redo')
	)),
	fieldset([].concat(
		legend({
			on: {
				click: () => actions.toggle(['controls', 'hotkeys'])
			}
		}, [
			i('.fa', {
				class: {
					'fa-minus-square-o': state.controls.hotkeys,
					'fa-plus-square-o': !state.controls.hotkeys
				}
			}),
			'Hotkeys'
		]),
		state.controls.hotkeys ? [
			div('WASD / arrows — move (edit: arrows only)'),
			div('Shift — run'),
			div('C — crouch'),
			div('Space — jump · F — punch · G — kick'),
			div('M30: D-pad move · A jump · B punch · C kick'),
			div('M30: L crouch · R sprint · (X/Y/Z free)'),
			div('M — minimap (edit: gizmo move)'),
			div('V — first-person'),
			div('L — mouse-look (no drag)'),
			div('O — free orbit'),
			div('E — edit mode'),
			div('M / R / S — gizmo move / rotate / scale (edit)'),
			div('Ctrl+Z / Ctrl+Y — undo / redo'),
			div('Drag — look / orbit'),
			div('Scroll — zoom')
		] : []
	)),
	fieldset('.gamepad-debug', [].concat(
		legend({
			on: {
				click: () => actions.toggle(['controls', 'gamepad'])
			}
		}, [
			i('.fa', {
				class: {
					'fa-minus-square-o': state.controls.gamepad,
					'fa-plus-square-o': !state.controls.gamepad
				}
			}),
			'Gamepad'
		]),
		state.controls.gamepad ? gamepadDebugPanel(state, actions) : []
	))
]);

const fmtAxis = v => (Math.round((v || 0) * 100) / 100).toFixed(2);

// ui = f(state) — live pad data comes from services/control/gamepad → state.gamepad
const gamepadDebugPanel = (state, actions) => {
	const gp = state.gamepad || {};
	const pads = gp.pads || [];
	const probe = gp.probe || {};
	const last = gp.lastEvent;
	const probeRows = [
		div(`API: ${probe.api ? 'yes' : 'NO'} · secure: ${probe.secureContext ? 'yes' : 'NO'}`),
		div(`origin: ${probe.origin || '?'}`),
		div(`slots: ${probe.slotCount != null ? probe.slotCount : '?'} · present: ${probe.presentCount != null ? probe.presentCount : 0}`),
		last
			? div(`event: ${last.type}${last.id ? ` · ${last.id}` : ''}`)
			: div('event: (none yet — focus tab, press a button)'),
		button({
			attrs: {type: 'button'},
			on: {
				click: ev => {
					ev.preventDefault();
					actions.set(['gamepad', 'rescanAt'], Date.now());
				}
			}
		}, 'Rescan pad'),
		isBrave() ? div('.warn',
			'Brave: try Shields down for this site, or test in Chromium/Firefox.'
		) : []
	];
	if (!pads.length) {
		return [].concat(
			probeRows,
			div('No pad in getGamepads() yet.')
		);
	}
	return [].concat(
		probeRows,
		div(`Active in control: ${gp.active ? 'yes' : 'no'}`),
		pads.map(pad => div('.pad', [].concat(
			div(`.pad-id`, `#${pad.index} ${pad.id}`),
			div(`mapping: ${pad.mapping || '(none)'} · connected: ${pad.connected}`),
			div('.axes', `axes: ${(pad.axes || []).map(fmtAxis).join('  ')}`),
			div('.buttons', (pad.buttons || []).map((btn, i) =>
				span(`.btn${btn.pressed ? '.pressed' : ''}`, `${i}`)
			))
		))),
		gp.mapped ? mappedDebug(gp.mapped) : div('Mapped: (none)')
	);
};

const mappedDebug = mapped => {
	const rows = Object.keys(mapped)
		.filter(k => !['id', 'index', 'mapping'].includes(k))
		.map(k => {
			const v = mapped[k];
			if (v && typeof v === 'object' && 'pressed' in v) {
				const on = v.pressed ? 'ON' : 'off';
				const edge = v.justPressed ? ' ↓' : '';
				return div(`.map-row${v.pressed ? '.on' : ''}`, `${k}: ${on}${edge} (${fmtAxis(v.value)})`);
			}
			const n = typeof v === 'number' ? v : 0;
			return div(`.map-row${Math.abs(n) > 0 ? '.on' : ''}`, `${k}: ${fmtAxis(n)}`);
		});
	return [].concat(
		div(`.pad-id`, `mapped #${mapped.index} ${mapped.id || ''}`),
		div(`mapping: ${mapped.mapping || '(none)'}`),
		rows
	);
};

