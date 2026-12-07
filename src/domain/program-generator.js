import { EXERCISES } from '../../data/exercises.js';
import { clamp, round, seededRandom } from '../lib/util.js';

const DAY_TEMPLATES = {
  full_a: {
    name: 'Full Body A', focus: 'Full body · strength bias',
    slots: [
      { pattern: 'squat', role: 'primary', priority: 1 },
      { pattern: 'push_h', role: 'primary', priority: 1 },
      { pattern: 'pull_h', role: 'primary', priority: 2 },
      { pattern: 'hinge', role: 'secondary', priority: 3 },
      { pattern: 'core', role: 'accessory', priority: 4 },
      { pattern: 'push_v', role: 'accessory', priority: 5 },
      { pattern: 'arms', role: 'accessory', priority: 6 },
    ],
  },
  full_b: {
    name: 'Full Body B', focus: 'Full body · hinge bias',
    slots: [
      { pattern: 'hinge', role: 'primary', priority: 1 },
      { pattern: 'push_v', role: 'primary', priority: 1 },
      { pattern: 'pull_v', role: 'primary', priority: 2 },
      { pattern: 'lunge', role: 'secondary', priority: 3 },
      { pattern: 'core', role: 'accessory', priority: 4 },
      { pattern: 'calves', role: 'accessory', priority: 5 },
      { pattern: 'arms', role: 'accessory', priority: 6 },
    ],
  },
  full_c: {
    name: 'Full Body C', focus: 'Full body · pull bias',
    slots: [
      { pattern: 'pull_h', role: 'primary', priority: 1 },
      { pattern: 'squat', role: 'primary', priority: 2 },
      { pattern: 'push_h', role: 'secondary', priority: 2 },
      { pattern: 'hinge', role: 'secondary', priority: 3 },
      { pattern: 'core', role: 'accessory', priority: 4 },
      { pattern: 'arms', role: 'accessory', priority: 5 },
      { pattern: 'conditioning', role: 'accessory', priority: 6 },
    ],
  },
  upper_a: {
    name: 'Upper A', focus: 'Chest & back strength',
    slots: [
      { pattern: 'push_h', role: 'primary', priority: 1 },
      { pattern: 'pull_h', role: 'primary', priority: 1 },
      { pattern: 'push_v', role: 'secondary', priority: 2 },
      { pattern: 'pull_v', role: 'secondary', priority: 3 },
      { pattern: 'arms', role: 'accessory', priority: 4 },
      { pattern: 'core', role: 'accessory', priority: 5 },
      { pattern: 'calves', role: 'accessory', priority: 6 },
    ],
  },
  upper_b: {
    name: 'Upper B', focus: 'Shoulders & back volume',
    slots: [
      { pattern: 'pull_v', role: 'primary', priority: 1 },
      { pattern: 'push_v', role: 'primary', priority: 1 },
      { pattern: 'pull_h', role: 'secondary', priority: 2 },
      { pattern: 'push_h', role: 'secondary', priority: 3 },
      { pattern: 'arms', role: 'accessory', priority: 4 },
      { pattern: 'core', role: 'accessory', priority: 5 },
    ],
  },
  lower_a: {
    name: 'Lower A', focus: 'Squat & hinge strength',
    slots: [
      { pattern: 'squat', role: 'primary', priority: 1 },
      { pattern: 'hinge', role: 'primary', priority: 1 },
      { pattern: 'lunge', role: 'secondary', priority: 3 },
      { pattern: 'calves', role: 'accessory', priority: 4 },
      { pattern: 'core', role: 'accessory', priority: 5 },
    ],
  },
  lower_b: {
    name: 'Lower B', focus: 'Posterior chain & single leg',
    slots: [
      { pattern: 'hinge', role: 'primary', priority: 1 },
      { pattern: 'lunge', role: 'primary', priority: 2 },
      { pattern: 'squat', role: 'secondary', priority: 2 },
      { pattern: 'calves', role: 'accessory', priority: 4 },
      { pattern: 'core', role: 'accessory', priority: 4 },
    ],
  },
  push: {
    name: 'Push', focus: 'Chest, shoulders, triceps',
    slots: [
      { pattern: 'push_h', role: 'primary', priority: 1 },
      { pattern: 'push_v', role: 'primary', priority: 1 },
      { pattern: 'push_h', role: 'secondary', priority: 2 },
      { pattern: 'push_v', role: 'secondary', priority: 3 },
      { pattern: 'arms', role: 'accessory', priority: 4 },
      { pattern: 'core', role: 'accessory', priority: 5 },
    ],
  },
  pull: {
    name: 'Pull', focus: 'Lats, mid-back, biceps',
    slots: [
      { pattern: 'pull_v', role: 'primary', priority: 1 },
      { pattern: 'pull_h', role: 'primary', priority: 1 },
      { pattern: 'pull_h', role: 'secondary', priority: 2 },
      { pattern: 'arms', role: 'accessory', priority: 3 },
      { pattern: 'core', role: 'accessory', priority: 5 },
      { pattern: 'conditioning', role: 'accessory', priority: 6 },
    ],
  },
  legs_a: {
    name: 'Legs A', focus: 'Quad dominant',
    slots: [
      { pattern: 'squat', role: 'primary', priority: 1 },
      { pattern: 'hinge', role: 'primary', priority: 1 },
      { pattern: 'lunge', role: 'secondary', priority: 3 },
      { pattern: 'calves', role: 'accessory', priority: 4 },
      { pattern: 'core', role: 'accessory', priority: 4 },
    ],
  },
  legs_b: {
    name: 'Legs B', focus: 'Posterior chain',
    slots: [
      { pattern: 'hinge', role: 'primary', priority: 1 },
      { pattern: 'lunge', role: 'primary', priority: 2 },
      { pattern: 'squat', role: 'secondary', priority: 2 },
      { pattern: 'calves', role: 'accessory', priority: 4 },
      { pattern: 'core', role: 'accessory', priority: 5 },
    ],
  },
};

const SPLITS = {
  1: ['full_a'],
  2: ['full_a', 'full_b'],
  3: ['full_a', 'full_b', 'full_c'],
  4: ['upper_a', 'lower_a', 'upper_b', 'lower_b'],
  5: ['push', 'pull', 'legs_a', 'upper_a', 'lower_b'],
  6: ['push', 'pull', 'legs_a', 'upper_b', 'pull', 'legs_b'],
};

const FALLBACK_PATTERNS = {
  pull_h: ['pull_v', 'core'],
  pull_v: ['pull_h', 'core'],
  push_v: ['push_h'],
  push_h: ['push_v'],
  hinge: ['squat'],
  squat: ['hinge', 'lunge'],
  lunge: ['squat'],
  calves: ['core'],
  arms: ['push_h', 'pull_h'],
  carry: ['core'],
  conditioning: ['core'],
  core: [],
};

const STYLES = {
  strength: {
    primary: { sets: 4, reps: [3, 5], rpe: 8, rest: 180 },
    secondary: { sets: 3, reps: [6, 8], rpe: 7, rest: 120 },
    accessory: { sets: 2, reps: [8, 10], rpe: 8, rest: 90 },
  },
  hypertrophy: {
    primary: { sets: 4, reps: [6, 10], rpe: 8, rest: 120 },
    secondary: { sets: 3, reps: [8, 12], rpe: 8, rest: 90 },
    accessory: { sets: 3, reps: [12, 15], rpe: 9, rest: 60 },
  },
  general: {
    primary: { sets: 3, reps: [8, 12], rpe: 7, rest: 90 },
    secondary: { sets: 3, reps: [10, 12], rpe: 7, rest: 75 },
    accessory: { sets: 2, reps: [12, 15], rpe: 8, rest: 60 },
  },
  conditioning: {
    primary: { sets: 3, reps: [12, 15], rpe: 8, rest: 75 },
    secondary: { sets: 3, reps: [12, 15], rpe: 8, rest: 60 },
    accessory: { sets: 2, reps: [15, 20], rpe: 8, rest: 45 },
  },
};

const GOAL_STYLE = {
  fat_loss: 'conditioning',
  muscle_gain: 'hypertrophy',
  recomp: 'hypertrophy',
  maintain: 'general',
  performance: 'strength',
};

const MEV = {
  quads: 8, hamstrings: 6, glutes: 6, chest: 8, back: 8, lats: 8,
  shoulders: 8, biceps: 6, triceps: 6, core: 6, calves: 6, traps: 4,
};

const WARMUPS = {
  squat: ['2 min easy cardio', 'World\'s greatest stretch × 5/side', 'Bodyweight squats × 10', '2 ramp-up sets at 50% and 70% of working weight'],
  hinge: ['2 min easy cardio', 'Cat-cow × 8', 'Glute bridge × 15', '2 ramp-up sets at 50% and 70% of working weight'],
  lunge: ['2 min easy cardio', 'Leg swings × 10/side', 'Reverse lunge × 8/side'],
  push_h: ['Arm circles × 15', 'Band pull-apart × 15', 'Push-up × 10'],
  push_v: ['Arm circles × 15', 'Wall slides × 10', 'Band pull-apart × 15'],
  pull_h: ['Band pull-apart × 15', 'Scapular retraction × 10', 'Light row × 12'],
  pull_v: ['Dead hang × 20 s', 'Band pulldown × 15', 'Scapular pull-up × 8'],
  core: ['Dead bug × 8/side', 'Glute bridge × 12'],
  calves: ['Ankle circles × 10/side', 'Bodyweight calf raise × 15'],
  arms: ['Arm circles × 15', 'Light curl × 12'],
  conditioning: ['3 min progressive cardio', 'Dynamic stretches'],
  carry: ['Farmer carry with light load × 20 m'],
};

const COOLDOWN = ['2-3 min easy walk', 'Breathe 4 s in / 6 s out × 10', 'Stretch the muscles you trained for 30 s each'];

const INTENSITY_LADDER = [0, 2.5, 5, -40, 2.5, 5, 7.5, -40];

export function chooseSplit(daysPerWeek) {
  const days = clamp(Math.round(daysPerWeek || 3), 1, 6);
  return { days, keys: SPLITS[days] };
}

export function availableEquipment(profile) {
  const owned = new Set(['bodyweight', ...(profile.equipment || [])]);
  return owned;
}

function maxLevelFor(experience) {
  if (experience === 'advanced') return 3;
  if (experience === 'intermediate') return 3;
  return 2;
}

function candidatesFor(pattern, { profile, used, owned, maxLevel }) {
  return EXERCISES.filter((exercise) => {
    if (exercise.pattern !== pattern) return false;
    if (used.has(exercise.id)) return false;
    if (exercise.level > maxLevel) return false;
    if (!exercise.equipment.every((eq) => owned.has(eq))) return false;
    if (exercise.contraindications.some((c) => (profile.injuries || []).includes(c))) return false;
    return true;
  });
}

function pickExercise(pattern, context) {
  const { profile, used, owned, maxLevel, rand, weeklySets, dayMuscleCount, style } = context;
  let candidates = candidatesFor(pattern, { profile, used, owned, maxLevel });

  if (!candidates.length) {
    for (const alt of FALLBACK_PATTERNS[pattern] || []) {
      candidates = candidatesFor(alt, { profile, used, owned, maxLevel });
      if (candidates.length) {
        pattern = alt;
        break;
      }
    }
  }
  if (!candidates.length) return null;

  const preferredLevel = profile.experience === 'beginner' ? 1 : profile.experience === 'advanced' ? 3 : 2;
  let best = null;
  let bestScore = -Infinity;
  for (const exercise of candidates) {
    let score = rand() * 4;
    score += 12 - Math.abs(exercise.level - preferredLevel) * 6;
    for (const muscle of exercise.primary) {
      const need = Math.max(0, (MEV[muscle] ?? 6) - (weeklySets[muscle] ?? 0));
      score += need * 1.4;
      score -= (dayMuscleCount[muscle] ?? 0) * 5;
    }
    if (exercise.unilateral && ['lunge', 'hinge', 'squat'].includes(exercise.pattern)) score += 3;
    if (style === 'strength' && exercise.level >= 2) score += 4;
    if (profile.experience === 'beginner' && exercise.equipment.includes('machine')) score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = exercise;
    }
  }
  return best;
}

function exerciseCountFor(sessionMinutes) {
  const minutes = sessionMinutes || 60;
  if (minutes <= 30) return 4;
  if (minutes <= 45) return 5;
  if (minutes <= 60) return 6;
  if (minutes <= 75) return 7;
  return 8;
}

function buildWarmup(patterns) {
  const set = new Set(['3 min light cardio']);
  for (const pattern of patterns) {
    for (const item of WARMUPS[pattern] || []) {
      if (set.size < 6) set.add(item);
    }
  }
  return [...set];
}

function estimateMinutes(exercises) {
  let seconds = 8 * 60; // warm-up
  for (const exercise of exercises) {
    const avgReps = (exercise.reps[0] + exercise.reps[1]) / 2;
    const work = exercise.pattern === 'carry' ? 120 : avgReps * 3.6;
    const perSet = work + exercise.restSec;
    seconds += exercise.sets * perSet + 45; // transition
  }
  return Math.round((seconds + 4 * 60) / 60);
}

/**
 * Deterministically generate a complete periodised program.
 */
export function generateProgram({ profile, targets, weeks = 8, seed } = {}) {
  const goal = profile.goal || 'maintain';
  const styleName = GOAL_STYLE[goal] || 'general';
  const style = STYLES[styleName];
  const split = chooseSplit(profile.daysPerWeek);
  const owned = availableEquipment(profile);
  const maxLevel = maxLevelFor(profile.experience || 'beginner');
  const rand = seededRandom(seed || `${profile.goal}-${profile.daysPerWeek}-${profile.experience}-${profile.equipment?.join('')}`);
  const exerciseTarget = exerciseCountFor(profile.sessionMinutes);
  const restMultiplier = goal === 'fat_loss' ? 0.8 : 1;

  const weeklySets = {};
  const weeklyMuscleExercises = {};
  const days = [];
  const usedThisWeek = new Set();

  split.keys.forEach((key, dayIndex) => {
    const template = DAY_TEMPLATES[key];
    const dayMuscleCount = {};
    const used = new Set(usedThisWeek);
    const exercises = [];
    const slots = [...template.slots].sort((a, b) => a.priority - b.priority);

    for (const slot of slots) {
      if (exercises.length >= exerciseTarget) break;
      const exercise = pickExercise(slot.pattern, {
        profile, used, owned, maxLevel, rand, weeklySets, dayMuscleCount, style: styleName,
      });
      if (!exercise) continue;
      used.add(exercise.id);
      usedThisWeek.add(exercise.id);

      const prescription = style[slot.role] || style.accessory;
      const isTimeBased = ['plank', 'side_plank', 'hollow_hold', 'wall_sit'].includes(exercise.id) || exercise.pattern === 'carry';

      exercises.push({
        exerciseId: exercise.id,
        name: exercise.name,
        pattern: exercise.pattern,
        primary: exercise.primary,
        role: slot.role,
        sets: prescription.sets,
        reps: prescription.reps,
        rpe: prescription.rpe,
        restSec: Math.round(prescription.rest * restMultiplier),
        loadPct: 100,
        timeBased: isTimeBased,
        tempo: isTimeBased ? 'controlled' : '2s down · 1s up',
        unilateral: exercise.unilateral,
        cues: exercise.cues,
        met: exercise.met,
      });

      for (const muscle of exercise.primary) {
        weeklySets[muscle] = (weeklySets[muscle] || 0) + prescription.sets;
        dayMuscleCount[muscle] = (dayMuscleCount[muscle] || 0) + prescription.sets;
        weeklyMuscleExercises[muscle] = (weeklyMuscleExercises[muscle] || 0) + 1;
      }
    }

    if (!exercises.length) {
      throw new Error(`Could not build a session for ${template.name} with the selected equipment.`);
    }

    // Metabolic finisher for fat-loss and recomposition goals.
    if ((goal === 'fat_loss' || goal === 'recomp') && exercises.length < 9) {
      exercises.push({
        exerciseId: 'mountain_climber',
        name: 'Mountain Climber Finisher',
        pattern: 'conditioning',
        primary: ['core'],
        role: 'finisher',
        sets: 3,
        reps: [30, 40],
        rpe: 8,
        restSec: 45,
        loadPct: 0,
        timeBased: true,
        tempo: 'fast but controlled',
        unilateral: false,
        cues: ['Hips low', 'Breathe rhythmically'],
        met: 8,
      });
    }

    days.push({
      dayIndex,
      key,
      name: template.name,
      focus: template.focus,
      warmup: buildWarmup([...new Set(exercises.map((e) => e.pattern))]),
      cooldown: COOLDOWN,
      exercises,
      estimatedMinutes: estimateMinutes(exercises),
      totalSets: exercises.reduce((sum, e) => sum + e.sets, 0),
    });
  });

  const weekSchedule = Array.from({ length: weeks }, (_, index) => {
    const week = index + 1;
    const loadPct = INTENSITY_LADDER[(week - 1) % INTENSITY_LADDER.length];
    const deload = loadPct < 0;
    const setDelta = week % 4 === 3 && !deload ? 1 : 0;
    return {
      week,
      label: deload ? `Deload · week ${week}` : `Accumulation · week ${week}`,
      deload,
      loadPct: deload ? -10 : loadPct,
      setDelta: deload ? -1 : setDelta,
      note: deload
        ? 'Cut volume ~40% and keep RPE ≤ 6. Use this week to recover and sharpen technique.'
        : loadPct > 0
          ? `Add ${loadPct}% load versus week 1 where you hit the top of the rep range at RPE ≤ 8.`
          : 'Establish working weights: finish each set with 2-3 reps in reserve.',
    };
  });

  const volume = Object.fromEntries(
    Object.entries(weeklySets)
      .filter(([, value]) => value > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([muscle, value]) => [muscle, Math.round(value)]),
  );

  const underTrained = Object.entries(MEV).filter(([muscle, mev]) => (weeklySets[muscle] || 0) < mev && (weeklySets[muscle] || 0) > 0);

  const notes = [
    'Leave 1-3 reps in reserve on every set unless a set is explicitly marked as an AMRAP.',
    'If you hit the top of the rep range with RPE ≤ 8 on all sets, add load next session (2.5 kg upper body, 5 kg lower body).',
    'Log every set — the coach uses your RPE and estimated 1RM to autoregulate the next session.',
    `Deloads are scheduled in weeks ${weekSchedule.filter((w) => w.deload).map((w) => w.week).join(' and ')}.`,
  ];
  if (underTrained.length) {
    notes.push(`Volume is intentionally lower for: ${underTrained.map(([m]) => m).join(', ')}. Add optional accessories if recovery allows.`);
  }
  if ((profile.injuries || []).length) {
    notes.push(`Exercises loading your flagged areas (${profile.injuries.join(', ')}) were excluded automatically.`);
  }

  return {
    name: `${split.days}-day ${goalLabel(goal)} block`,
    goal,
    style: styleName,
    weeks,
    daysPerWeek: split.days,
    split: split.keys.join(' / '),
    days,
    weekSchedule,
    volume,
    notes,
    estimatedCaloriesPerSession: targets ? Math.round((targets.tdee * 0.075) / 5) * 5 : null,
    createdAt: new Date().toISOString(),
  };
}

export function goalLabel(goal) {
  return {
    fat_loss: 'fat loss',
    muscle_gain: 'muscle gain',
    recomp: 'recomposition',
    maintain: 'maintenance',
    performance: 'performance',
  }[goal] || goal;
}

/** Resolve a specific week's session from the stored plan. */
export function sessionForWeek(plan, dayIndex, week) {
  const base = plan.days.find((d) => d.dayIndex === dayIndex);
  if (!base) return null;
  const schedule = plan.weekSchedule.find((w) => w.week === week) || plan.weekSchedule[0];
  const exercises = base.exercises
    .map((exercise) => {
      const sets = Math.max(1, exercise.sets + (schedule.setDelta || 0));
      return {
        ...exercise,
        sets,
        loadPct: exercise.loadPct === 0 ? 0 : round(100 + (schedule.loadPct || 0), 1),
      };
    });
  return {
    ...base,
    week,
    schedule,
    exercises,
    totalSets: exercises.reduce((sum, e) => sum + e.sets, 0),
    estimatedMinutes: estimateMinutes(exercises),
  };
}

export const PROGRAM_META = { DAY_TEMPLATES, SPLITS, MEV, STYLES };
