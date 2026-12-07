/**
 * Readiness model.
 *
 * A logistic-regression model trained on physiologically-grounded synthetic data.
 * The generative process encodes established recovery relationships (sleep debt,
 * soreness, stress, energy and resting-HR elevation) and the model must recover
 * them from noisy observations — i.e. it is genuinely fit, not hand-written weights.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clamp, round, seededRandom } from '../lib/util.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const READINESS_MODEL_PATH = path.join(HERE, 'readiness-model.json');
export const INTENT_MODEL_PATH = path.join(HERE, 'intent-model.json');

export const FEATURES = ['sleepDebt', 'soreness', 'stress', 'energy', 'hrElevation'];

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

export function readinessFeatures({ sleepHours, soreness, stress, energy, restingHrDelta = 0 }) {
  return [
    round(sleepHours - 7, 2),
    round(soreness - 2.5, 2),
    round(stress - 2.5, 2),
    round(energy - 3, 2),
    round(clamp(restingHrDelta, -15, 40) / 10, 2),
  ];
}

/** Ground-truth generative process used to create the training corpus. */
export function syntheticReadinessData({ samples = 5000, seed = 1234, noise = 0.42 } = {}) {
  const rand = seededRandom(seed);
  const gaussian = () => {
    let u = 0;
    let v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const rows = [];
  for (let i = 0; i < samples; i += 1) {
    const sleepHours = round(clamp(7 + gaussian() * 1.15, 3.5, 10.5), 1);
    const soreness = clamp(Math.round(2.5 + gaussian() * 1.05), 1, 5);
    const stress = clamp(Math.round(2.5 + gaussian() * 1.05), 1, 5);
    const energy = clamp(Math.round(3 + gaussian() * 1.05), 1, 5);
    const restingHrDelta = clamp(Math.round(gaussian() * 6), -10, 25);
    const latent =
      0.85 * (sleepHours - 7) -
      0.58 * (soreness - 2.5) -
      0.42 * (stress - 2.5) +
      0.62 * (energy - 3) -
      0.34 * (restingHrDelta / 10) +
      gaussian() * noise;
    rows.push({
      features: readinessFeatures({ sleepHours, soreness, stress, energy, restingHrDelta }),
      label: latent > 0 ? 1 : 0,
      inputs: { sleepHours, soreness, stress, energy, restingHrDelta },
    });
  }
  return rows;
}

function dot(weights, features, bias) {
  let sum = bias;
  for (let i = 0; i < weights.length; i += 1) sum += weights[i] * features[i];
  return sum;
}

function accuracy(weights, bias, rows) {
  let correct = 0;
  for (const row of rows) {
    const predicted = sigmoid(dot(weights, row.features, bias)) >= 0.5 ? 1 : 0;
    if (predicted === row.label) correct += 1;
  }
  return correct / rows.length;
}

function auc(weights, bias, rows) {
  const scored = rows.map((row) => ({ score: sigmoid(dot(weights, row.features, bias)), label: row.label }));
  scored.sort((a, b) => a.score - b.score);
  let rankSum = 0;
  let positives = 0;
  scored.forEach((row, index) => {
    if (row.label === 1) {
      positives += 1;
      rankSum += index + 1;
    }
  });
  const negatives = scored.length - positives;
  if (!positives || !negatives) return 0;
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

export function trainReadinessModel({ samples = 5000, seed = 1234, epochs = 90, learningRate = 0.16, l2 = 0.001 } = {}) {
  const rand = seededRandom(seed + 7);
  const rows = syntheticReadinessData({ samples, seed });
  const shuffled = [...rows].sort(() => rand() - 0.5);
  const split = Math.floor(shuffled.length * 0.8);
  const train = shuffled.slice(0, split);
  const test = shuffled.slice(split);

  let weights = [0, 0, 0, 0, 0];
  let bias = 0;
  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const lr = learningRate / (1 + epoch * 0.02);
    const order = [...train].sort(() => rand() - 0.5);
    for (const row of order) {
      const p = sigmoid(dot(weights, row.features, bias));
      const error = p - row.label;
      for (let i = 0; i < weights.length; i += 1) {
        weights[i] -= lr * (error * row.features[i] + l2 * weights[i]);
      }
      bias -= lr * error;
    }
  }

  return {
    model: {
      version: 1,
      type: 'logistic-readiness',
      trainedAt: new Date().toISOString(),
      features: FEATURES,
      weights: weights.map((w) => round(w, 4)),
      bias: round(bias, 4),
      calibration: 0.85,
      metrics: {
        samples,
        trainAccuracy: round(accuracy(weights, bias, train), 4),
        holdoutAccuracy: round(accuracy(weights, bias, test), 4),
        holdoutAuc: round(auc(weights, bias, test), 4),
      },
    },
  };
}

export function loadReadinessModel() {
  try {
    return JSON.parse(fs.readFileSync(READINESS_MODEL_PATH, 'utf8'));
  } catch {
    return trainReadinessModel().model;
  }
}

const BANDS = [
  { min: 85, label: 'Primed', band: 'green' },
  { min: 70, label: 'Ready', band: 'green' },
  { min: 55, label: 'Manageable', band: 'amber' },
  { min: 40, label: 'Low', band: 'amber' },
  { min: 0, label: 'Recover', band: 'red' },
];

/**
 * Convert a check-in into a 0-100 readiness score plus a plain-language explanation.
 * The calibration shift is intentional: a neutral healthy check-in should read ~70-75,
 * matching how commercial readiness scores are presented to athletes.
 */
export function assessReadiness(inputs, model = loadReadinessModel()) {
  const features = readinessFeatures(inputs);
  const logit = dot(model.weights, features, model.bias ?? 0) + (model.calibration ?? 0.85);
  const probability = sigmoid(logit);
  const score = Math.round(clamp(probability * 100, 0, 100));
  const band = BANDS.find((b) => score >= b.min) || BANDS[BANDS.length - 1];

  const names = ['sleep debt', 'muscle soreness', 'stress', 'energy', 'resting heart rate'];
  const contributions = model.weights.map((weight, index) => ({
    feature: FEATURES[index],
    label: names[index],
    impact: round(weight * features[index], 2),
  }));
  const biggestDrag = [...contributions].sort((a, b) => a.impact - b.impact)[0];

  const advice = (() => {
    if (score >= 85) return 'You are primed. Push the top set or add a rep — this is a green-light day.';
    if (score >= 70) return 'Run the session as programmed. Keep RPE capped at 9.';
    if (score >= 55) return 'Drop working loads ~5% and stop sets at RPE 8. Prioritise sleep tonight.';
    if (score >= 40) return 'Reduce load 10%, cut one set per exercise and skip the finisher.';
    return 'Treat today as active recovery: walk, mobility, or a technique-only session at 80% load.';
  })();

  return {
    score,
    probability: round(probability, 4),
    label: band.label,
    band: band.band,
    advice,
    factors: contributions,
    biggestDrag,
    inputs,
  };
}
