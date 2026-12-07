import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INTENTS } from './knowledge.js';
import { EXTRA } from './Extra-Examples.js';
import { train, predict } from './model.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
export const MODEL_PATH = path.join(dir, 'intent-model.json');
const BY_ID = Object.fromEntries(INTENTS.map(i => [i.id, i]));

export function trainingDocs() {
  return INTENTS.flatMap(i => [...i.ex.split('|'), ...(EXTRA[i.id] || '').split('|')].map(t => t.trim()).filter(Boolean).map(text => ({ text, label: i.id })));
}

export function loadModel() {
  if (fs.existsSync(MODEL_PATH)) return JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
  console.log('No trained model found - training now...');
  const model = train(trainingDocs());
  fs.writeFileSync(MODEL_PATH, JSON.stringify(model));
  return model;
}

// ---- safety rules run BEFORE the model ----
const EMERGENCY = /(chest (pain|pressure|tightness)|can'?t breathe|cannot breathe|trouble breathing|short(ness)? of breath|fainted|passed out|blacking out|heart attack|stroke|numb(ness)? in (my )?(arm|face|leg)|crushing pain|severe dizz)/i;
const SELF_HARM = /(suicid|kill myself|end my life|want to die|self[- ]?harm|hurt myself|don'?t want to live)/i;

export const SUGGESTIONS = [
  'How many calories should I eat?', 'Give me a workout plan', 'How much protein do I need?',
  'How do I squat properly?', 'Should I take creatine?', 'How am I doing?', 'How much sleep do I need?', 'I have no motivation',
];

export function respond(text, ctx, model) {
  const t = String(text || '').trim();
  if (SELF_HARM.test(t)) return { reply: "I'm really sorry you're feeling this way, and I'm glad you said something. You deserve support right now — please contact your local emergency number or a crisis line in your country, or reach out to someone you trust and tell them how bad it feels. If you are in immediate danger, call emergency services now. I'm here to talk if you want company while you reach out.", intent: 'safety_crisis', confidence: 1, handledBy: 'safety', suggestions: [] };
  if (EMERGENCY.test(t)) return { reply: 'Those symptoms can be serious. Stop exercising now, sit down, and contact emergency services or get urgent medical help — do not wait to see if it passes. Please do not train again until a doctor has checked you.', intent: 'safety_emergency', confidence: 1, handledBy: 'safety', suggestions: [] };
  const p = predict(model, t);
  const intent = BY_ID[p.label];
  if (!p.knownTokens || p.confidence < model.threshold) {
    const CHATTY = new Set(['greeting', 'thanks', 'goodbye', 'who_are_you', 'capabilities', 'off_topic']);
    const alt = p.confidence < 0.12 ? [] : p.top.slice(0, 2).filter(x => !CHATTY.has(x.label)).map(x => BY_ID[x.label]?.ex.split('|')[0]).filter(Boolean).filter(x => x.length > 12);
    return { reply: "I'm not fully sure what you're asking. I can help with nutrition, workouts, exercise form, supplements, recovery, injuries, motivation and progress tracking" + (alt.length ? `. Did you mean something like “${alt.join('” or “')}”?` : '. Could you rephrase it?'), intent: 'unsure', confidence: p.confidence, handledBy: 'fallback', top: p.top, suggestions: SUGGESTIONS.slice(0, 4) };
  }
  const a = typeof intent.a === 'function' ? intent.a(ctx || {}) : intent.a;
  return { reply: a, intent: p.label, confidence: p.confidence, margin: p.margin, handledBy: 'model', top: p.top, suggestions: p.label === 'off_topic' ? SUGGESTIONS.slice(0, 4) : [] };
}