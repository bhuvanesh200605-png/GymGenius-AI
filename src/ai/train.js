// Usage: node src/ai/train.js   -> trains, cross-validates, evaluates on the independent set, writes intent-model.json
import fs from 'node:fs';
import { train, predict, shuffle } from './model.js';
import { trainingDocs, MODEL_PATH } from './Coach.js';
import { EVAL } from '../../tests/eval-set.js';

const docs = trainingDocs();
console.log(`Training examples: ${docs.length}, intents: ${new Set(docs.map(d => d.label)).size}`);

// 5-fold stratified cross-validation (out-of-fold predictions also pick the confidence threshold)
const K = 5, folds = Array.from({ length: K }, () => []);
const byLabel = {}; docs.forEach(d => (byLabel[d.label] ||= []).push(d));
Object.values(byLabel).forEach(arr => shuffle(arr, 7).forEach((d, i) => folds[i % K].push(d)));
const oof = [];
for (let k = 0; k < K; k++) {
  const m = train(folds.flatMap((f, i) => i === k ? [] : f));
  for (const d of folds[k]) { const p = predict(m, d.text); oof.push({ y: d.label, p: p.label, c: p.confidence }); }
}
const cvAcc = oof.filter(r => r.y === r.p).length / oof.length;
console.log(`5-fold CV accuracy: ${(cvAcc * 100).toFixed(1)}%`);

// choose threshold: lowest value where accepted predictions are >=95% correct
let threshold = 0.3;
for (let t = 0.05; t <= 0.6; t += 0.01) { const acc = oof.filter(r => r.c >= t); if (acc.length && acc.filter(r => r.y === r.p).length / acc.length >= 0.95) { threshold = +t.toFixed(2); break; } }

const model = train(docs); model.threshold = threshold;
fs.writeFileSync(MODEL_PATH, JSON.stringify(model));
console.log(`Final model: ${model.classes.length} classes, ${model.idf.length} features, confidence threshold ${threshold}`);

// independent evaluation (questions never seen or used for tuning)
let ok = 0, accepted = 0, acceptedOk = 0; const wrong = [];
for (const [y, q] of EVAL) { const p = predict(model, q); if (p.label === y) ok++; else wrong.push([q, y, p.label, p.confidence.toFixed(2)]); if (p.confidence >= threshold) { accepted++; if (p.label === y) acceptedOk++; } }
console.log(`Independent test: ${ok}/${EVAL.length} correct = ${(ok / EVAL.length * 100).toFixed(1)}%`);
console.log(`  answered above threshold: ${accepted}/${EVAL.length}, of which correct ${(acceptedOk / Math.max(1, accepted) * 100).toFixed(1)}%`);
if (wrong.length) { console.log('Misclassified:'); wrong.forEach(w => console.log(`  "${w[0]}" expected ${w[1]} got ${w[2]} (${w[3]})`)); }