// Reassembles files split into <25 MiB parts (Cloudflare Pages limit).
// Loaded via the export preset's html/head_include, before the Godot engine starts.
(function () {
	const origFetch = window.fetch.bind(window);
	let manifest = null;
	const getManifest = () => manifest || (manifest = origFetch('chunks.json').then((r) => r.json()));
	const MIME = { wasm: 'application/wasm' };

	window.fetch = function (input, init) {
		const url = typeof input === 'string' ? input : (input && input.url) || '';
		const name = url.split('?')[0].split('/').pop();
		if (name !== 'index.wasm' && name !== 'index.pck') {
			return origFetch(input, init);
		}
		return getManifest().then((m) => {
			const info = m[name];
			if (!info) {
				return origFetch(input, init);
			}
			const urls = [];
			for (let i = 0; i < info.parts; i++) {
				urls.push(name + '.part' + String(i).padStart(3, '0'));
			}
			// Start all downloads now, consume them in order.
			const pending = urls.map((u) => origFetch(u).then((r) => {
				if (!r.ok) {
					throw new Error('Failed to load ' + u + ' (' + r.status + ')');
				}
				return r.body.getReader();
			}));
			let idx = 0;
			let reader = null;
			const stream = new ReadableStream({
				async pull(controller) {
					while (true) {
						if (!reader) {
							if (idx >= pending.length) {
								controller.close();
								return;
							}
							reader = await pending[idx++];
						}
						const { done, value } = await reader.read();
						if (done) {
							reader = null;
							continue;
						}
						controller.enqueue(value);
						return;
					}
				},
			});
			const headers = new Headers({
				'Content-Type': MIME[name.split('.').pop()] || 'application/octet-stream',
				'Content-Length': String(info.size),
			});
			return new Response(stream, { status: 200, headers });
		});
	};
})();
