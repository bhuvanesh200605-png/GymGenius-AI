/**
 * Labelled utterance corpus for the GymGenius intent classifier.
 * Every phrase is used by `npm run train`; the trainer holds out 20% and
 * refuses to ship the model if holdout accuracy drops below 0.80.
 */
export const INTENTS = {
  greeting: [
    'hi', 'hello', 'hey coach', 'good morning', 'yo', 'hey there', 'whats up',
    'hi gymgenius', 'hello there coach', 'good evening', 'morning', 'hey you around',
    'hi coach how are you', 'hello coach', 'hey coach good to see you', 'hi there',
  ],
  calories_target: [
    'how many calories should i eat', 'whats my calorie target', 'how much should i eat to lose weight',
    'calories for my goal', 'daily calorie intake', 'what calorie deficit should i use',
    'how many kcal do i need', 'tell me my maintenance calories', 'calorie budget for today',
    'am i eating the right amount of calories', 'what should my daily calories be',
    'how many calories for fat loss', 'how many calories to build muscle', 'calorie goal breakdown',
    'what is my tdee', 'how many calories do i burn',
  ],
  macro_split: [
    'how much protein do i need', 'what should my macros be', 'protein carbs fat split',
    'how many grams of protein', 'macro breakdown for cutting', 'how much fat should i eat',
    'carbs target', 'whats my macro split', 'protein per kg', 'how many carbs on training days',
    'how much protein per day', 'fat and carb ratio', 'macros for muscle gain', 'macros for fat loss',
    'how do i split my macros',
  ],
  meal_idea: [
    'what should i eat for lunch', 'give me a meal plan', 'healthy dinner ideas', 'breakfast suggestion',
    'what can i cook with chicken', 'meal prep ideas', 'snack ideas high protein', 'i need a vegetarian meal',
    'dinner recipe', 'plan my meals for today', 'whats for dinner', 'easy high protein breakfast',
    'give me a grocery list', 'i need meal inspiration', 'what should i eat after training',
    'cheap healthy meals',
  ],
  workout_plan: [
    'give me a workout plan', 'what should i train today', 'build me a program',
    'how many days should i train', 'i need a push pull legs split', 'design my weekly routine',
    'what exercises should i do', 'make me a gym plan', 'i want to train 3 days a week',
    'upper lower split please', 'create a training program for me', 'what split should i use',
    'how should i structure my week', 'give me a full body workout', 'program for muscle growth',
  ],
  exercise_form: [
    'how do i squat properly', 'form check on my deadlift', 'my knees cave in when i squat',
    'how deep should i go', 'bench press technique', 'am i doing pushups right', 'tips for pull ups',
    'how to brace my core', 'deadlift hurts my back', 'squat form', 'how do i fix my rounded back',
    'chest up on squats', 'knee valgus correction', 'how to row with good form', 'push up elbow position',
  ],
  progress_check: [
    'how am i doing', 'am i making progress', 'show my progress', 'review my week', 'am i on track',
    'whats my weight trend', 'how much have i improved', 'check my stats', 'did i hit my targets',
    'summarize my progress', 'how consistent have i been', 'whats my adherence', 'show me my numbers',
    'how is my training going',
  ],
  weight_loss_rate: [
    'how fast should i lose weight', 'is 1 kg a week too fast', 'how long until i reach my goal weight',
    'safe rate of fat loss', 'why am i not losing weight', 'weight loss stalled', 'how much weight can i lose a month',
    'the scale isnt moving', 'i am losing too slowly', 'how quickly can i drop fat',
    'is my deficit working', 'plateau in fat loss',
  ],
  muscle_gain: [
    'how do i build muscle', 'how much muscle can i gain', 'bulking advice', 'how long to see gains',
    'should i bulk or cut', 'i want bigger arms', 'how to grow my chest', 'lean bulk calories',
    'why am i not gaining muscle', 'how to get bigger', 'hypertrophy tips', 'best rep range for growth',
    'can i build muscle in a deficit', 'how fast can i gain muscle',
  ],
  motivation: [
    'i dont feel like training', 'motivate me', 'im losing motivation', 'i want to quit',
    'im too tired to work out', 'give me a pep talk', 'i keep skipping the gym', 'help me stay consistent',
    'i have no energy today', 'i cant be bothered', 'make me feel better about training',
    'i failed today', 'i feel like giving up',
  ],
  injury_pain: [
    'my shoulder hurts', 'knee pain when i squat', 'i tweaked my back', 'is it safe to train with pain',
    'my elbow is sore', 'should i train through soreness', 'pain in my wrist during pushups',
    'my hip is painful', 'sharp pain in my knee', 'i have tendonitis', 'lower back is sore after deadlifts',
    'should i rest my shoulder',
  ],
  supplement: [
    'should i take creatine', 'what supplements do i need', 'is protein powder necessary',
    'pre workout recommendations', 'do i need bcaas', 'caffeine before training', 'vitamin d',
    'is creatine safe', 'how much protein powder', 'do supplements matter', 'which supplements actually work',
    'multivitamin advice',
  ],
  sleep_recovery: [
    'how much sleep do i need', 'i slept badly', 'recovery tips', 'should i deload', 'im always sore',
    'rest day advice', 'how to recover faster', 'my hrv is low', 'i feel run down', 'how many rest days',
    'do i need a rest day', 'sleep and muscle growth', 'i wake up tired',
  ],
  equipment_swap: [
    'i dont have a barbell', 'substitute for bench press', 'home workout no equipment', 'only dumbbells',
    'replace squats', 'no pull up bar', 'hotel gym workout', 'what can i do instead of deadlifts',
    'no machines at home', 'minimal equipment routine', 'swap exercise for my knee', 'alternatives for pull ups',
  ],
  missed_workout: [
    'i missed a workout', 'i skipped the gym yesterday', 'can i train twice today', 'i missed a week',
    'i failed my set', 'i didnt hit my calories', 'i ate too much today', 'i only did half my session',
    'i overslept and missed training', 'i have been inconsistent', 'i drank alcohol last night',
  ],
  emergency: [
    'i have chest pain', 'i feel dizzy', 'i fainted', 'numbness in my arm', 'sharp pain in my chest',
    'i think i tore something', 'i cant breathe properly', 'severe headache after training',
    'my heart is racing', 'i feel faint during squats', 'i heard a pop in my knee', 'i am in severe pain',
  ],
  thanks: [
    'thanks', 'thank you coach', 'appreciate it', 'cheers', 'great thanks', 'that helps a lot',
    'perfect thank you', 'nice one', 'you are the best', 'much appreciated', 'thanks for the help',
  ],
  who_are_you: [
    'who are you', 'what can you do', 'are you a real coach', 'how does this work', 'what is gymgenius',
    'help', 'what should i ask you', 'what are your features', 'are you a doctor', 'how do you work',
    'what can i ask', 'tell me about yourself',
  ],
};

export const TRAINING_DATA = Object.entries(INTENTS).flatMap(([label, phrases]) =>
  phrases.map((text) => ({ text, label })),
);

export const INTENT_LABELS = Object.keys(INTENTS);
