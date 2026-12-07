# GymGenius AI

A virtual fitness coach web app. It calculates your calorie and macro targets, builds a workout program and daily meal plan, scores your daily readiness, tracks your weight and food, and answers fitness questions through an AI coach chat.

## Features

- **Accounts:** register, log in and log out, with hashed passwords and sessions
- **Profile:** goal, body stats, activity level, equipment, injuries, diet style
- **Targets:** personalised calories, protein, carbs, fat, fibre, water and BMI
- **Workout program:** a split based on your training days and equipment, with set tracking
- **Meal plan:** a daily plan matched to your calorie target, plus nutrition guidance
- **Readiness:** a live score from sleep, soreness, stress, energy and resting heart rate
- **AI coach:** answers questions on nutrition, training, form, supplements, recovery, injuries and motivation
- **Tracking:** weight history with a trend chart, and a food log
- **Interface:** dark and light themes, responsive layout for desktop and mobile

## Requirements

- [Node.js](https://nodejs.org) **22.5 or newer** (the app uses Node's built-in SQLite)
- No `npm install` needed, because there are no external dependencies

On Node 22.5 to 22.12, start the server with `node --experimental-sqlite server.js`.

## Run locally

```bash
git clone https://github.com/YOUR-USERNAME/gymgenius.git
cd gymgenius
node server.js
```

Open http://127.0.0.1:3002

**Demo login:** `demo@gymgenius.ai` / `GymGenius123!`

## Configuration

Set these environment variables if you need to change the defaults.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3002` | Port the server listens on |
| `HOST` | `127.0.0.1` | Use `0.0.0.0` when deploying |
| `NODE_ENV` | development | Set to `production` when deployed |
| `CORS_ORIGIN` | `*` | Your site's URL. Required (not `*`) in production |

## Project structure

```
gymgenius/
├── server.js              HTTP server, database, auth and API routes
├── package.json
├── public/
│   └── index.html         The whole frontend (HTML, CSS and JS)
├── src/ai/
│   ├── model.js           Text classifier trained from scratch
│   ├── knowledge.js       Coaching topics and answers
│   ├── extra-examples.js  More training phrasings
│   ├── coach.js           Safety rules and reply logic
│   ├── train.js           Training and evaluation script
│   └── intent-model.json  Trained model (created automatically if missing)
├── tests/
│   ├── coach.test.js      Automated tests
│   └── eval-set.js        Independent test questions
└── data/                  SQLite database (created automatically, not in Git)
```

## The AI coach

The coach is a small machine-learning model written in plain JavaScript, with no outside AI service. It turns each question into word features and uses softmax regression to pick one of **62 coaching topics**. The matching expert-written answer is then personalised with your profile, targets, program and weight history.

- **Safety first:** messages about chest pain or breathing trouble, self-harm, or extreme dieting are handled by fixed rules before the model runs.
- **Unknown questions:** low-confidence or off-topic questions get a polite fallback, not a guess.
- **Measured accuracy:** 95.9% on 121 held-out questions (99.1% on those it answered with confidence). The author wrote both the training data and the test questions, so real-world accuracy will likely be lower.
- **Limits:** it is not a general chatbot. It only covers its 62 topics.

Retrain after editing `knowledge.js` or `extra-examples.js`:

```bash
npm run train
```

Run the tests:

```bash
npm test
```

## API overview

All routes except `/api/auth/*` need a logged-in session.

| Area | Routes |
|---|---|
| Auth | `GET /api/auth/status`, `POST /api/auth/register`, `/login`, `/logout` |
| Profile | `GET`, `POST`, `PUT /api/profile` |
| Coach | `/api/coach/targets`, `/program`, `/meal-plan`, `/nutrition-guidance`, `POST /readiness`, `POST /intent`, `POST /chat`, `GET /suggestions` |
| Health | `GET`, `POST /api/health/weight`, `GET`, `POST /api/health/checkin` |
| Food | `GET`, `POST /api/food/log` |

## Deploying

GitHub only stores the code. To run the app online, use a Node host such as Render, Railway or Fly.io:

- Start command: `node server.js`
- Set `HOST=0.0.0.0`, `NODE_ENV=production` and `CORS_ORIGIN` to your site's URL
- Use Node 22.13 or newer
- Free tiers usually reset the database on restart. Use a persistent disk if you need to keep user data.

## Disclaimer

GymGenius AI gives general fitness and nutrition information only. It is not a doctor, dietitian or physiotherapist. See a qualified professional for injuries, medical conditions, pregnancy or medication questions.

## License

MIT