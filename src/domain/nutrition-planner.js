import { FOODS, dietAllows, isSafeFor } from '../../data/foods.js';
import { clamp, round, seededRandom } from '../lib/util.js';

const SLOT_TEMPLATES = {
  breakfast: { share: 0.27, label: 'Breakfast', useVeg: false, useFruit: true },
  lunch: { share: 0.33, label: 'Lunch', useVeg: true, useFruit: false },
  dinner: { share: 0.3, label: 'Dinner', useVeg: true, useFruit: false },
  snack: { share: 0.1, label: 'Snack', useVeg: false, useFruit: true },
};

export function mealSlotsFor(count = 4) {
  if (count <= 3) return ['breakfast', 'lunch', 'dinner'];
  if (count === 4) return ['breakfast', 'lunch', 'dinner', 'snack'];
  return ['breakfast', 'lunch', 'dinner', 'snack', 'snack'];
}

/** Foods the user can actually eat. */
export function allowedFoods(profile = {}) {
  const diet = profile.dietStyle || 'omnivore';
  const allergies = profile.allergies || [];
  const dislikes = (profile.dislikes || []).map((d) => String(d).toLowerCase().trim()).filter(Boolean);
  return FOODS.filter((food) => {
    if (!dietAllows(food, diet)) return false;
    if (!isSafeFor(food, allergies)) return false;
    if (dislikes.some((d) => food.id.includes(d) || food.name.toLowerCase().includes(d))) return false;
    return true;
  });
}

function byCategory(foods, category) {
  return foods.filter((f) => f.category === category);
}

function pick(pool, { rand, used, preferMeal }) {
  if (!pool.length) return null;
  const scored = pool
    .filter((food) => !preferMeal || food.meals.includes(preferMeal))
    .map((food) => {
      let score = rand() * 10;
      score += Math.min(20, (food.per100.protein / Math.max(food.per100.kcal, 1)) * 220);
      if (used.has(food.id)) score -= 60;
      return { food, score };
    })
    .sort((a, b) => b.score - a.score);
  return (scored[0] || { food: pool[0] }).food;
}

function item(food, grams) {
  const factor = grams / 100;
  return {
    foodId: food.id,
    name: food.name,
    grams: Math.round(grams),
    kcal: Math.round(food.per100.kcal * factor),
    protein: round(food.per100.protein * factor, 1),
    carbs: round(food.per100.carbs * factor, 1),
    fat: round(food.per100.fat * factor, 1),
  };
}

function totalsOf(items) {
  return items.reduce(
    (acc, it) => ({
      kcal: acc.kcal + it.kcal,
      protein: round(acc.protein + it.protein, 1),
      carbs: round(acc.carbs + it.carbs, 1),
      fat: round(acc.fat + it.fat, 1),
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

function buildMeal(slot, mealTarget, foods, rand, used) {
  const template = SLOT_TEMPLATES[slot];
  const items = [];
  const proteinPool = [...byCategory(foods, 'protein'), ...byCategory(foods, 'dairy')];
  const carbPool = byCategory(foods, 'carb');
  const fatPool = byCategory(foods, 'fat');
  const vegPool = byCategory(foods, 'veg');
  const fruitPool = byCategory(foods, 'fruit');

  const protein = pick(proteinPool, { rand, used, preferMeal: slot });
  if (protein) {
    const grams = clamp((mealTarget.protein * 0.85) / (protein.per100.protein / 100), protein.servingG * 0.6, protein.servingG * 2.2);
    items.push(item(protein, grams));
    used.add(protein.id);
  }

  if (template.useVeg) {
    const veg = pick(vegPool, { rand, used, preferMeal: slot });
    if (veg) {
      items.push(item(veg, veg.servingG));
      used.add(veg.id);
    }
  }

  const fat = pick(fatPool, { rand, used, preferMeal: slot });
  if (fat) {
    const grams = clamp((mealTarget.fat * 0.8) / (fat.per100.fat / 100), 5, fat.servingG * 1.6);
    items.push(item(fat, grams));
    used.add(fat.id);
  }

  if (template.useFruit) {
    const fruit = pick(fruitPool, { rand, used, preferMeal: slot });
    if (fruit) {
      items.push(item(fruit, fruit.servingG));
      used.add(fruit.id);
    }
  }

  const carb = pick(carbPool, { rand, used, preferMeal: slot });
  if (carb) {
    const current = totalsOf(items);
    const remainingKcal = Math.max(60, mealTarget.kcal - current.kcal);
    const grams = clamp(remainingKcal / (carb.per100.kcal / 100), 30, 400);
    items.push(item(carb, grams));
    used.add(carb.id);
  }

  // One refinement pass: nudge the carb portion to land within 5% of the meal target.
  const carbItem = items.find((it) => carbPool.some((c) => c.id === it.foodId));
  if (carbItem) {
    const current = totalsOf(items);
    const diff = mealTarget.kcal - current.kcal;
    if (Math.abs(diff) > mealTarget.kcal * 0.04) {
      const carbFood = FOODS.find((f) => f.id === carbItem.foodId);
      const extraGrams = diff / (carbFood.per100.kcal / 100);
      const newGrams = clamp(carbItem.grams + extraGrams, 20, 450);
      const rebuilt = item(carbFood, newGrams);
      carbItem.grams = rebuilt.grams;
      carbItem.kcal = rebuilt.kcal;
      carbItem.protein = rebuilt.protein;
      carbItem.carbs = rebuilt.carbs;
      carbItem.fat = rebuilt.fat;
    }
  }

  const totals = totalsOf(items);
  const title = items.length
    ? `${items[0].name}${items.length > 1 ? ` + ${items.length - 1} more` : ''}`
    : template.label;

  return { slot, label: template.label, title, items, totals };
}

function scorePlan(plan, target) {
  let score = 0;
  score += Math.abs(plan.totals.kcal - target.calories) / target.calories;
  score += Math.abs(plan.totals.protein - target.proteinG) / Math.max(target.proteinG, 1) * 1.4;
  score += Math.abs(plan.totals.carbs - target.carbsG) / Math.max(target.carbsG, 1) * 0.6;
  score += Math.abs(plan.totals.fat - target.fatG) / Math.max(target.fatG, 1) * 0.6;
  return score;
}

/**
 * Generate a full day of eating that hits the macro prescription.
 * Uses a randomized best-of-N search over food combinations.
 */
export function generateDayPlan({ targets, profile = {}, date, meals = 4, seed, attempts = 14 } = {}) {
  const foods = allowedFoods(profile);
  if (!foods.length) throw new Error('No foods match the current diet and allergy filters.');

  const slotNames = mealSlotsFor(meals);
  const shares = slotNames.map((s) => SLOT_TEMPLATES[s].share);
  const shareTotal = shares.reduce((a, b) => a + b, 0);
  const rand = seededRandom(seed || `${date}-${profile.dietStyle}-${profile.allergies?.join('')}`);
  let best = null;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const used = new Set();
    const built = slotNames.map((slot, index) => {
      const share = shares[index] / shareTotal;
      const mealTarget = {
        kcal: targets.calories * share,
        protein: targets.proteinG * share,
        carbs: targets.carbsG * share,
        fat: targets.fatG * share,
      };
      return buildMeal(slot, mealTarget, foods, rand, used);
    });
    const totals = built.reduce(
      (acc, meal) => ({
        kcal: acc.kcal + meal.totals.kcal,
        protein: round(acc.protein + meal.totals.protein, 1),
        carbs: round(acc.carbs + meal.totals.carbs, 1),
        fat: round(acc.fat + meal.totals.fat, 1),
      }),
      { kcal: 0, protein: 0, carbs: 0, fat: 0 },
    );
    const candidate = { date, meals: built, totals };
    candidate.score = scorePlan(candidate, targets);
    if (!best || candidate.score < best.score) best = candidate;
  }

  // Aggregate grocery list.
  const groceryMap = new Map();
  for (const meal of best.meals) {
    for (const it of meal.items) {
      const existing = groceryMap.get(it.foodId) || { name: it.name, grams: 0, price: 0 };
      existing.grams += it.grams;
      const food = FOODS.find((f) => f.id === it.foodId);
      existing.price += ((food?.pricePer100g ?? 1) * it.grams) / 100;
      groceryMap.set(it.foodId, existing);
    }
  }

  const adherence = {
    caloriesPct: Math.round((best.totals.kcal / targets.calories) * 100),
    proteinPct: Math.round((best.totals.protein / targets.proteinG) * 100),
    carbsPct: Math.round((best.totals.carbs / targets.carbsG) * 100),
    fatPct: Math.round((best.totals.fat / targets.fatG) * 100),
  };

  const tips = [];
  if (adherence.proteinPct < 90) tips.push('Protein is a little low — add 100 g of Greek yogurt or a scoop of protein.');
  if (adherence.caloriesPct > 105) tips.push('Slightly over target — trim the carb portion at dinner.');
  if (adherence.caloriesPct < 95) tips.push('Slightly under target — add a piece of fruit or 30 g of oats.');
  if (!tips.length) tips.push('This plan lands within tolerance on calories and protein. Prep the protein sources in advance.');

  return {
    date,
    target: {
      calories: targets.calories,
      protein: targets.proteinG,
      carbs: targets.carbsG,
      fat: targets.fatG,
    },
    meals: best.meals.map((meal) => ({ ...meal, items: meal.items.filter((it) => it.grams > 0) })),
    totals: best.totals,
    adherence,
    grocery: [...groceryMap.entries()].map(([foodId, value]) => ({
      foodId,
      name: value.name,
      grams: Math.round(value.grams),
      price: round(value.price, 2),
    })),
    estimatedCost: round([...groceryMap.values()].reduce((sum, v) => sum + v.price, 0), 2),
    tips,
    generatedAt: new Date().toISOString(),
  };
}

export function nutritionGuidance(targets, profile = {}) {
  const rules = [
    `Hit ${targets.proteinG} g protein daily — spread it across 3-5 meals of 0.3-0.4 g/kg bodyweight each.`,
    `Keep fats at ${targets.fatG} g minimum; they support hormones and vitamin absorption.`,
    `Use ${targets.carbsG} g of carbs to fuel training — put the largest portion around your workout.`,
    `Aim for ${targets.fiberG} g fibre and ${Math.round(targets.waterMl / 100) / 10} L of water per day.`,
  ];
  if (profile.goal === 'fat_loss') rules.push('Prioritise volume foods (vegetables, lean protein) to stay full in a deficit.');
  if (profile.goal === 'muscle_gain') rules.push('Keep the surplus small; fast weight gain mostly adds fat.');
  return rules;
}
