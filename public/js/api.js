import { api } from './utils.js';   
export const API = {
  // Auth endpoints
  async register({ email, password }) {
    return await api.register({ email, password });
  },
  
  async login({ email, password }) {
    return await api.login({ email, password });
  },
  
  async logout() {
    return await api.logout();
  },
  
  // Profile
  async getProfile() {
    return await api.getProfile();
  },
  
  async updateProfile(data) {
    return await api.updateProfile(data);
  },
  
  // Coach AI
  async getTargets() {
    return await api.getTargets();
  },
  
  async generateProgram() {
    return await api.generateProgram();
  },
  
  async generateMealPlan() {
    return await api.generateMealPlan();
  },
  
  async assessReadiness(data) {
    return await api.assessReadiness(data);
  },
  
  async classifyIntent(text) {
    return await api.classifyIntent(text);
  },
  
  async getNutritionGuidance() {
    return await api.getNutritionGuidance();
  },
  
  // Health tracking
  async logWeight({ weight_kg, body_fat_pct, note }) {
    return await api.logWeight({ weight_kg, body_fat_pct, note });
  },
  
  async logCheckin({ sleep_hours, soreness, stress, energy, resting_hr, readiness, load_adjustment }) {
    return await api.logCheckin({ sleep_hours, soreness, stress, energy, resting_hr, readiness, load_adjustment });
  },
  
  async logFood({ date, meal, food_id, grams, name, kcal, protein_g, carbs_g, fat_g }) {
    return await api.logFood({ date, meal, food_id, grams, name, kcal, protein_g, carbs_g, fat_g });
  }
};
window.API = API;

// Initialize on DOM load
document.addEventListener('DOMContentLoaded', () => {
  // Check authentication status
  checkAuthStatus();
});

async function checkAuthStatus() {
  try {
    const res = await fetch('/api/auth/status', { credentials: 'include' });
    const data = await res.json();
    if (data.ok) {
      // User is logged in
      window.appState.user = data.user;
      window.appState.profile = data.profile;
      // Show dashboard by default
      document.querySelectorAll('[data-screen]').forEach(el => el.classList.add('hidden'));
      document.querySelector('[data-screen="dashboard"]').classList.remove('hidden');
      // Load dashboard data
      loadDashboardData();
    } else {
      // User is not logged in
      showScreen('login');
    }
  } catch (e) {
    console.error('Auth check failed', e);
    showScreen('login');
  }
}

function showScreen(screen) {
  document.querySelectorAll('[data-screen]').forEach(el => el.classList.add('hidden'));
  const screens = {
    'login': document.getElementById('screen-login'),
    'dashboard': document.getElementById('screen-dashboard'),
    'program': document.getElementById('screen-program'),
    'meal': document.getElementById('screen-meal'),
    'readiness': document.getElementById('screen-readiness'),
    'intent': document.getElementById('screen-intent')
  };
  if (screens[screen]) {
    screens[screen].classList.remove('hidden');
  }
}

async function loadDashboardData() {
  if (!window.appState.user) return;
  
  const main = document.getElementById('mainContent');
  main.innerHTML = '<div class="loading">Loading...</div>';
  
  try {
    const [profileRes, targetsRes, readinessRes] = await Promise.all([
      fetch('/api/profile', { credentials: 'include' }),
      fetch('/api/coach/targets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        credentials: 'include'
      }),
      fetch('/api/coach/readiness', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sleepHours: 7, soreness: 2, stress: 3, energy: 4, restingHrDelta: 0 }),
        credentials: 'include'
      })
    ]);

    const profileData = await profileRes.json();
    const targetsData = await targetsRes.json();
    const readinessData = await readinessRes.json();

    if (!profileData.ok) throw new Error(profileData.error || 'Unknown error');

    renderDashboard(profileData.profile, targetsData.targets, readinessData.readiness);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="error">Failed to load dashboard: ${e.message}</div>`;
  }
}

function renderDashboard(profile, targets, readiness) {
  const main = document.getElementById('mainContent');
  const band = readiness.band;
  const bandColor = band === 'green' ? '#27ae60' : band === 'amber' ? '#f39c12' : '#e74c3c';
  
  main.innerHTML = `
    <section class="dashboard">
      <div class="stats-grid">
        <div class="stat-card">
          <h3>Daily Calories</h3>
          <p class="large">${targets.calories} kcal</p>
          <small>Target for ${targets.goalLabel}</small>
        </div>
        <div class="stat-card">
          <h3>Protein</h3>
          <p class="large">${targets.proteinG} g</p>
          <small>${Math.round(targets.proteinG / (targets.weightKg || 70) * 100)} g/kg</small>
        </div>
        <div class="stat-card">
          <h3>Carbs</h3>
          <p class="large">${targets.carbsG} g</p>
          <small>${Math.round(targets.carbsG / (targets.weightKg || 70) * 100)} g/kg</small>
        </div>
        <div class="stat-card">
          <h3>Fat</h3>
          <p class="large">${targets.fatG} g</p>
          <small>${Math.round(targets.fatG / (targets.weightKg || 70) * 100)} g/kg</small>
        </div>
        <div class="stat-card">
          <h3>Readiness</h3>
          <p class="large" style="color: ${bandColor}">${readiness.label} (${readiness.score}/100)</p>
          <small>${readiness.advice}</small>
        </div>
        <div class="stat-card">
          <h3>BMI</h3>
          <p class="large">${targets.bmi != null ? targets.bmi.toFixed(1) : 'N/A'}</p>
          <small>${targets.bodyFatPct != null ? `Body fat: ${targets.bodyFatPct}%` : ''}</small>
        </div>
      </div>
      
      <div class="actions" style="margin-top: 2rem;">
        <button class="btn-primary" onclick="API.generateProgram()">Generate Workout Program</button>
        <button class="btn-primary" onclick="API.generateMealPlan()">Generate Meal Plan</button>
        <button class="btn-secondary" onclick="API.assessReadiness({ sleepHours: 7, soreness: 2, stress: 3, energy: 4, restingHrDelta: 0 })">Refresh Readiness</button>
        <button class="btn-secondary" onclick="askCoach()">Ask Coach AI</button>
      </div>
      
      ${targets.warnings && targets.warnings.length > 0 ? `
        <div class="alert alert-warning" style="margin-top: 1.5rem; border-left: 4px solid ${'#e74c3c'};">
          <h4>⚠️ Coach Notes</h4>
          <ul>
            ${targets.warnings.map(w => `<li>${w}</li>`).join('')}
          </ul>
        </div>
      ` : ''}
    </section>
  `;
}

function renderProgram(program) {
  const main = document.getElementById('mainContent');
  let html = `<h2>Weekly Program: ${program.name}</h2>`;
  html += `<p>Goal: ${program.goalLabel} | ${program.weeks} weeks | ${program.daysPerWeek}-day split</p>`;
  
  program.days.forEach(day => {
    html += `
      <div class="program-day">
        <h3>${day.name}: ${day.focus}</h3>
        <p><strong>Est. time:</strong> ${day.estimatedMinutes} min | <strong>Total sets:</strong> ${day.totalSets}</p>
        <p><strong>Warmup:</strong> ${day.warmup.join('<br>')}</p>
        ${day.exercises.map(ex => `
          <div class="exercise">
            <h4>${ex.name}</h4>
            <p><strong>Role:</strong> ${ex.role} | <strong>Sets:</strong> ${ex.sets} × ${ex.reps.join('-')} RPE ${ex.rpe}</p>
            <p><strong>Rest:</strong> ${ex.restSec}s | <strong>Cues:</strong> ${ex.cues.join(', ')}</p>
            ${ex.timeBased ? `<p><strong>Tempo:</strong> ${ex.tempo}` : ''}
          </div>
        `).join('')}
        <p><strong>Cooldown:</strong> ${day.cooldown.join(', ')}</p>
      </div>
    `;
  });
  
  if (program.notes) {
    html += `<div class="card" style="margin-top: 1.5rem; border-left: 4px solid #3498db;">
      <h3>💡 Program Notes</h3>
      <p>${program.notes.join('<br>')}</p>
    </div>`;
  }
  
  main.innerHTML = html;
}

function renderMealPlan(plan) {
  const main = document.getElementById('mainContent');
  let html = `<h2>Meal Plan for ${plan.date}</h2>`;
  html += `<p>Target: ${plan.targets.calories} kcal | ${plan.targets.protein} g protein | ${plan.targets.carbs} g carbs | ${plan.targets.fat} g fat</p>`;
  html += `<p>Est. cost: $${plan.estimatedCost}</p>`;
  
  plan.meals.forEach(meal => {
    html += `
      <div class="meal-slot">
        <h3>${meal.title}</h3>
        <p><strong>${meal.label}</strong></p>
        <ul>
          ${meal.items.map(item => `<li>${item.name}: ${item.grams} g — ${item.kcal} kcal (P:${item.protein} g, C:${item.carbs} g, F:${item.fat} g)</li>`).join('')}
        </ul>
        <small>(${meal.totals.kcal} kcal | P:${meal.totals.protein} g | C:${meal.totals.carbs} g | F:${meal.totals.fat} g)</small>
      </div>
    `;
  });
  
  html += `
    <div class="card" style="margin-top: 2rem;">
      <h3>🛒 Grocery List</h3>
      <ul>
        ${plan.grocery.map(g => `<li>${g.name}: ${g.grams} g — $${g.price}</li>`).join('')}
      </ul>
      <p><strong>Total: $${plan.estimatedCost}</strong></p>
    </div>
  `;
  
  main.innerHTML = html;
}

function showReadiness(result) {
  const main = document.getElementById('mainContent');
  const band = result.band;
  const bandColor = band === 'green' ? '#27ae60' : band === 'amber' ? '#f39c12' : '#e74c3c';
  
  main.innerHTML = `
    <div class="card readiness-card">
      <h2>Readiness Score: <span style="color: ${bandColor}; font-size: 2rem;">${result.score}/100</span></h2>
      <p style="color: ${bandColor}; font-weight: 500; margin: 1rem 0;">${result.label}</p>
      <p>${result.advice}</p>
      
      <div style="margin-top: 1.5rem; text-align: left; max-width: 300px; margin-left: auto; margin-right: auto;">
        <h4>Key Factors</h4>
        <ul>
          ${result.factors.map(f => `<li><strong>${f.label}:</strong> ${f.impact > 0 ? 'positive' : 'negative'} impact (${f.impact})</li>`).join('')}
        </ul>
      </div>
    </div>
  `;
}

function askCoach() {
  const question = prompt('Ask your coach a question:', '');
  if (!question) {
    loadDashboardData();
    return;
  }
  
  // Show loading state
  const main = document.getElementById('mainContent');
  main.innerHTML = '<div class="loading">Processing your question...</div>';
  
  API.classifyIntent(question).then(data => {
    if (!data.ok) {
      main.innerHTML = `<div class="error">Failed to classify intent: ${data.error}</div>`;
      return;
    }
    
    const intent = data.intent;
    let response = `I understood your question as: **${intent.label}** (${(intent.confidence * 100).toFixed(1)}% confidence)`;
    
    if (intent.top) {
      response += '\n\nTop predictions:';
      intent.top.forEach(t => {
        response += `\n• ${t.label}: ${(t.probability * 100).toFixed(1)}%`;
      });
    }
    
    // Show relevant coach response based on intent
    switch(intent.label) {
      case 'calories':
        response += '\n\nBased on your profile, your daily calorie target is ' + (window.appState.profile ? (() => { const t = buildTargets(window.appState.profile); return t.rateLabel; })() : 'determined by your goals');
        break;
      case 'macro_split':
        response += '\n\nYour macro breakdown focuses on protein intake around ' + (window.appState.profile ? Math.round(buildTargets(window.appState.profile).proteinG / (window.appState.profile.weightKg || 70) * 100) + '% of calories' : 'determined by your goals');
        break;
      case 'meal_idea':
        response += '\n\nHere are some meal ideas tailored to your diet style and goals...';
        break;
      case 'workout_plan':
        response += '\n\nYour personalized program is ready - check the "Program" section!';
        break;
      case 'exercise_form':
        response += '\n\nForm check: focus on controlled movement, proper breathing, and maintaining good posture throughout each exercise.';
        break;
      case 'progress_check':
        response += '\n\nYour progress is tracked through weight logs, measurements, and performance data. Keep logging consistently!';
        break;
      case 'injury_pain':
        response += '\n\nSafety first - consider resting the affected area, reducing load, and consulting a medical professional if pain persists.';
        break;
      case 'motivation':
        response += '\n\nKeep going! Remember your "why" and celebrate small wins along the way.';
        break;
      case 'who_are_you':
        response += '\n\nI\'m GymGenius AI, your intelligent virtual fitness coach! I help with personalized workout plans, nutrition guidance, and progress tracking.';
        break;
      default:
        response += '\n\nI\'m here to help with your fitness goals! Ask me about calories, macros, workouts, or nutrition.';
    }
    
    renderCoachResponse(response, intent);
  }).catch(err => {
    console.error(err);
    main.innerHTML = `<div class="error">Error communicating with coach AI</div>`;
  });
}

function renderCoachResponse(text, intent) {
  const main = document.getElementById('mainContent');
  main.innerHTML = `
    <div class="card coach-response">
      <div class="coach-response-header">
        <h2>GymGenius AI Coach</h2>
      </div>
      <div class="coach-response-body">
        <p>${text}</p>
      </div>
      ${intent && intent.margin ? `<p><strong>Confidence:</strong> ${(intent.margin * 100).toFixed(1)}%</p>` : ''}
      <div class="coach-response-footer">
        <button class="btn-secondary" onclick="loadDashboardData()">Back to Dashboard</button>
        <button class="btn-secondary" onclick="askCoach()">Ask Another Question</button>
      </div>
    </div>
  `;
}

