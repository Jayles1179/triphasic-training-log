// Initial manually curated RPE strength exercise IDs. Not a full cross-program catalog; mobility and timed work need separate handling.
export const RPE_LIBRARY = {
  "rpe-squat": {
    "movement_pattern": "squat",
    "cns_demand": 3,
    "axial_load": 3,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "knee",
      "low_back",
      "hip"
    ],
    "laterality": "bilateral",
    "skill_level": "advanced",
    "est_set_time_sec": 150,
    "swap_tier3_id": "rpe-goblet-squat",
    "swap_tier4_id": "rpe-bw-box-squat",
    "default_rpe_range": [
      3,
      9.5
    ],
    "video_url": null,
    "cue_setup": "Set feet beneath the loaded bar",
    "cue_execution": "Brace then sit between your hips",
    "cue_tempo": "Lower smoothly and drive up steadily",
    "required_gear": [
      "barbell",
      "rack"
    ]
  },
  "rpe-goblet-squat": {
    "movement_pattern": "squat",
    "cns_demand": 2,
    "axial_load": 2,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "knee",
      "hip",
      "low_back"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 110,
    "swap_tier3_id": "rpe-bw-box-squat",
    "swap_tier4_id": "rpe-bw-box-squat",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Hold the weight against your chest",
    "cue_execution": "Sit between hips then stand tall",
    "cue_tempo": "Control descent and rise without bouncing",
    "required_gear": []
  },
  "rpe-db-box-squat": {
    "movement_pattern": "squat",
    "cns_demand": 2,
    "axial_load": 2,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "knee",
      "hip",
      "low_back"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 100,
    "swap_tier3_id": "rpe-bw-box-squat",
    "swap_tier4_id": "rpe-bw-box-squat",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Place a stable box behind you",
    "cue_execution": "Touch the box then stand tall",
    "cue_tempo": "Sit slowly then rise with control",
    "required_gear": []
  },
  "rpe-bw-box-squat": {
    "movement_pattern": "squat",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "knee",
      "hip"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 85,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Place a stable chair behind you",
    "cue_execution": "Sit lightly then stand up tall",
    "cue_tempo": "Lower slowly then stand without bouncing",
    "required_gear": []
  },
  "rpe-split-squat": {
    "movement_pattern": "squat",
    "cns_demand": 2,
    "axial_load": 2,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "knee",
      "hip",
      "low_back"
    ],
    "laterality": "unilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 140,
    "swap_tier3_id": "rpe-goblet-squat",
    "swap_tier4_id": "rpe-bw-box-squat",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Take a comfortable staggered standing stance",
    "cue_execution": "Bend both knees then stand tall",
    "cue_tempo": "Lower slowly and keep balance throughout",
    "required_gear": []
  },
  "rpe-deadlift": {
    "movement_pattern": "hinge",
    "cns_demand": 3,
    "axial_load": 3,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "low_back",
      "hip",
      "knee",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "advanced",
    "est_set_time_sec": 150,
    "swap_tier3_id": "rpe-db-deadlift",
    "swap_tier4_id": "rpe-glute-bridge",
    "default_rpe_range": [
      3,
      9.5
    ],
    "video_url": null,
    "cue_setup": "Set bar over the middle foot",
    "cue_execution": "Brace and stand with the bar",
    "cue_tempo": "Lift smoothly then lower under control",
    "required_gear": [
      "barbell"
    ]
  },
  "rpe-db-deadlift": {
    "movement_pattern": "hinge",
    "cns_demand": 2,
    "axial_load": 2,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "low_back",
      "hip",
      "knee",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 110,
    "swap_tier3_id": "rpe-glute-bridge",
    "swap_tier4_id": "rpe-glute-bridge",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Hold weights close to your thighs",
    "cue_execution": "Hinge hips backward then stand tall",
    "cue_tempo": "Lower slowly and stand without jerking",
    "required_gear": []
  },
  "rpe-db-rdl": {
    "movement_pattern": "hinge",
    "cns_demand": 2,
    "axial_load": 2,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "low_back",
      "hip",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 110,
    "swap_tier3_id": "rpe-glute-bridge",
    "swap_tier4_id": "rpe-glute-bridge",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Hold dumbbells against your upper thighs",
    "cue_execution": "Push hips back then stand tall",
    "cue_tempo": "Lower slowly while keeping weights close",
    "required_gear": []
  },
  "rpe-glute-bridge": {
    "movement_pattern": "hinge",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "hip",
      "low_back",
      "knee"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 70,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Lie down with both knees bent",
    "cue_execution": "Lift hips without arching your back",
    "cue_tempo": "Pause briefly then lower with control",
    "required_gear": []
  },
  "rpe-pull-through": {
    "movement_pattern": "hinge",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "hip",
      "low_back",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 100,
    "swap_tier3_id": "rpe-glute-bridge",
    "swap_tier4_id": "rpe-glute-bridge",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Face away from low cable anchor",
    "cue_execution": "Hinge backward then squeeze glutes gently",
    "cue_tempo": "Move smoothly without jerking the cable",
    "required_gear": [
      "cables"
    ]
  },
  "rpe-band-pull-through": {
    "movement_pattern": "hinge",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "hip",
      "low_back",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 85,
    "swap_tier3_id": "rpe-glute-bridge",
    "swap_tier4_id": "rpe-glute-bridge",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Face away from low band anchor",
    "cue_execution": "Hinge backward then stand up tall",
    "cue_tempo": "Control the band throughout each repetition",
    "required_gear": [
      "bands"
    ]
  },
  "rpe-bench": {
    "movement_pattern": "push_h",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 150,
    "swap_tier3_id": "rpe-db-bench",
    "swap_tier4_id": "rpe-incline-push-up",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Lie with feet planted and braced",
    "cue_execution": "Lower bar then press it upward",
    "cue_tempo": "Lower smoothly then press without bouncing",
    "required_gear": [
      "barbell",
      "bench"
    ]
  },
  "rpe-db-bench": {
    "movement_pattern": "push_h",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 110,
    "swap_tier3_id": "rpe-push-up",
    "swap_tier4_id": "rpe-incline-push-up",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Lie securely with feet planted firmly",
    "cue_execution": "Lower dumbbells then press them upward",
    "cue_tempo": "Control descent and press evenly upward",
    "required_gear": [
      "bench"
    ]
  },
  "rpe-push-up": {
    "movement_pattern": "push_h",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 80,
    "swap_tier3_id": "rpe-incline-push-up",
    "swap_tier4_id": "rpe-incline-push-up",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Place hands just outside shoulder width",
    "cue_execution": "Lower chest then press floor away",
    "cue_tempo": "Keep the body moving as one",
    "required_gear": []
  },
  "rpe-incline-push-up": {
    "movement_pattern": "push_h",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 75,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Place hands on a stable surface",
    "cue_execution": "Lower chest then press surface away",
    "cue_tempo": "Lower slowly and press up smoothly",
    "required_gear": []
  },
  "rpe-band-push-up": {
    "movement_pattern": "push_h",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 90,
    "swap_tier3_id": "rpe-push-up",
    "swap_tier4_id": "rpe-incline-push-up",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Secure band across your upper back",
    "cue_execution": "Lower chest then press floor away",
    "cue_tempo": "Control lowering against the band tension",
    "required_gear": [
      "bands"
    ]
  },
  "rpe-bb-press": {
    "movement_pattern": "push_v",
    "cns_demand": 2,
    "axial_load": 2,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist",
      "low_back"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 150,
    "swap_tier3_id": "rpe-db-press",
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Set bar at front shoulder height",
    "cue_execution": "Press overhead while keeping ribs down",
    "cue_tempo": "Lower carefully then press up smoothly",
    "required_gear": [
      "barbell"
    ]
  },
  "rpe-db-press": {
    "movement_pattern": "push_v",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist",
      "low_back"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 110,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Hold dumbbells beside your shoulder joints",
    "cue_execution": "Press overhead without arching your back",
    "cue_tempo": "Lower smoothly and press with control",
    "required_gear": []
  },
  "rpe-db-row": {
    "movement_pattern": "pull_h",
    "cns_demand": 2,
    "axial_load": 2,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist",
      "low_back"
    ],
    "laterality": "unilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 130,
    "swap_tier3_id": "rpe-cs-row",
    "swap_tier4_id": "rpe-band-row",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Support one hand on stable bench",
    "cue_execution": "Draw elbow back toward your hip",
    "cue_tempo": "Pause briefly then lower weight slowly",
    "required_gear": [
      "bench"
    ]
  },
  "rpe-cs-row": {
    "movement_pattern": "pull_h",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 105,
    "swap_tier3_id": "rpe-band-row",
    "swap_tier4_id": "rpe-band-row",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Rest chest securely against incline bench",
    "cue_execution": "Draw elbows back toward your ribs",
    "cue_tempo": "Pause briefly then lower weights slowly",
    "required_gear": [
      "bench"
    ]
  },
  "rpe-cable-row": {
    "movement_pattern": "pull_h",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist",
      "low_back"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 100,
    "swap_tier3_id": "rpe-cs-row",
    "swap_tier4_id": "rpe-band-row",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Sit tall facing the cable anchor",
    "cue_execution": "Draw handle toward your lower ribs",
    "cue_tempo": "Return slowly without rocking your torso",
    "required_gear": [
      "cables"
    ]
  },
  "rpe-band-row": {
    "movement_pattern": "pull_h",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 75,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Anchor band securely at chest height",
    "cue_execution": "Draw elbows back toward your ribs",
    "cue_tempo": "Return slowly while maintaining band control",
    "required_gear": [
      "bands"
    ]
  },
  "rpe-inverted-row": {
    "movement_pattern": "pull_h",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 85,
    "swap_tier3_id": "rpe-band-row",
    "swap_tier4_id": "rpe-band-row",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Set hands on a secured bar",
    "cue_execution": "Pull chest toward the bar gently",
    "cue_tempo": "Lower slowly while keeping torso firm",
    "required_gear": [
      "rack"
    ]
  },
  "rpe-band-pull-apart": {
    "movement_pattern": "pull_h",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 70,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Hold band in front at shoulder height",
    "cue_execution": "Pull hands apart without shrugging shoulders",
    "cue_tempo": "Return slowly maintaining light band tension",
    "required_gear": [
      "bands"
    ]
  },
  "rpe-pulldown": {
    "movement_pattern": "pull_v",
    "cns_demand": 2,
    "axial_load": 1,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 105,
    "swap_tier3_id": "rpe-db-pullover",
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Sit securely beneath the cable bar",
    "cue_execution": "Draw elbows down toward your sides",
    "cue_tempo": "Return slowly without swinging your torso",
    "required_gear": [
      "cables"
    ]
  },
  "rpe-pull-up": {
    "movement_pattern": "pull_v",
    "cns_demand": 3,
    "axial_load": 1,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "advanced",
    "est_set_time_sec": 110,
    "swap_tier3_id": "rpe-pulldown",
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      9.5
    ],
    "video_url": null,
    "cue_setup": "Grip secure overhead bar with control",
    "cue_execution": "Pull elbows down and chest upward",
    "cue_tempo": "Lower smoothly to a comfortable hang",
    "required_gear": [
      "pullUp"
    ]
  },
  "rpe-db-pullover": {
    "movement_pattern": "pull_v",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 100,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Lie securely holding one light dumbbell",
    "cue_execution": "Arc weight behind head then return",
    "cue_tempo": "Move slowly through comfortable shoulder range",
    "required_gear": [
      "bench"
    ]
  },
  "rpe-farmer": {
    "movement_pattern": "carry",
    "cns_demand": 2,
    "axial_load": 3,
    "equipment_tier": "dumbbells",
    "body_area_loaded": [
      "low_back",
      "hip",
      "knee",
      "elbow_wrist",
      "shoulder"
    ],
    "laterality": "bilateral",
    "skill_level": "intermediate",
    "est_set_time_sec": 100,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Hold weights securely beside your hips",
    "cue_execution": "Walk tall with short steady steps",
    "cue_tempo": "Walk smoothly without rushing or swaying",
    "required_gear": []
  },
  "rpe-pallof": {
    "movement_pattern": "core",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "full_gym",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist",
      "low_back"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 100,
    "swap_tier3_id": "rpe-band-pallof",
    "swap_tier4_id": "rpe-dead-bug",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Stand sideways beside chest height cable",
    "cue_execution": "Press hands forward without turning torso",
    "cue_tempo": "Pause briefly then return hands slowly",
    "required_gear": [
      "cables"
    ]
  },
  "rpe-band-pallof": {
    "movement_pattern": "core",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "shoulder",
      "elbow_wrist",
      "low_back"
    ],
    "laterality": "bilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 95,
    "swap_tier3_id": "rpe-dead-bug",
    "swap_tier4_id": "rpe-dead-bug",
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Stand sideways beside a secured band",
    "cue_execution": "Press hands forward without turning torso",
    "cue_tempo": "Pause briefly then return hands slowly",
    "required_gear": [
      "bands"
    ]
  },
  "rpe-dead-bug": {
    "movement_pattern": "core",
    "cns_demand": 1,
    "axial_load": 1,
    "equipment_tier": "bodyweight",
    "body_area_loaded": [
      "low_back",
      "hip",
      "shoulder"
    ],
    "laterality": "unilateral",
    "skill_level": "beginner",
    "est_set_time_sec": 85,
    "swap_tier3_id": null,
    "swap_tier4_id": null,
    "default_rpe_range": [
      3,
      8
    ],
    "video_url": null,
    "cue_setup": "Lie down with arms reaching upward",
    "cue_execution": "Extend opposite limbs without arching back",
    "cue_tempo": "Exhale slowly and return with control",
    "required_gear": []
  }
};
