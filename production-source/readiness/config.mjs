// Central tuning configuration — Readiness Rubric v2 (CGA Athletics Roundtable
// Packet v2, Dec 9 2026; settled rules in README.md, queue task 33).
export const CONFIG = {
  "version": "readiness-v2",
  "enabled": true,
  "pillarMax": {
    "autonomic": 25,
    "sleep": 25,
    "occupational": 30,
    "subjective": 20
  },
  "scoreMax": 100,
  "hrv": {
    "thresholds": [
      -0.5,
      -1
    ],
    "points": [
      15,
      8,
      0
    ]
  },
  "rhr": {
    "thresholds": [
      2,
      5
    ],
    "points": [
      10,
      5,
      0
    ]
  },
  "sleep": {
    "target": 8,
    "thresholds": [
      0.9,
      0.8,
      0.7
    ],
    "points": [
      25,
      18,
      10,
      0
    ],
    "efficiencyMin": 0.8,
    "efficiencyPenalty": 5
  },
  "occupation": {
    "shifts": [
      "off",
      "light",
      "normal",
      "hard",
      "brutal"
    ],
    "matrix": [
      [
        30,
        30,
        30
      ],
      [
        30,
        25,
        22
      ],
      [
        28,
        20,
        15
      ],
      [
        22,
        12,
        8
      ],
      [
        15,
        5,
        0
      ]
    ],
    "stepsMultiplier": 1.5,
    "stepRowDrop": 1,
    "zeroForcesTier3": false
  },
  "subjective": [
    10,
    8,
    5,
    2,
    0
  ],
  "baseline": {
    "minNights": 14,
    "windowDays": 30
  },
  // Packet v2 feedback loop: actual session RPE beating its target by 1.5+
  // two sessions running starts the next session one tier lower (never
  // past Tier 3 on feedback alone).
  "feedback": {
    "overrunRpe": 1.5,
    "sessions": 2,
    "maxTier": 3
  },
  "tiers": [
    80,
    60,
    40
  ],
  "overrides": {
    "painTier": 3,
    "sickTier": 4,
    "oneZeroTier": 2,
    "twoZeroTier": 3,
    "conflictPoints": 40,
    "conflictMaxTier": 2,
    "painStreak": 3
  },
  "prescription": {
    "1": {
      "fraction": 1,
      "cap": 9.5
    },
    "2": {
      "fraction": 1,
      "cap": 8
    },
    "3": {
      "fraction": 0.725,
      "cap": 7,
      "swapDemand": 3
    },
    "4": {
      "fraction": 0.5,
      "cap": 5,
      "maxMinutes": 30,
      "warmupMinutes": 8
    }
  },
  "defaultWarmupMinutes": 5,
  // Primary lifts are the template's authored main work. Readiness never
  // swaps, set-cuts or time-trims them; it only caps their RPE. The one
  // exception is acute pain in the body area they load (safety), where
  // the program's own pattern-matched alternative is used.
  "primaryFlags": ["primary","conjMain","anchorLift","mainLift"],
  "timeTrim": {"optionalRoles":["optional","finisher"],"accessoryRoles":["accessory"],"minimumAccessorySets":1},
  "equipment": [
    "bodyweight",
    "dumbbells",
    "full_gym"
  ],
  "skill": [
    "beginner",
    "intermediate",
    "advanced"
  ],
  "areas": [
    "knee",
    "low_back",
    "shoulder",
    "elbow_wrist",
    "hip"
  ],
  "patterns": [
    "squat",
    "hinge",
    "push_h",
    "push_v",
    "pull_h",
    "pull_v",
    "carry",
    "core"
  ]
};
