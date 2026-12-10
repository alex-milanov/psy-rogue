'use strict';

const {toDocument, downloadDocument, pickJsonFile} = require('../../util/levelIO');
const history = require('./history');

// Boot / audition set — parked grid stays in assets/levels/grid-default.json
const cyberAudition = require('../../../assets/levels/cyber-audition.json');

const toGameGuards = (guards) =>
	(guards || []).map(g => ({
		id: g.id,
		position: [...(g.startPos || g.position || [0, 0.2, 0])],
		rotation: g.rotation || 0,
		route: g.route || [g.startPos || g.position || [0, 0.2, 0]],
		routeIndex: g.routeIndex || 0,
		mode: g.mode || 'idle',
		frame: g.frame || 0
	}));

const initial = {
	needsReload: false,
	name: cyberAudition.name,
	mode: cyberAudition.mode || null,
	map: cyberAudition.map,
	assets: cyberAudition.assets,
	props: cyberAudition.props || [],
	playerStart: cyberAudition.playerStart || null,
	guards: cyberAudition.guards || []
};

const load = (map, assets, playerStart, guards, name, props, mode) => state => {
	history.clear();
	const nextPlayer = playerStart && playerStart.pos
		? {
			...state.player,
			position: [...playerStart.pos],
			rotation: playerStart.rotation != null ? playerStart.rotation : state.player.rotation
		}
		: state.player;
	const gameGuards = toGameGuards(guards);
	return {
		...state,
		player: nextPlayer,
		game: {
			...state.game,
			guards: gameGuards
		},
		level: {
			...state.level,
			map,
			assets,
			props: props || [],
			mode: mode || null,
			needsReload: true,
			playerStart,
			guards: guards || [],
			name: name || state.level.name || null
		}
	};
};

const applyDocument = data => {
	if (!data || !data.map || !data.assets) {
		console.warn('Invalid level JSON', data);
		return s => s;
	}
	const levelName = (data.name || 'level').replace(/\.json$/i, '');
	return load(
		data.map,
		data.assets,
		data.playerStart,
		data.guards,
		levelName,
		data.props || [],
		data.mode || null
	);
};

/** Side-effect download of current level document (runs when reducer applies). */
const save = () => state => {
	downloadDocument(toDocument(state));
	return state;
};

/**
 * File picker → load. Returns a Promise of a state patcher
 * (iblokz-state adapt() accepts thenables).
 */
const open = () => pickJsonFile()
	.then(({name, data}) => {
		if (!data || !data.map || !data.assets) {
			console.warn('Invalid level JSON', data);
			return s => s;
		}
		const levelName = (data.name || name || 'level').replace(/\.json$/i, '');
		data = {...data, name: levelName};
		return applyDocument(data);
	})
	.catch(err => {
		console.warn('Level open cancelled or failed', err);
		return s => s;
	});

/** Fetch a parked level from `assets/levels/<id>.json`. */
const loadParked = id => () =>
	fetch(`assets/levels/${id}.json`)
		.then(res => {
			if (!res.ok) throw new Error(`Level ${id}: ${res.status}`);
			return res.json();
		})
		.then(applyDocument)
		.catch(err => {
			console.warn('loadParked failed', id, err);
			return s => s;
		});

module.exports = {
	initial,
	load,
	save,
	open,
	loadParked,
	applyDocument,
	toGameGuards
};
