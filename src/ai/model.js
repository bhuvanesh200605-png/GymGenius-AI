// Text classifier trained from scratch: TF-IDF (word uni/bi-grams + char tri-grams) -> softmax regression (Adam).
const STOP = new Set(('a an the is are am was were be been to of and or in on at for it its this that i me my you your ' +
  'do does did can could would will shall just so please im ive').split(' '));

export function stem(w) {
  if (w.length > 4) {
    if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing') && w.length > 5) { w = w.slice(0, -3); if (/([^aeiou])\1$/.test(w)) w = w.slice(0, -1); return w; }
    if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
    if (w.endsWith('es') && w.length > 4) w = w.slice(0, -2);
    else if (w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
    return w;
  }
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function tokenize(text) {
  return String(text).toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter(t => t && !STOP.has(t)).map(stem);
}

export function featureCounts(text) {
  const toks = tokenize(text), f = new Map();
  const add = (k, w = 1) => f.set(k, (f.get(k) || 0) + w);
  toks.forEach(t => add('u:' + t));
  for (let i = 0; i < toks.length - 1; i++) add('b:' + toks[i] + '_' + toks[i + 1]);
  toks.forEach(t => { if (t.length >= 5) { const p = `^${t}$`; for (let i = 0; i + 3 <= p.length; i++) add('c:' + p.slice(i, i + 3), 0.4); } });
  return f;
}

function vectorize(text, vocab, idf) {
  const idx = [], val = [];
  for (const [k, c] of featureCounts(text)) {
    const j = vocab[k]; if (j === undefined) continue;
    idx.push(j); val.push((1 + Math.log(c)) * idf[j]);
  }
  const norm = Math.sqrt(val.reduce((s, v) => s + v * v, 0)) || 1;
  return { idx: Int32Array.from(idx), val: Float64Array.from(val.map(v => v / norm)) };
}

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function shuffle(arr, seed = 1) { const r = mulberry32(seed), a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export function train(docs, { epochs = 300, lr = 0.1, l2 = 2e-5 } = {}) {
  const classes = [...new Set(docs.map(d => d.label))].sort();
  const cIdx = Object.fromEntries(classes.map((c, i) => [c, i]));
  const df = new Map();
  docs.forEach(d => { for (const k of featureCounts(d.text).keys()) df.set(k, (df.get(k) || 0) + 1); });
  const vocab = {}; const idfArr = [];
  [...df.keys()].sort().forEach((k, i) => { vocab[k] = i; idfArr.push(Math.log((1 + docs.length) / (1 + df.get(k))) + 1); });
  const V = idfArr.length, C = classes.length;
  const X = docs.map(d => vectorize(d.text, vocab, idfArr)), Y = docs.map(d => cIdx[d.label]);
  const W = new Float64Array(C * V), b = new Float64Array(C);
  const m = new Float64Array(C * V), v = new Float64Array(C * V), mb = new Float64Array(C), vb = new Float64Array(C);
  const G = new Float64Array(C * V), Gb = new Float64Array(C), logits = new Float64Array(C), N = docs.length;
  for (let ep = 1; ep <= epochs; ep++) {
    G.fill(0); Gb.fill(0);
    for (let i = 0; i < N; i++) {
      const { idx, val } = X[i];
      let mx = -Infinity;
      for (let c = 0; c < C; c++) { let s = b[c]; const o = c * V; for (let k = 0; k < idx.length; k++) s += W[o + idx[k]] * val[k]; logits[c] = s; if (s > mx) mx = s; }
      let z = 0; for (let c = 0; c < C; c++) { logits[c] = Math.exp(logits[c] - mx); z += logits[c]; }
      for (let c = 0; c < C; c++) { const e = (logits[c] / z - (c === Y[i] ? 1 : 0)) / N; Gb[c] += e; const o = c * V; for (let k = 0; k < idx.length; k++) G[o + idx[k]] += e * val[k]; }
    }
    const b1 = 0.9, b2 = 0.999, c1 = 1 - Math.pow(b1, ep), c2 = 1 - Math.pow(b2, ep);
    for (let q = 0; q < W.length; q++) { const g = G[q] + l2 * W[q]; m[q] = b1 * m[q] + (1 - b1) * g; v[q] = b2 * v[q] + (1 - b2) * g * g; W[q] -= lr * (m[q] / c1) / (Math.sqrt(v[q] / c2) + 1e-8); }
    for (let c = 0; c < C; c++) { mb[c] = b1 * mb[c] + (1 - b1) * Gb[c]; vb[c] = b2 * vb[c] + (1 - b2) * Gb[c] * Gb[c]; b[c] -= lr * (mb[c] / c1) / (Math.sqrt(vb[c] / c2) + 1e-8); }
  }
  const weights = classes.map((_, c) => { const row = []; for (let j = 0; j < V; j++) { const w = W[c * V + j]; if (Math.abs(w) > 0.01) row.push([j, +w.toFixed(3)]); } return row; });
  return { version: 1, classes, vocab, idf: idfArr.map(x => +x.toFixed(4)), weights, bias: Array.from(b, x => +x.toFixed(4)), threshold: 0.3, trainedOn: N };
}

export function predict(model, text) {
  if (!model._ready) {
    model._dense = model.weights.map(r => { const m = new Map(r); return m; });
    model._ready = true;
  }
  const { idx, val } = vectorize(text, model.vocab, model.idf);
  const logits = model.classes.map((_, c) => { let s = model.bias[c]; const row = model._dense[c]; for (let k = 0; k < idx.length; k++) { const w = row.get(idx[k]); if (w !== undefined) s += w * val[k]; } return s; });
  const mx = Math.max(...logits), ex = logits.map(l => Math.exp(l - mx)), z = ex.reduce((a, b) => a + b, 0);
  const probs = ex.map(e => e / z);
  const ranked = probs.map((p, i) => ({ label: model.classes[i], probability: p })).sort((a, b) => b.probability - a.probability);
  return { label: ranked[0].label, confidence: ranked[0].probability, margin: ranked[0].probability - ranked[1].probability, top: ranked.slice(0, 3), knownTokens: idx.length };
}