// Asset store: sprites (+ origin metadata), audio buffers, charts.
const A = { sprites: {}, meta: {}, audio: {}, json: {} };
export default A;

const img = src => new Promise(res => {
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = () => res(null);
  i.src = src;
});

export async function loadSprites() {
  const [idx, meta] = await Promise.all([
    fetch('./src/sprites_index.json').then(r => r.json()),
    fetch('./src/sprite_meta.json').then(r => r.json()),
  ]);
  A.meta = meta;
  await Promise.all(Object.entries(idx).map(async ([name, n]) => {
    A.sprites[name] = await Promise.all(
      Array.from({ length: n }, (_, i) => img(`./assets/sprites/${name}/${name}_${i}.png`)));
  }));
}

export async function loadImage(key, src) {
  A.sprites[key] = [await img(src)];
  A.meta[key] = { ox: 0, oy: 0 };
}

export async function loadAudio(ctx, files) {
  await Promise.all(files.filter(f => !A.audio[f]).map(async f => {
    const dir = f.startsWith('snd_') || f.startsWith('rhythm_battle') ? 'sfx' : 'music';
    try {
      const buf = await (await fetch(`./assets/${dir}/${f}`)).arrayBuffer();
      A.audio[f] = await ctx.decodeAudioData(buf);
    } catch (e) { console.warn('audio failed', f, e); }
  }));
}

export async function loadJSON(path) {
  if (!A.json[path]) A.json[path] = await (await fetch(`./assets/charts/${path}.json`)).json();
  return A.json[path];
}
