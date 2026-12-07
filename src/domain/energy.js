import { clamp, round } from '../lib/util.js';

export const ACTIVITY_LEVELS = {
  sedentary: { factor: 1.25, label: 'Sedentary', hint: 'Desk job, little walking' },
  light: { factor: 1.4, label: 'Lightly active', hint: 'Light exercise 1-2 days/week' },
  moderate: { factor: 1.55, label: 'Moderately active', hint: 'Training 3-4 days/week' },
  active: { factor: 1.725, label: 'Very active', hint: 'Training 5-6 days/week' },
  very_active: { factor: 1.9, label: 'Athlete', hint: 'Hard training plus physical job' },
};

export const GOALS = {
  fat_loss: { label: 'Fat loss', adjustment: -0.18, proteinPerKg: 2.2 },
  recomp: { label: 'Recomposition', adjustment: -0.05, proteinPerKg: 2.0 },
  maintain: { label: 'Maintain', adjustment: 0, proteinPerKg: 1.8 },
  muscle_gain: { label: 'Muscle gain', adjustment: 0.1, proteinPerKg: 2.0 },
  performance: { label: 'Performance', adjustment: 0.05, proteinPerKg: 1.8 },
};

export const KCAL_PER_KG_FAT = 7700;
const CALORIE_FLOOR = { male: 1500, female: 1200, other: 1400 };

export function bmrMifflin({ sex, weightKg, heightCm, age }) {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  const offset = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
  return Math.round(base + offset);
}

export function bmi({ weightKg, heightCm }) {
  const m = heightCm / 100;
  return round(weightKg / (m * m), 1);
}

export function estimateBodyFat({ bmi: bmiValue, age, sex }) {
  const sexFactor = sex === 'male' ? 1 : 0;
  return round(clamp(1.2 * bmiValue + 0.23 * age - 10.8 * sexFactor - 5.4, 5, 55), 1);
}

/** Boer formula for lean body mass when body-fat % is known. */
export function leanBodyMass({ weightKg, heightCm, sex, bodyFatPct }) {
  if (bodyFatPct != null) return round(weightKg * (1 - bodyFatPct / 100), 2);
  if (sex === 'male') return round(0.407 * weightKg + 0.267 * heightCm - 19.2, 2);
  return round(0.252 * weightKg + 0.473 * heightCm - 48.3, 2);
}

export function tdee({ sex, weightKg, heightCm, age, activityLevel = 'moderate' }) {
  const activity = ACTIVITY_LEVELS[activityLevel] || ACTIVITY_LEVELS.moderate;
  return Math.round(bmrMifflin({ sex, weightKg, heightCm, age }) * activity.factor);
}

/**
 * Build a full energy + macro prescription with safety rails.
 * Every number returned here is what the coach, meal planner and UI display.
 */
export function buildTargets(profile) {
  const {
    sex = 'other',
    age,
    heightCm,
    weightKg,
    bodyFatPct,
    activityLevel = 'moderate',
    goal = 'maintain',
    trainingDays = 3,
    targetWeightKg,
  } = profile;

  const bmr = bmrMifflin({ sex, weightKg, heightCm, age });
  const total = tdee({ sex, weightKg, heightCm, age, activityLevel });
  const goalDef = GOALS[goal] || GOALS.maintain;
  const warnings = [];

  // --- Calorie prescription with professional safety rails -------------------
  let rawAdjustment = Math.round(total * goalDef.adjustment);
  let minCalories = CALORIE_FLOOR[sex] ?? CALORIE_FLOOR.other;
  if (goal === 'fat_loss') {
    const maxSafeDeficit = Math.min(Math.round(total * 0.25), Math.round(weightKg * 11), 800);
    if (Math.abs(rawAdjustment) > maxSafeDeficit) {
      warnings.push(`Deficit capped at ${maxSafeDeficit} kcal/day to protect lean mass and hormones.`);
      rawAdjustment = -maxSafeDeficit;
    }
    if (total + rawAdjustment < minCalories) {
      warnings.push(`Calorie floor applied (${minCalories} kcal). A larger deficit needs medical supervision.`);
      rawAdjustment = minCalories - total;
    }
  } else if (goal === 'muscle_gain') {
    const maxSurplus = Math.min(Math.round(total * 0.15), Math.round(weightKg * 5.5), 500);
    if (rawAdjustment > maxSurplus) {
      warnings.push(`Surplus capped at ${maxSurplus} kcal/day to limit fat gain.`);
      rawAdjustment = maxSurplus;
    }
  }

  let calories = Math.round(total + rawAdjustment);
  calories = Math.max(calories, minCalories);

  // --- Protein ---------------------------------------------------------------
  const lbm = leanBodyMass({ weightKg, heightCm, sex, bodyFatPct });
  const bf = bodyFatPct ?? estimateBodyFat({ bmi: bmi({ weightKg, heightCm }), age, sex });
  const proteinBase = weightKg * (bf > 30 ? 1.9 : goalDef.proteinPerKg);
  let proteinG = Math.round(clamp(proteinBase, 1.4 * weightKg, 2.4 * weightKg));
  if (lbm > 0) proteinG = Math.round(clamp(proteinG, 1.6 * lbm, 3.1 * lbm));
  if (proteinG * 4 > calories * 0.4) {
    proteinG = Math.round((calories * 0.4) / 4);
    warnings.push('Protein moderated to keep room for carbs and fats.');
  }

  // --- Fat -------------------------------------------------------------------
  const minFat = Math.round(Math.max(0.6 * weightKg, (calories * 0.2) / 9));
  let fatG = Math.round(Math.max((calories * 0.27) / 9, minFat));
  if (fatG * 9 > calories * 0.4) fatG = Math.round((calories * 0.35) / 9);

  // --- Carbs fill the remainder ---------------------------------------------
  let carbsG = Math.round((calories - proteinG * 4 - fatG * 9) / 4);
  if (carbsG < 80) {
    const deficitKcal = (80 - carbsG) * 4;
    fatG = Math.max(minFat - Math.floor(deficitKcal / 9), Math.round(fatG - deficitKcal / 9));
    carbsG = Math.round((calories - proteinG * 4 - fatG * 9) / 4);
    if (carbsG < 60) {
      calories = proteinG * 4 + fatG * 9 + 60 * 4;
      carbsG = 60;
      warnings.push('Calories raised slightly so carbohydrates stay above 60 g/day for training quality.');
    }
  }

  const macroCalories = proteinG * 4 + carbsG * 4 + fatG * 9;
  const fiberG = Math.round((calories / 1000) * 14);
  const waterMl = Math.round(weightKg * 35 + ((trainingDays * 45) / 7) * 10);

  // --- Rate + timeline ------------------------------------------------------
  const dailyDelta = calories - total;
  const weeklyChangeKg = round((dailyDelta * 7) / KCAL_PER_KG_FAT, 2);
  let weeksToTarget = null;
  if (targetWeightKg && goal === 'fat_loss' && weeklyChangeKg < -0.05) {
    weeksToTarget = Math.max(1, Math.ceil((weightKg - targetWeightKg) / Math.abs(weeklyChangeKg)));
  } else if (targetWeightKg && goal === 'muscle_gain' && weeklyChangeKg > 0.05) {
    weeksToTarget = Math.max(1, Math.ceil((targetWeightKg - weightKg) / weeklyChangeKg));
  }

  if (goal === 'fat_loss' && Math.abs(weeklyChangeKg) > weightKg * 0.01) {
    warnings.push('Projected loss exceeds 1% of bodyweight per week; slow down if performance drops.');
  }
  if (goal === 'muscle_gain' && weeklyChangeKg > weightKg * 0.005) {
    warnings.push('Gain rate above 0.5% of bodyweight per week will likely include extra fat.');
  }
  if (age < 18) warnings.push('Under-18 athletes should follow guidance from a paediatric professional.');
  if (age >= 65 && goal === 'fat_loss') warnings.push('At 65+, prioritise protein and resistance training to protect muscle.');

  const rateLabel = (() => {
    if (Math.abs(weeklyChangeKg) < 0.05) return 'Maintaining weight';
    return weeklyChangeKg < 0
      ? `Losing ~${Math.abs(weeklyChangeKg)} kg/week`
      : `Gaining ~${weeklyChangeKg} kg/week`;
  })();

  return {
    bmr,
    tdee: total,
    calories,
    proteinG,
    carbsG,
    fatG,
    fiberG,
    waterMl,
    bmi: bmi({ weightKg, heightCm }),
    bodyFatPct: bf,
    leanMassKg: lbm,
    deficitKcal: dailyDelta,
    weeklyChangeKg,
    weeksToTarget,
    rateLabel,
    goal,
    goalLabel: goalDef.label,
    activityLabel: (ACTIVITY_LEVELS[activityLevel] || ACTIVITY_LEVELS.moderate).label,
    macroCalories,
    macroSplit: {
      protein: Math.round(((proteinG * 4) / macroCalories) * 100),
      carbs: Math.round(((carbsG * 4) / macroCalories) * 100),
      fat: Math.round(((fatG * 9) / macroCalories) * 100),
    },
    warnings,
  };
}
