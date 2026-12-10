'use strict';

const {distinctUntilChanged, map} = require('rxjs/operators');

const a = require('../../util/audio');

/** Grooves ambient project layers (independent loop lengths → layered Web Audio). */
const BGM_LAYERS = [
	{url: 'assets/samples/ambient-grooves/bass.ogg', gain: 0.68},
	{url: 'assets/samples/ambient-grooves/texture.ogg', gain: 0.54},
	{url: 'assets/samples/ambient-grooves/piano.ogg', gain: 0.22}
];
const BGM_MASTER = 0.45;

const decodeUrl = url => fetch(url)
	.then(res => {
		if (!res.ok) throw new Error(`bgm fetch failed: ${url}`);
		return res.arrayBuffer();
	})
	.then(buf => new Promise((resolve, reject) => {
		a.context.decodeAudioData(buf, resolve, reject);
	}));

let masterGain = null;
let layerSources = [];
let layerGains = [];
let buffersCache = null;
let unlockHandler = null;
let layersRunning = false;
let unhook = () => {};

const stopLayers = () => {
	layerSources.forEach(src => {
		try {
			src.stop(0);
		} catch (e) { /* already stopped */ }
		try {
			src.disconnect();
		} catch (e) { /* noop */ }
	});
	layerGains.forEach(g => {
		try {
			g.disconnect();
		} catch (e) { /* noop */ }
	});
	layerSources = [];
	layerGains = [];
	layersRunning = false;
};

const ensureMaster = () => {
	if (masterGain) return masterGain;
	masterGain = a.context.createGain();
	masterGain.gain.value = 0;
	masterGain.connect(a.context.destination);
	return masterGain;
};

const startLayers = buffers => {
	if (layersRunning || !buffers) return;
	stopLayers();
	const master = ensureMaster();
	layerSources = [];
	layerGains = [];
	buffers.forEach(({buffer, gain}) => {
		const src = a.context.createBufferSource();
		src.buffer = buffer;
		src.loop = true;
		const g = a.context.createGain();
		g.gain.value = gain;
		src.connect(g);
		g.connect(master);
		src.start(0);
		layerSources.push(src);
		layerGains.push(g);
	});
	layersRunning = true;
};

const setAudible = playing => {
	ensureMaster().gain.value = playing ? BGM_MASTER : 0;
};

const clearUnlock = () => {
	if (!unlockHandler) return;
	window.removeEventListener('pointerdown', unlockHandler);
	window.removeEventListener('keydown', unlockHandler);
	unlockHandler = null;
};

const resumeCtx = () => {
	if (a.context.state === 'suspended') {
		return a.context.resume().catch(() => {});
	}
	return Promise.resolve();
};

/** Start layers if needed and apply mute from playing flag. */
const syncPlayback = playing => {
	if (!buffersCache) return Promise.resolve();
	return resumeCtx().then(() => {
		if (playing) startLayers(buffersCache);
		setAudible(!!playing);
	});
};

const hook = ({state$, actions}) => {
	let subs = [];
	layersRunning = false;
	buffersCache = null;

	const ready = Promise.all(
		BGM_LAYERS.map(layer => decodeUrl(layer.url)
			.then(buffer => ({buffer, gain: layer.gain})))
	).then(buffers => {
		buffersCache = buffers;
		return buffers;
	}).catch(err => {
		console.warn('bgm load failed', err);
		return null;
	});

	const wantPlaying = () => {
		const s = state$.getValue && state$.getValue();
		return !s || !s.audio || s.audio.playing !== false;
	};

	unlockHandler = () => {
		clearUnlock();
		ready.then(buffers => {
			if (!buffers) return;
			syncPlayback(wantPlaying());
		});
	};

	window.addEventListener('pointerdown', unlockHandler);
	window.addEventListener('keydown', unlockHandler);

	ready.then(buffers => {
		if (!buffers) return;
		if (a.context.state === 'running') {
			clearUnlock();
			syncPlayback(wantPlaying());
		}
	});

	// Play / pause from UI — mute via master gain so layered loops stay in sync
	subs.push(
		state$.pipe(
			map(state => !!(state.audio && state.audio.playing)),
			distinctUntilChanged()
		).subscribe(playing => {
			const apply = () => {
				if (playing) {
					clearUnlock();
					syncPlayback(true);
				} else if (buffersCache) {
					setAudible(false);
				}
			};
			if (!buffersCache) {
				ready.then(() => apply());
				return;
			}
			apply();
		})
	);

	unhook = () => {
		subs.forEach(sub => sub.unsubscribe());
		clearUnlock();
		stopLayers();
		if (masterGain) {
			try {
				masterGain.disconnect();
			} catch (e) { /* noop */ }
			masterGain = null;
		}
		buffersCache = null;
	};
};

module.exports = {
	hook,
	unhook: () => unhook()
};
