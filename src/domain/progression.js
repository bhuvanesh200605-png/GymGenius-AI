import { clamp, round } from '../lib/util.js';

/** Brzycki-style RPE → %1RM chart (reps at RPE 10). */
const REP_PCT = {
  1: 100, 2: 95.5, 3: 92.2, 4: 89.2, 5: 86.3, 6: 83.7, 7: 81.1,
  8: 78.6, 9: 76.2, 10: 74, 11: 71.7, 12: 69.4, 13: 67.2, 14: 65.1, 15: 63,
};

export function epley1RM(weightKg, reps) {
  if (!weightKg || !reps) return 0;
  if (reps === 1) return weightKg;
  return round(weightKg * (1 + reps / 30), 2);
}

export function percentOf1RM(reps, rpe = 10) {
  const effectiveReps = clamp(reps + (10 - rpe), 1, 15);
  const lower = Math.floor(effectiveReps);
  const upper = Math.ceil(effectiveReps);
  const lowPct = REP_PCT[lower] ?? 60;
  const highPct = REP_PCT[upper] ?? 60;
  const pct = lowPct + (highPct - lowPct) * (effectiveReps - lower);
  return round(pct, 1);
}

export function loadForReps(oneRepMax, reps, rpe = 8, increment = 2.5) {
  const raw = (oneRepMax * percentOf1RM(reps, rpe)) / 100;
  return round(Math.round(raw / increment) * increment, 2);
}

export function volumeLoad(sets) {
  return sets.reduce((sum, set) => sum + (set.weightKg || 0) * (set.reps || 0), 0);
}

export function bestEstimated1RM(sets) {
  return round(Math.max(0, ...sets.map((s) => epley1RM(s.weightKg, s.reps))), 1);
}

export function sessionTonnage(sets) {
  const reps = sets.reduce((sum, s) => sum + (s.reps || 0), 0);
  return { sets: sets.length, reps, volume: Math.round(volumeLoad(sets)), best1RM: bestEstimated1RM(sets) };
}

/**
 * Progressive-overload decision for the next exposure of one exercise.
 * `history` is newest-first list of { weightKg, reps, rpe, targetReps, targetRpe }.
 */
export function nextLoad(history, { increment = 2.5, targetReps = [8, 12], targetRpe = 8 } = {}) {
  const usable = history.filter((h) => h.weightKg > 0 && h.reps > 0);
  if (!usable.length) {
    return {
      weightKg: null, action: 'establish', deltaPct: 0,
      message: 'No history yet — pick a weight you can do for the top of the rep range with 2-3 reps in reserve.',
    };
  }
  const last = usable[0];
  const topReps = targetReps[1];
  const avgRpe = last.rpe ?? targetRpe;
  const best1RM = bestEstimated1RM(usable);

  if (last.reps >= topReps && avgRpe <= targetRpe + 0.5) {
    const next = round(Math.round((last.weightKg * 1.025) / increment) * increment, 2);
    return {
      weightKg: next,
      action: 'increase',
      deltaPct: round(((next - last.weightKg) / last.weightKg) * 100, 1),
      message: `You hit ${last.reps} reps at RPE ${avgRpe}. Add load: ${last.weightKg} → ${next} kg.`,
    };
  }

  if (avgRpe >= 9.5) {
    const next = round(Math.max(increment, last.weightKg * 0.9), 2);
    return {
      weightKg: next,
      action: 'reduce',
      deltaPct: -10,
      message: `RPE ${avgRpe} is near failure. Drop to ${next} kg and rebuild quality reps.`,
    };
  }

  const target = loadForReps(best1RM, targetReps[0], targetRpe, increment);
  const suggestion = target > last.weightKg ? last.weightKg : round(last.weightKg, 2);
  return {
    weightKg: suggestion,
    action: 'repeat',
    deltaPct: 0,
    message: `Stay at ${suggestion} kg and add reps until you reach ${topReps} at RPE ${targetRpe}.`,
  };
}

/**
 * Readiness-adjusted load multiplier. Readiness is 0-100 from the trained model.
 */
export function readinessAdjustment(readiness) {
  if (readiness >= 85) return { multiplier: 1.025, setDelta: 0, label: 'Primed', advice: 'Green light — you can push the top set.' };
  if (readiness >= 70) return { multiplier: 1, setDelta: 0, label: 'Ready', advice: 'Run the plan as written.' };
  if (readiness >= 55) return { multiplier: 0.95, setDelta: 0, label: 'Manageable', advice: 'Drop working loads ~5% and stay at RPE ≤ 8.' };
  if (readiness >= 40) return { multiplier: 0.9, setDelta: -1, label: 'Low', advice: 'Reduce load 10% and cut one set per exercise.' };
  return { multiplier: 0.8, setDelta: -1, label: 'Recover', advice: 'Technique day: 80% loads, no failure sets, consider a walk instead.' };
}

/** Per-exercise next-session prescription using history + readiness. */
export function buildProgression(plan, historyByExercise, readiness = 75) {
  const adjustment = readinessAdjustment(readiness);
  const seen = new Set();
  const prescriptions = [];

  for (const day of plan.days) {
    for (const exercise of day.exercises) {
      if (seen.has(exercise.exerciseId)) continue;
      seen.add(exercise.exerciseId);
      const history = historyByExercise[exercise.exerciseId] || [];
      const next = nextLoad(history, {
        increment: ['squat', 'hinge', 'lunge', 'legs'].includes(exercise.pattern) ? 5 : 2.5,
        targetReps: exercise.reps,
        targetRpe: exercise.rpe,
      });
      const baseWeight = next.weightKg;
      const adjusted = baseWeight == null ? null : round(Math.round((baseWeight * adjustment.multiplier) / 2.5) * 2.5, 2);
      prescriptions.push({
        exerciseId: exercise.exerciseId,
        name: exercise.name,
        day: day.name,
        ...next,
        weightKg: adjusted,
        readinessAdjusted: adjusted !== baseWeight,
        sets: Math.max(1, exercise.sets + adjustment.setDelta),
        reps: exercise.reps,
        rpe: exercise.rpe,
        note: adjustment.advice,
      });
    }
  }
  return { readiness, adjustment, prescriptions };
}

export function weeklyVolumeByMuscle(plan, week = 1) {
  const totals = {};
  for (const day of plan.days) {
    const delta = plan.weekSchedule.find((w) => w.week === week)?.setDelta || 0;
    for (const exercise of day.exercises) {
      for (const muscle of exercise.primary) {
        totals[muscle] = (totals[muscle] || 0) + Math.max(1, exercise.sets + delta);
      }
    }
  }
  return totals;
}
