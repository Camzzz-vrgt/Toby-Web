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
			// Download every part (retrying dropped connections, including mid-body
			// failures), then hand the engine one stream in order.
			const fetchPart = async (u) => {
				let lastError;
				for (let attempt = 0; attempt < 5; attempt++) {
					try {
						const r = await origFetch(u, attempt ? { cache: 'reload' } : undefined);
						if (!r.ok) {
							throw new Error('Failed to load ' + u + ' (' + r.status + ')');
						}
						return new Uint8Array(await r.arrayBuffer());
					} catch (e) {
						lastError = e;
						await new Promise((res) => setTimeout(res, 500 * 2 ** attempt));
					}
				}
				throw lastError;
			};
			const pending = urls.map(fetchPart);
			let idx = 0;
			const stream = new ReadableStream({
				async pull(controller) {
					if (idx >= pending.length) {
						controller.close();
						return;
					}
					controller.enqueue(await pending[idx++]);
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
