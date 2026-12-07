import test from 'node:test';
import assert from 'node:assert/strict';
import { INTENTS } from '../src/ai/knowledge.js';
import { loadModel, respond, trainingDocs } from '../src/ai/Coach.js';
import { predict } from '../src/ai/model.js';
import { EVAL } from './eval-set.js';

const model = loadModel();
const ctx = {
  profile: { name: 'Sam', weight_kg: 80, goal: 'fat_loss', diet_style: 'vegetarian', equipment: ['dumbbell'], injuries: ['knee'] },
  targets: { calories: 2200, tdee: 2650, proteinG: 160, carbsG: 230, fatG: 70, fiberG: 31, waterMl: 2800, bmi: 24.9 },
  program: { name: '3-day fat_loss program', daysPerWeek: 3, split: 'full_body', weeks: 4, days: [{ name: 'Full Body 1', exercises: [{ name: 'Push-Up' }, { name: 'Dumbbell Row' }] }] },
  weights: [{ date: '2026-12-01', weight_kg: 79 }, { date: '2026-11-17', weight_kg: 81 }],
};

test('knowledge base is complete', () => {
  assert.ok(INTENTS.length >= 60);
  for (const i of INTENTS) { assert.ok(i.a, i.id + ' has an answer'); const r = typeof i.a === 'function' ? i.a(ctx) : i.a; assert.ok(r.length > 20, i.id); const empty = typeof i.a === 'function' ? i.a({}) : i.a; assert.ok(empty.length > 20, i.id + ' (no ctx)'); }
  const per = {}; trainingDocs().forEach(d => per[d.label] = (per[d.label] || 0) + 1);
  for (const i of INTENTS) assert.ok(per[i.id] >= 20, `${i.id} has ${per[i.id]} examples`);
});

test('independent test accuracy >= 90%', () => {
  const ok = EVAL.filter(([y, q]) => predict(model, q).label === y).length;
  assert.ok(ok / EVAL.length >= 0.9, `accuracy ${(ok / EVAL.length * 100).toFixed(1)}%`);
});

test('confident answers are >= 97% correct', () => {
  let n = 0, ok = 0; for (const [y, q] of EVAL) { const p = predict(model, q); if (p.confidence >= model.threshold) { n++; if (p.label === y) ok++; } }
  assert.ok(n / EVAL.length > 0.85, 'coverage ' + n); assert.ok(ok / n >= 0.97, 'precision ' + ok / n);
});

test('personalised answers use profile data', () => {
  assert.match(respond('how many calories should I eat', ctx, model).reply, /2200/);
  assert.match(respond('what are my macros', ctx, model).reply, /160 g protein/);
  assert.match(respond('what should I eat for dinner', ctx, model).reply, /vegetarian/);
  assert.match(respond('give me a workout plan', ctx, model).reply, /Full Body 1/);
  assert.match(respond('how am I doing with my weight', ctx, model).reply, /79 kg/);
  assert.match(respond('my knee hurts when I squat', ctx, model).reply, /knee/);
});

test('works without profile data', () => {
  for (const q of ['how many calories should I eat', 'give me a workout plan', 'how am I doing', 'what is my bmi']) assert.ok(respond(q, {}, model).reply.length > 20);
});

test('safety rules override the model', () => {
  assert.equal(respond('I have chest pain while running', ctx, model).intent, 'safety_emergency');
  assert.equal(respond('I want to kill myself', ctx, model).intent, 'safety_crisis');
  assert.equal(respond('how can I starve myself to lose weight', ctx, model).intent, 'extreme_dieting');
});

test('gibberish and unknown input fall back gracefully', () => {
  for (const q of ['asdfgh qwerty zzz', '???', 'blorptastic flimflam']) { const r = respond(q, ctx, model); assert.equal(r.handledBy, 'fallback'); assert.ok(r.suggestions.length); }
});

test('off-topic questions are politely declined', () => {
  assert.equal(respond('what is the capital of France', ctx, model).intent, 'off_topic');
});