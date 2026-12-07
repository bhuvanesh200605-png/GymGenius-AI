
// GymGenius API Utilities

// Use the same origin as the website.
// Example: http://localhost:3002
const API_BASE = window.location.origin;

// Common API request handler
async function request(endpoint, options = {}) {
  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      credentials: 'include',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
      }
    });

    const data = await response.json();

    return data;

  } catch (error) {
    console.error(`API request failed: ${endpoint}`, error);

    return {
      ok: false,
      error: error.message || 'Unable to connect to server.'
    };
  }
}

// API client for GymGenius
export const api = {

  // =========================
  // AUTHENTICATION
  // =========================

  async register({ email, password }) {
    return request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  },

  async login({ email, password }) {
    return request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  },

  async logout() {
    return request('/api/auth/logout', {
      method: 'POST'
    });
  },

  async getAuthStatus() {
    return request('/api/auth/status');
  },

  // =========================
  // PROFILE
  // =========================

  async getProfile() {
    return request('/api/profile');
  },

  async updateProfile(data) {
    return request('/api/profile', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  // =========================
  // COACH AI
  // =========================

  async getTargets() {
    return request('/api/coach/targets', {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  async generateProgram() {
    return request('/api/coach/program', {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  async generateMealPlan() {
    return request('/api/coach/meal-plan', {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  async assessReadiness(data) {
    return request('/api/coach/readiness', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  async classifyIntent(text) {
    return request('/api/coach/intent', {
      method: 'POST',
      body: JSON.stringify({ text })
    });
  },

  async getNutritionGuidance() {
    return request('/api/coach/nutrition-guidance');
  },

  // =========================
  // HEALTH TRACKING
  // =========================

  async logWeight({
    weight_kg,
    body_fat_pct,
    note
  }) {
    return request('/api/health/weight', {
      method: 'POST',
      body: JSON.stringify({
        weight_kg,
        body_fat_pct,
        note
      })
    });
  },

  async logCheckin({
    sleep_hours,
    soreness,
    stress,
    energy,
    resting_hr,
    readiness,
    load_adjustment
  }) {
    return request('/api/health/checkin', {
      method: 'POST',
      body: JSON.stringify({
        sleep_hours,
        soreness,
        stress,
        energy,
        resting_hr,
        readiness,
        load_adjustment
      })
    });
  },

  // =========================
  // FOOD TRACKING
  // =========================

  async logFood({
    date,
    meal,
    food_id,
    grams,
    name,
    kcal,
    protein_g,
    carbs_g,
    fat_g
  }) {
    return request('/api/food/log', {
      method: 'POST',
      body: JSON.stringify({
        date,
        meal,
        food_id,
        grams,
        name,
        kcal,
        protein_g,
        carbs_g,
        fat_g
      })
    });
  }

};

// =========================
// GLOBAL CONFIGURATION
// =========================

window.GYMGENIUS = window.GYMGENIUS || {};

window.GYMGENIUS.config = {
  protocol: window.location.protocol.replace(':', ''),
  host: window.location.hostname,
  port: window.location.port,
  apiBase: API_BASE
};

// Make API available globally if needed
window.GYMGENIUS.api = api;

console.log('GymGenius API utilities initialized successfully.');
