// Exercise demonstrations — shared by every program.
// Dec 18 update: reviewed original photo guides supersede external videos for exact listed names.
//
// STANDING RULE (Jason, 2026-12-14): every exercise on every template —
// today's and every future one — opens a demonstration video when the
// member taps the exercise. This replaced the "Show me how" photo book
// (exercise-media.js + movement-diagrams.js), which covered only part of
// the library.
//
// Jason, 2026-12-14 (later): no search results and no leaving the app.
// Every exercise is pinned to ONE specific demo of that exercise, and the
// demo plays in a pop-up player inside CGA. Videos are free YouTube demos
// played through YouTube's embedded player (youtube-nocookie.com) — no
// paid library, no subscription. To swap in Jason's own filmed demo
// later, change that exercise's entry here.
//
// pinnedExerciseVideos: "Exact exercise name as the templates write it"
// -> "YouTube video id", or "id@seconds" to start the demo partway in.
// exercise-videos.check.mjs fails the build if any exercise a member can
// see (workouts in every week, every Alternatives option, unload swaps,
// conditioning plans) is missing here, and exercise-videos-live.check.mjs
// fails it if any pinned video is gone or no longer allows embedding.
const pinnedExerciseVideos = {
  "Push jerk": "V-hKuAfWNUw",
  "Lateral two-foot hop and stick": "A3AjXWlwn58",
  "Small diagonal hop and stick": "ZcFBEjUV8sU",
  "Easy walk": "mtPeslIoU4w",
  "Zone 2 · steady bike": "gWosN1CY4bg",
  "Zone 2 · steady row": "4zWu1yuJ0_g",
  "Tempo push-up": "B2QZkEu-n0g",
  "Step-back push-up burpee": "fIbzc1iSL5k",
  "Tempo incline push-up": "yAbg3_pJKvw",
  "Tempo band-resisted push-up": "amFEu1zYUfQ",
  "Paused bodyweight squat": "l83R5PblSMA",
  "Paused dumbbell box squat": "mIJub2k6YNg",
  "Paused glute bridge": "sh63qy5EV_8",
  "Tempo inverted row": "9fItzuh9Iok",
  "Paused dead bug": "o4GKiEoYClI",
  "Tempo dumbbell row": "DMo3HJoawrU",
  "Paused chest-supported row": "nl2MnK1i504",
  "Tempo dumbbell RDL": "hQgFixeXdZo",
  "Paused split squat": "yAsy-VHC9VM",
  "Paused goblet squat": "CkFzgR55gho",
  "Paused dumbbell overhead press": "e_f5oodNEcI",
  "Acceleration wall drive": "MuPO1ywwEr8",
  "Aerobic run–walk": "65_LMjoYFaI",
  "Air squats + row": "ckvHymGK3s0",
  "Alactic bike sprints": "PHReR7tC_tw",
  "Alactic bike sprints + steady ride": "PHReR7tC_tw",
  "Alactic rowing sprints": "1oMacNz9Q6s",
  "Alactic rowing sprints + steady row": "1oMacNz9Q6s",
  "Alactic treadmill sprints": "Wt5xjf3O1Fs",
  "Alactic treadmill sprints + steady walk": "Wt5xjf3O1Fs",
  "Assisted pull-up": "__TzXC-Hc_4",
  "Back squat": "rrJIyZGlK8c",
  "Back squat primer": "rrJIyZGlK8c",
  "Band crunch": "6_LTYmLRimU",
  "Band face pull": "-OLLEdpDh9I",
  "Band Pallof press": "HXrLaqNIkTs",
  "Band pull-apart": "MnDpmNYUjbc",
  "Band pull-through": "ZuKowDpVVXM",
  "Band pulldown": "ZyTW6BIpnRw",
  "Band push-up": "Hzhyjhq9tQo",
  "Band pushdown": "qyZmxVS5_Z0",
  "Band row": "LSkyinhmA8k",
  "Band-assisted pull-up": "__TzXC-Hc_4",
  "Band-assisted vertical jump or pogos": "c2LBofIzUqs",
  "Band-resisted push-up": "amFEu1zYUfQ",
  "Banded abduction": "fR_yq6V4yxc",
  "Barbell bench press": "CjHIKDQ4RQo",
  "Barbell block pull": "aDKDXSjEnz8",
  "Barbell deadlift": "yPqv3ejnZvc",
  "Barbell floor press": "9vYCwtHkWgI",
  "Barbell front squat": "Q1Ypb8ZNzI4",
  "Barbell glute bridge": "DQv1IMQDbE4",
  "Barbell incline press": "PZ7waXzAzZc",
  "Barbell overhead press": "cGnhixvC8uA",
  "Barbell Romanian deadlift": "xgusDooVfKU",
  "Barbell row": "bm0_q9bR_HA",
  "Barbell speed deadlift": "FyiigIjT2mo",
  "Bear crawl": "vg5hegN6pk0",
  "Below-knee hang power clean": "7YuQd7cdQxM",
  "Bench-supported dumbbell row": "DMo3HJoawrU",
  "Benchmark · Goblet squat reps": "CkFzgR55gho",
  "Benchmark · Hip thrust top set": "Zp26q4BY5HE",
  "Benchmark · Side plank hold": "0bBdgybHODU",
  "Benchmark — power clean heavy single": "KjGvwQl8tis",
  "Benchmark — squat top set": "rrJIyZGlK8c",
  "Benchmark — vertical jump": "j260zYfRz8Q",
  "Bent-knee calf raise": "-1s4TMcicYM",
  "Bent-knee side plank": "zyWErbajjTM",
  "Bent-knee side plank reach-through": "zFlXifNXBGg",
  "Bent-over dumbbell row": "6gvmcqr226U",
  "Bike + farmer carry": "8OtwXwrJizk",
  "Bird dog": "xEDnlOxeJH4",
  "Board press": "6hdJkxMLFq8",
  "Bodyweight box squat": "7LpLZOdz68A",
  "Bodyweight reverse lunge": "Rd986_TXFXc",
  "Bodyweight split squat": "JLW4AVzdzTc",
  "Bodyweight squat": "l83R5PblSMA",
  "Bodyweight squat jump": "BRfxI2Es2lE",
  "Bodyweight squats + brisk walk": "ckvHymGK3s0",
  "Box jump": "kNIInK_Le8I",
  "Box squat": "JYxj9fSe5yw",
  "Brisk intervals + recovery": "mtPeslIoU4w",
  "Brisk treadmill walk": "jkJkmy8IHXU",
  "Brisk walk + bodyweight squats": "ckvHymGK3s0",
  "Brisk walking intervals": "mtPeslIoU4w",
  "Broad hip snap": "2W_gXhut5S8",
  "Burpee": "NCqbpkoiyXE",
  "Cable chest press": "sh92B-_2O48",
  "Cable face pull": "eFxMixk_qPQ",
  "Cable glute kickback": "dU1R-AHW4IM",
  "Cable hip abduction": "bGlm-qTnfTI",
  "Cable lat pulldown": "lueEJGjTuPQ",
  "Cable lateral raise": "Az_0nsym9AY",
  "Cable lift": "mvvu8imyMFs",
  "Cable Pallof press": "SY5lRzBPtM4",
  "Cable pull-through": "pv8e6OSyETE",
  "Cable pushdown": "AsYmuy2wlzo",
  "Cable reverse fly": "jAnkS4u8mN0",
  "Cable wood chop": "pAplQXk3dkU",
  "Chest-supported DB row": "nl2MnK1i504",
  "Chest-supported dumbbell reverse fly": "Wa4VdaERx_s",
  "Chest-supported dumbbell row": "nl2MnK1i504",
  "Chin-up": "T78xCiw_R6g",
  "Close-grip bench press": "DzA2xZhDGeo",
  "Close-grip incline press": "cI7uZziEczY",
  "Close-grip push-up": "5afQUU8VllM",
  "Conversational run": "Lhrae87EpWM",
  "Counter push-up": "cfz3pEDB2ug",
  "Countermovement jump": "FWbDPbzOwws",
  "DB bench press": "YQ2s_Y7g5Qk",
  "DB farmer carry": "7mzKcADa46c",
  "DB overhead press": "e_f5oodNEcI",
  "DB reverse lunge": "mPlGI2EoRIQ",
  "DB Romanian deadlift": "hQgFixeXdZo",
  "Dead bug": "o4GKiEoYClI",
  "Deadlift": "yPqv3ejnZvc",
  "Decline push-up": "QBlYp-EwHlo",
  "Deficit deadlift": "CpWsUsqBtN8",
  "Diagonal step and stick": "CRIgM8L5ObM",
  "Dips": "U7HeutDqS_w",
  "Double dumbbell front squat": "MJao9o7ROs0",
  "Double dumbbell front-rack carry": "DrcFCCtHsvE",
  "Dumbbell bench press": "YQ2s_Y7g5Qk",
  "Dumbbell box squat": "mIJub2k6YNg",
  "Dumbbell deadlift": "plb5jEO4Unw",
  "Dumbbell floor extension": "2XDPNh7a8p8",
  "Dumbbell floor press": "T0Y3OBF1bNI",
  "Dumbbell front squat": "MJao9o7ROs0",
  "Dumbbell hang clean": "8r44xv_Aqbw",
  "Dumbbell hang high pull": "iryx4MhTJJE",
  "Dumbbell kickstand RDL, shorter range": "-ULvnca_WMs",
  "Dumbbell kickstand Romanian deadlift": "-ULvnca_WMs",
  "Dumbbell lateral lunge": "R8jArZG2J6Q",
  "Dumbbell lateral step-up": "z6WChpJB08Q",
  "Dumbbell overhead press": "e_f5oodNEcI",
  "Dumbbell pullover": "FK4rHfWKEac",
  "Dumbbell push press": "sElIkjcfyNY",
  "Dumbbell reverse lunge": "mPlGI2EoRIQ",
  "Dumbbell Romanian deadlift": "hQgFixeXdZo",
  "Dumbbell row": "DMo3HJoawrU",
  "Dumbbell snatch": "f3s7oAavsAc",
  "Dumbbell split squat": "yAsy-VHC9VM",
  "Dumbbell squat to a bench": "GDBbonl725s",
  "Dumbbell step-up": "2bjBtT94Zxo",
  "Dumbbell suitcase carry": "y-hn_Ha1-RE",
  "Dumbbell swing": "uB-fq0HqGK0",
  "Dumbbell thruster": "1KYPZ-Jzo3w",
  "Dumbbell thrusters + row": "1KYPZ-Jzo3w",
  "Easy incline treadmill walk": "NAsObfFJXvE",
  "Easy mobility walk": "mtPeslIoU4w",
  "Easy outdoor run–walk": "65_LMjoYFaI",
  "Easy recovery": "mtPeslIoU4w",
  "Easy row": "4zWu1yuJ0_g",
  "Easy spin": "gWosN1CY4bg",
  "Easy treadmill walk": "jkJkmy8IHXU",
  "Easy walk outdoors": "mtPeslIoU4w",
  "Elevated side plank": "bHlngObYDrs",
  "Engine finisher · dumbbell thrusters + row": "1KYPZ-Jzo3w",
  "Engine finisher · lunges + engine": "tQNktxPkSeE",
  "Engine finisher · row + farmer carry": "8OtwXwrJizk",
  "Engine finisher · wall balls + row": "fpUD0mcFp_0",
  "Explosive cable press": "W69bmlOPoQc",
  "Extra Work Day — carries + incline walk": "8OtwXwrJizk",
  "Extra Work Day — easy walk + mobility": "-CiWQ2IvY34",
  "Extra Work Day — incline walk + band work": "NAsObfFJXvE",
  "Farmer carry": "7mzKcADa46c",
  "Farmer's carry": "7mzKcADa46c",
  "Fast incline push-up": "yAbg3_pJKvw",
  "Fast knee push-up": "WcHtt6zT3Go",
  "Fast squat to calf raise": "_qZbZtnzync",
  "Fast standing march": "oeBQGTG-HME",
  "Fast wall push-up": "YB0egDzsu18",
  "Flat dumbbell bench press": "YQ2s_Y7g5Qk",
  "Flat walk": "mtPeslIoU4w",
  "Frog pump": "MQ62r2V7Lw8",
  "Gentle mobility": "-CiWQ2IvY34",
  "Gentle treadmill walk": "jkJkmy8IHXU",
  "Glute bridge": "sh63qy5EV_8",
  "Goblet carry": "9mZj2Deap3Q",
  "Goblet lateral lunge": "QaA6CEVw7nk",
  "Goblet reverse lunge": "g5bphe5eFu8",
  "Goblet squat": "CkFzgR55gho",
  "Goblet squat + push press + bike": "CkFzgR55gho",
  "Good morning": "0Syp9iyINZ4",
  "Half-kneeling ankle rock": "YVLIBMsHRcE",
  "Half-kneeling cable chop": "fYVKVAbbFTM",
  "Half-kneeling cable lift": "k2uD7NMdNlA",
  "Half-kneeling cable Pallof press": "3yU-y1WiIaE",
  "Half-kneeling cable rotation": "k--dW53UQWs",
  "Half-kneeling medicine-ball chop": "tWq5I5K9B6I",
  "Half-kneeling pallof press": "jT4fAKZkfr4",
  "Half-kneeling single-arm cable press": "5k2Bz_XR37U",
  "Half-kneeling single-arm DB press": "4DUIY95jX6Y",
  "Half-kneeling single-arm dumbbell press": "4DUIY95jX6Y",
  "Half-kneeling thoracic rotation": "VkGwj9ps4EA",
  "Hamstring walkout": "jQ9BcglfyVo",
  "Hand-release push-up": "kfnMuP5JgIw",
  "Hang power clean": "efHjodEVf9w",
  "Hang power snatch": "SpDPcj0W3Yw",
  "Hanging knee raise": "RD_A-Z15ER4",
  "Heel tap": "4Ue3F_4kss8",
  "Heel tap dead bug": "S41uQmCR54c",
  "Heel walk": "Pa_W6BNgCYM",
  "Heel-dig bridge": "5zFwQVgaCLk",
  "Hex-bar deadlift": "v709aJKv-gM",
  "High-bar back squat": "A8q5eEktLAw",
  "High-incline push-up": "yAbg3_pJKvw",
  "Hip hinge drill": "mg35BfA-0ZM",
  "Hip thrust": "Zp26q4BY5HE",
  "Incline chest-supported dumbbell row": "nl2MnK1i504",
  "Incline DB bench press": "ERBtXDwiGDw",
  "Incline push-up": "yAbg3_pJKvw",
  "Inverted barbell row": "RJmTEW5-EmE",
  "Inverted row": "9fItzuh9Iok",
  "Jumping lunges": "O-rntsAALBo",
  "Kettlebell deadlift": "l6gDwf3xC6s",
  "Kettlebell goblet box squat": "LTtBcIJG-_U",
  "Kettlebell goblet carry": "9mZj2Deap3Q",
  "Kettlebell high pull": "mP1BHxBeAEM",
  "Kettlebell Romanian deadlift": "keiZFdUgvKQ",
  "Kettlebell swing": "1cVT3ee9mgU",
  "Kettlebell thruster": "y0QfDZvoJcQ",
  "Kickstand dumbbell RDL": "-ULvnca_WMs",
  "Landmine press": "5Cs27w8WVz4",
  "Lat pulldown": "lueEJGjTuPQ",
  "Lateral bound and stick": "4nTDP0G3nhc",
  "Lateral raise": "XPPfnSEATJA",
  "Lateral step and stick": "kzjp2dQLhfk",
  "Lateral step-overs": "6O9tCAwLW8E",
  "Light DB squat jump": "XOTO2qWRy9U",
  "Light suitcase carry": "y-hn_Ha1-RE",
  "Light treadmill walk": "jkJkmy8IHXU",
  "Low alternating step taps": "079dU2F7uTI",
  "Low box jump": "kNIInK_Le8I",
  "Low dumbbell step-up": "7AtIjR-QqVA",
  "Low pogos": "c2LBofIzUqs",
  "Low step-up": "JsSc5bdwcak",
  "Low vertical jump and stick": "v08v6VVLfb8",
  "Lying knee tuck": "5NVUphKkwUA",
  "March in place": "QilgMPG7OaA",
  "Med-ball chest throw": "CoBdnuuzHYU",
  "Medicine-ball chest pass": "e-zHTwXA8mE",
  "Medicine-ball overhead throw": "SjWwAEPvJvU",
  "Medicine-ball scoop toss": "sakYD1omY9A",
  "Medicine-ball slam": "DMrxbUgoZTg",
  "Medicine-ball wall throw": "GXeuhzDd0po",
  "Mobility flow": "-CiWQ2IvY34",
  "Mountain climbers": "hq_0YlyfqGM",
  "Neutral-grip dumbbell bench press": "315SmTiVJAU",
  "Neutral-grip pulldown": "aoHXhJ2x2BQ",
  "Nordic curl negatives": "kjv4WQXWl_A",
  "Norwegian 4×4 · bike": "3r0Kd3G4kek",
  "Norwegian 4×4 · rower": "3r0Kd3G4kek",
  "Norwegian 4×4 · treadmill": "3r0Kd3G4kek",
  "One-arm dumbbell row": "DMo3HJoawrU",
  "Pallof press": "HXrLaqNIkTs",
  "Paused bench press": "K4BIkKGKy9k",
  "Pike push-up": "XckEEwa1BPI",
  "Pin press": "xSbsCz8ix9I",
  "Plank": "bfF8XbmvXd0",
  "Plyo push-up": "QlsBDcMK9EY",
  "Power clean": "KjGvwQl8tis",
  "Practice countermovement jump": "FWbDPbzOwws",
  "Practice DB squat jump": "XOTO2qWRy9U",
  "Practice low pogos": "c2LBofIzUqs",
  "Prone band hamstring curl": "M_dUNslNjBU",
  "Prone glute squeeze": "SPdwK4R-zsw",
  "Prone single-arm W raise": "mP0LyrDSEbk",
  "Prone snow angel": "gt0SjX7ke3A",
  "Prone T raise": "LSy6R7j3PDc",
  "Prone W raise": "tl9GV1DjwYs",
  "Prone Y raise": "LSy6R7j3PDc",
  "Pull-up": "vw5Xmu5CIew",
  "Push press": "HKx22sWywxc",
  "Push-up": "WDIpL0pjun0",
  "Quadruped reach-through": "G_1qX_7o0zc",
  "Quadruped shoulder reach": "ElR3rm-ZbCU",
  "Quick heel raises": "MW2WG5l-fYE",
  "Quick low line hops": "jr_kIU2Ad1w",
  "Rack pull": "WkfOa33J-QM",
  "Rear-delt raise": "3gJXpfwg_go",
  "Rear-foot-elevated split squat": "MGh5po3i5cE",
  "Recovery walk": "mtPeslIoU4w",
  "Relaxed outdoor walk": "mtPeslIoU4w",
  "Reverse lunges + engine": "Rd986_TXFXc",
  "Ring row": "xhlReCpAE9k",
  "Rotational med-ball throw": "4xNmrqVz4ZY",
  "Run + suitcase carry": "y-hn_Ha1-RE",
  "Safety squat bar squat": "2bkidbmb8Tk",
  "Sandbag bear-hug carry": "eMJ4g9eQ5vs",
  "Sandbag front-load carry": "XEUS5zhAy6k",
  "Seated ankle dorsiflexion": "nP2Jab5DAds",
  "Seated cable row": "xQNrFHEMhI4",
  "Seated dumbbell calf raise": "fFWpWJy8ybU",
  "Seated dumbbell overhead press": "-Xa2xYhPl-0",
  "Seated fast march": "xxf93bq9-vA",
  "Seated march": "xxf93bq9-vA",
  "Seated medicine-ball chest pass": "nRUK0iPDXEQ",
  "Seated single-arm dumbbell press": "9DB2kibw0os",
  "Seated toe raise": "ohvR3shCV90",
  "Shallow supported split squat": "vUikQQsXCbg",
  "Short lateral bound and stick": "6e1E3vsB8E4",
  "Short run–walk": "65_LMjoYFaI",
  "Short-range hamstring walkout": "jQ9BcglfyVo",
  "Side plank": "0bBdgybHODU",
  "Side plank with rotation": "DXQ9YKHtcsk",
  "Side plank with staggered feet": "ZC-BLD4hi6I",
  "Side steps": "X0jsl2ZrXug",
  "Side-lying abduction": "g9FtnmsIYgI",
  "Single-arm cable pulldown": "PTmdK_N9iTI",
  "Single-arm cable row": "_HuCbiiHGk0",
  "Single-arm dumbbell row": "DMo3HJoawrU",
  "Single-arm front rack carry": "5LxGhM6uqxk",
  "Single-arm wall press": "OqwLYAlo_gs",
  "Single-leg balance reach": "Mo4P9Y_AQt8",
  "Single-leg bridge, shorter range": "sVfp4LN9niA",
  "Single-leg dumbbell Romanian deadlift": "IlOrGu1qzWs",
  "Single-leg glute bridge": "sVfp4LN9niA",
  "Single-leg Romanian deadlift": "lI8-igvsnVQ",
  "Sit-to-stand": "ITv-_BkcrD0",
  "Skater hops": "Hc9_FQgIeeg",
  "Slider hamstring curl": "kkkTfzi2gj4",
  "Slow treadmill walk": "jkJkmy8IHXU",
  "Small two-foot line hop": "jr_kIU2Ad1w",
  "Snap-down to athletic stance": "xG5lse9_QwI",
  "Snatch balance drill": "8KKQTdnxWso",
  "Speed bench press": "S1KezmFYbVg",
  "Speed box squat": "JEoWFeMFX44",
  "Split squat": "hXpGSa5HYqY",
  "Split-stance cross-body reach": "sRgTHx5zY5A",
  "Squat to calf raise": "_qZbZtnzync",
  "Squat to pins": "9bg9j2yLN_I",
  "Stability-ball back extension": "b_Iri5nayDk",
  "Stability-ball dead bug": "YJ5bdWsArg8",
  "Stability-ball dumbbell bench press": "ladkmO31ZiU",
  "Stability-ball hamstring curl": "GuBKVfK-Kt4",
  "Lying leg curl": "bvs-Y_qgghE",
  "Stability-ball rollout": "zeSD85M2t6c",
  "Staggered glute bridge": "0rM_JMXgOZI",
  "Standing ankle rock": "Ft6Xswa4iXU",
  "Standing cable crunch": "g8YWFMSJFIc",
  "Standing cable rotation": "61ara6KJdrU",
  "Standing calf raise": "g_E7_q1z2bo",
  "Standing controlled march": "AcFdxoS7s-Q",
  "Standing fast arm drive": "6RKVRN1dmqQ",
  "Standing medicine-ball chop": "iAFN2KFB3D8",
  "Standing medicine-ball lift": "fbdwUb14E3M",
  "Standing medicine-ball scoop toss": "YfI7NTlMrlw",
  "Standing one-arm dumbbell press": "rXZWWoJPucM",
  "Standing scapular retraction": "UHlhyti-RBQ",
  "Standing single-arm dumbbell press": "rXZWWoJPucM",
  "Standing toe raise with support": "jbh9Wzt2Lfk",
  "Standing trunk rotation": "ROZy7jawHf4",
  "Standing vertical jump": "j260zYfRz8Q",
  "Steady aerobic work": "NAsObfFJXvE",
  "Steady bike": "gWosN1CY4bg",
  "Steady brisk walk": "mtPeslIoU4w",
  "Steady incline walk": "NAsObfFJXvE",
  "Steady row": "4zWu1yuJ0_g",
  "Step-up": "7AtIjR-QqVA",
  "Step-ups + engine": "7AtIjR-QqVA",
  "Suitcase carry": "y-hn_Ha1-RE",
  "Suitcase hold": "EAwg5mCHOCY",
  "Suitcase march": "ycMGnRpW1Cg",
  "Sumo deadlift": "pfSMst14EFk",
  "Supine alternating march": "KPB2EAs-hyE",
  "Supported ankle circles": "mzTQGYGI0Ng",
  "Supported hip extension": "7WrpeftqVPQ",
  "Supported knee drive": "lGsMmiLMj3o",
  "Supported lateral lunge": "4M3aMcZZHRE",
  "Supported lateral weight shift": "9RUeCsT7KlE",
  "Supported low step-up": "wfhXnLILqdk",
  "Supported reverse lunge": "P7DvDfbRsTo",
  "Supported single-leg balance reach": "Mo4P9Y_AQt8",
  "Supported single-leg calf raise": "qPd73snQfUs",
  "Supported single-leg dumbbell RDL": "_DhDkij1vxY",
  "Supported single-leg stance": "HTVVv4ESgms",
  "Supported split squat": "vUikQQsXCbg",
  "Supported squat": "OViE2ghEop0",
  "Supported step-up": "wfhXnLILqdk",
  "Supported toe tap": "X-hU7UBBny0",
  "Tall clean drill": "ykbhwR21ImE",
  "Tall-kneeling medicine-ball slam": "qVqEkYRFPbo",
  "Tandem stance reach": "ra7tzlPxnsQ",
  "Trap-bar deadlift": "v709aJKv-gM",
  "Treadmill test · 15 min at 4% incline": "NAsObfFJXvE",
  "Treadmill walk": "jkJkmy8IHXU",
  "Treadmill walk · intervals": "jkJkmy8IHXU",
  "Treadmill walk · steady": "jkJkmy8IHXU",
  "Vertical jump and stick": "gObPFKgofYE",
  "Walk-out burpee": "u6VuTOK4oko",
  "Wall balls + row": "fpUD0mcFp_0",
  "Wall push-up": "wIPJvBQs7RA",
  "Wall-supported shin raise": "0uqjYI0pwyc",
  "Wide-stance good morning": "z4csNMPWwx0",
  "Zone 2 · steady incline walk or jog": "NAsObfFJXvE"
};

// Timing-only variants may use their exact base movement video, but the
// CGA prescription must be visible alongside it. Multi-variant burpee
// candidate still requires individual playback/form review.
const exerciseVideoVariantCues = {
  "Benchmark — broad jump": "From a stationary two-foot stance, swing the arms and jump forward; land on both feet and hold the landing. Reset before measuring the next attempt.",
  "Broad jump": "Load the hips, swing the arms, jump forward and land softly on both feet. Reset before your next rep.",
  "Standing broad jump": "Start stationary, swing the arms and jump forward from both feet; land softly with knees tracking the toes.",
  "Russian twist": "Sit with knees bent and feet supported. Rotate the rib cage and hands together slowly, keeping the pelvis still.",
  "Tuck jump": "Jump straight up, bring both knees toward the chest, then extend the legs and absorb a soft two-foot landing.",
  "Wall sit": "Keep your back against the wall, feet flat and shins near vertical. Hold your prescribed time at a comfortable depth.",
  "Lateral two-foot hop and stick": "Use a short side-to-side hop with both feet; land softly and stabilize before resetting.",
  "Small diagonal hop and stick": "Use a small diagonal jump; land on both feet, stabilize, and reset.",
  "Easy walk": "Walk at a comfortable easy pace.",
  "Zone 2 · steady bike": "Pedal steadily at your prescribed easy aerobic effort.",
  "Zone 2 · steady row": "Row steadily at your prescribed easy aerobic effort.",
  "Tempo push-up": "Lower for three controlled seconds; maintain a straight body.",
  "Step-back push-up burpee": "Use the step-back variation with a controlled push-up. Step forward and stand; no jump. This video shows several burpee variants; do not perform the others.",
  "Tempo incline push-up": "Same incline push-up setup; lower for three seconds.",
  "Tempo band-resisted push-up": "Keep the same band across the upper back; lower for three seconds.",
  "Paused bodyweight squat": "Pause two seconds at comfortable depth before standing.",
  "Paused dumbbell box squat": "Pause briefly just above the box without rocking.",
  "Paused glute bridge": "Hold the top position for three seconds with pelvis level.",
  "Tempo inverted row": "Lower for three seconds, keeping the body straight.",
  "Paused dead bug": "Hold each extension for two seconds; keep the lower back still.",
  "Tempo dumbbell row": "Lower the dumbbell for three seconds.",
  "Paused chest-supported row": "Pause at the top for two seconds with chest supported.",
  "Tempo dumbbell RDL": "Lower for three seconds with soft knees and a neutral spine.",
  "Paused split squat": "Pause for two seconds at comfortable depth.",
  "Goblet squat": "Hold one dumbbell at your chest. Sit between your hips, stand tall, and log total reps.",
  "Paused goblet squat": "Pause for two seconds at comfortable depth.",
  "Paused dumbbell overhead press": "Pause briefly at shoulder height; avoid arching."
};

// The pop-up is for single exercises. These Conditioning-tab plans are
// whole circuits (FURNACE's tier clocks), not a movement anyone can
// demonstrate, so they carry no demo button.
const exerciseVideoNotAnExercise = new Set([
  "HIGH tier — 20-minute circuit",
  "MID tier — 15-minute circuit",
  "LOW tier — 10-minute circuit"
]);

// Trademark sweep (Jason, 2026-12-17 9:31 PM ET): demos whose frames carry
// a third-party brand watermark (FitnessBlender) were removed. These
// exercises show an elegant CGA placeholder + technique until an original
// or unbranded licensed demo replaces them. No third-party marks in CGA UI.
// Original CGA instructional animations, created from explicitly posed 3D
// geometry (scripts/render-cga-demos.py). Only exact movement aliases share
// a clip; no external footage, logos, or third-party player in these demos.
const cgaOriginalDemos = Object.freeze({
  "Benchmark — broad jump": "broad-jump",
  "Broad jump": "broad-jump",
  "Standing broad jump": "broad-jump",
  "Russian twist": "russian-twist",
  "Tuck jump": "tuck-jump",
  "Wall sit": "wall-sit"
});
// REC-VIS-002 Tranche 1 (Jason approved Dec 17, 2026; integration go-ahead
// Dec 21, 2026 1:29 PM ET): original CGA photoreal demo reels, individually
// frame-inspected PASS (40 new + 6 approved sample = 46 assets, 48 exact
// exercise names; Broad jump / Benchmark — broad jump share the Standing
// broad jump reel). Barbell bench press and Kettlebell swing FAILED
// inspection and are deliberately absent — their existing exact demos stay.
// Photoreal takes precedence over the photo guide and any external pin.
// Assets: production-source/media-src/*.b64 (see docs/DEMO-LICENSING-REGISTER.md).
const cgaPhotorealDemos = Object.freeze({
  "Back squat": "back-squat",
  "Barbell deadlift": "barbell-deadlift",
  "Barbell overhead press": "barbell-overhead-press",
  "Barbell row": "barbell-row",
  "Benchmark — broad jump": "standing-broad-jump",
  "Bird dog": "bird-dog",
  "Broad jump": "standing-broad-jump",
  "Burpee": "burpee",
  "Cable face pull": "cable-face-pull",
  "Cable lat pulldown": "cable-lat-pulldown",
  "Chest-supported DB row": "chest-supported-db-row",
  "Dumbbell bench press": "dumbbell-bench-press",
  "Dumbbell push press": "dumbbell-push-press",
  "Dumbbell reverse lunge": "dumbbell-reverse-lunge",
  "Dumbbell Romanian deadlift": "dumbbell-romanian-deadlift",
  "Dumbbell snatch": "dumbbell-snatch",
  "Dumbbell step-up": "dumbbell-step-up",
  "Dumbbell thruster": "dumbbell-thruster",
  "Farmer carry": "farmer-carry",
  "Glute bridge": "glute-bridge",
  "Goblet reverse lunge": "goblet-reverse-lunge",
  "Goblet squat": "goblet-squat",
  "Hang power clean": "hang-power-clean",
  "Hex-bar deadlift": "hex-bar-deadlift",
  "Hip thrust": "hip-thrust",
  "Lat pulldown": "lat-pulldown",
  "Lateral bound and stick": "lateral-bound-and-stick",
  "Low box jump": "low-box-jump",
  "Mountain climbers": "mountain-climbers",
  "Plank": "plank",
  "Pull-up": "pull-up",
  "Russian twist": "russian-twist",
  "Sandbag bear-hug carry": "sandbag-bear-hug-carry",
  "Seated dumbbell overhead press": "seated-dumbbell-overhead-press",
  "Side plank": "side-plank",
  "Single-leg glute bridge": "single-leg-glute-bridge",
  "Single-leg Romanian deadlift": "single-leg-romanian-deadlift",
  "Stability-ball dumbbell bench press": "stability-ball-dumbbell-bench-press",
  "Standing broad jump": "standing-broad-jump",
  "Standing calf raise": "standing-calf-raise",
  "Steady bike": "steady-bike",
  "Step-up": "step-up",
  "Tempo push-up": "tempo-push-up",
  "Treadmill walk": "treadmill-walk",
  "Tuck jump": "tuck-jump",
  "Wall sit": "wall-sit"
});
function exercisePhotorealFor(name) {
  return Object.hasOwn(cgaPhotorealDemos, name) ? cgaPhotorealDemos[name] : null;
}
function exercisePhotorealPosterURL(name) {
  const slug = exercisePhotorealFor(name);
  return slug ? "/cga-photoreal-" + slug + "-poster.webp" : null;
}
const cgaDemoPlaceholders = new Set();
const brandedDemoBlocklist = ["96zJo3nlmHI","4wNNCQj2mV4","BDA3DERQKFk","-cdph8hv0O0"];

// Dec 18: first-party static photo sheets take precedence. Exact names only.
const cgaPhotoDemonstrations = Object.freeze({
  /* CGA_GENERATED_GUIDES_BEGIN */
  "Acceleration wall drive": {"slug":"acceleration-wall-drive-913ebb21","left":"Set against wall","right":"Drive knee","cue":"Brace your trunk and keep your standing foot stable.","alt":"Original CGA AI-generated photo guide: Acceleration wall drive. Left: Set against wall. Right: Drive knee.","width":1200,"height":600},
  "Aerobic run–walk": {"slug":"aerobic-runwalk-cc51f345","left":"Jog","right":"Walk","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Aerobic run–walk. Left: Jog. Right: Walk."},
  "Air squats + row": {"slug":"air-squats-row-7c909b65","left":"Bodyweight squat","right":"Steady row","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Air squats + row. Left: Bodyweight squat. Right: Steady row."},
  "Alactic bike sprints": {"slug":"alactic-bike-sprints-56e41084","left":"Pedal down","right":"Alternate legs","cue":"Keep a smooth pedal stroke and follow the planned effort and recovery.","alt":"Original CGA exercise illustration: Alactic bike sprints. Left: Pedal down. Right: Alternate legs."},
  "Alactic bike sprints + steady ride": {"slug":"alactic-bike-sprints-steady-ride-e0b2bc8c","left":"Pedal down","right":"Alternate legs","cue":"Keep a smooth pedal stroke and follow the planned effort and recovery.","alt":"Original CGA exercise illustration: Alactic bike sprints + steady ride. Left: Pedal down. Right: Alternate legs."},
  "Alactic rowing sprints": {"slug":"alactic-rowing-sprints-7d3479da","left":"Catch","right":"Finish","cue":"Drive with legs first, then open the hips and pull the handle toward your ribs. Return in reverse order.","alt":"Original CGA AI-generated photo guide: Alactic rowing sprints. Left: Catch. Right: Finish.","width":1200,"height":600},
  "Alactic rowing sprints + steady row": {"slug":"alactic-rowing-sprints-steady-row-962e9185","left":"Catch","right":"Finish","cue":"Drive with legs first, then open the hips and pull the handle toward your ribs. Return in reverse order.","alt":"Original CGA exercise illustration: Alactic rowing sprints + steady row. Left: Catch. Right: Finish."},
  "Alactic treadmill sprints": {"slug":"alactic-treadmill-sprints-382bd4e3","left":"First stride","right":"Next stride","cue":"Set the treadmill grade to 12–15%. Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA AI-generated photo guide: Alactic treadmill sprints. Left: First stride. Right: Next stride.","width":1200,"height":600},
  "Alactic treadmill sprints + steady walk": {"slug":"alactic-treadmill-sprints-steady-walk-d6250498","left":"Jog","right":"Walk","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Alactic treadmill sprints + steady walk. Left: Jog. Right: Walk."},
  "Assisted pull-up": {"slug":"assisted-pull-up-24d26923","left":"Hang","right":"Pull chin above bar","cue":"Pull elbows down, then lower to a controlled hang.","alt":"Original CGA exercise illustration: Assisted pull-up. Left: Hang. Right: Pull chin above bar."},
  "Back squat": {"slug":"back-squat-2c449a9f","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: Back squat. Left: Stand tall. Right: Lower under control.","width":1440,"height":960},
  "Back squat primer": {"slug":"back-squat-primer-2bc3a4d6","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: Back squat primer. Left: Stand tall. Right: Lower under control.","width":1440,"height":960},
  "Band crunch": {"slug":"band-crunch-9abccfa8","left":"Tall trunk","right":"Curl ribs down","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Band crunch. Left: Tall trunk. Right: Curl ribs down."},
  "Band face pull": {"slug":"band-face-pull-931c6e8d","left":"Arms long","right":"Pull toward face","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Band face pull. Left: Arms long. Right: Pull toward face."},
  "Band Pallof press": {"slug":"band-pallof-press-f13e1c32","left":"Handle close","right":"Press straight out","cue":"Do not let the cable or band rotate your trunk.","alt":"Original CGA AI-generated photo guide: Band Pallof press. Left: Handle close. Right: Press straight out.","width":1200,"height":600},
  "Band pull-apart": {"slug":"band-pull-apart-14e55336","left":"Band in front","right":"Pull apart","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA AI-generated photo guide: Band pull-apart. Left: Band in front. Right: Pull apart.","width":1440,"height":960},
  "Band pull-through": {"slug":"band-pull-through-ac308d37","left":"Hinge at hips","right":"Stand tall","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: Band pull-through. Left: Hinge at hips. Right: Stand tall.","width":1440,"height":960},
  "Band pulldown": {"slug":"band-pulldown-d15945cb","left":"Reach up","right":"Pull to upper chest","cue":"Pull elbows toward your ribs without leaning back excessively.","alt":"Original CGA exercise illustration: Band pulldown. Left: Reach up. Right: Pull to upper chest."},
  "Band push-up": {"slug":"band-push-up-0845b95b","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Band push-up. Left: Arms straight. Right: Lower chest."},
  "Band pushdown": {"slug":"band-pushdown-8e9f5ba3","left":"Elbows bent","right":"Straighten elbows","cue":"Keep your elbows near your ribs; straighten without swinging.","alt":"Original CGA exercise illustration: Band pushdown. Left: Elbows bent. Right: Straighten elbows."},
  "Band row": {"slug":"band-row-ecdcae26","left":"Reach forward or down","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA AI-generated photo guide: Band row. Left: Reach forward or down. Right: Pull elbow back.","width":1200,"height":600},
  "Band-assisted pull-up": {"slug":"band-assisted-pull-up-8baa1c5e","left":"Hang","right":"Pull chin above bar","cue":"Pull elbows down, then lower to a controlled hang.","alt":"Original CGA exercise illustration: Band-assisted pull-up. Left: Hang. Right: Pull chin above bar."},
  "Band-assisted vertical jump or pogos": {"slug":"band-assisted-vertical-jump-or-pogos-f968d70b","left":"Load","right":"Jump tall","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA AI-generated photo guide: Band-assisted vertical jump or pogos. Left: Load. Right: Jump tall.","width":1200,"height":600},
  "Band-resisted push-up": {"slug":"band-resisted-push-up-294c1d1a","left":"Arms straight","right":"Lower chest","cue":"Keep the band flat across your upper back, brace your trunk as a unit, and lower with control.","alt":"Original CGA AI-generated photo guide: Band-resisted push-up. Left: Arms straight. Right: Lower chest.","width":1200,"height":600},
  "Banded abduction": {"slug":"banded-abduction-c8b0761b","left":"Stand supported","right":"Move leg out","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Banded abduction. Left: Stand supported. Right: Move leg out."},
  "Barbell bench press": {"slug":"barbell-bench-press-1e520ed3","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA AI-generated photo guide: Barbell bench press. Left: Lower to chest. Right: Press up.","width":1200,"height":600},
  "Barbell block pull": {"slug":"barbell-block-pull-49b6b2b8","left":"Start with plates on blocks","right":"Stand tall","cue":"Keep your feet on the floor. Brace, stand tall with the bar close, then lower and reset the plates on the blocks.","alt":"Original CGA AI-generated photo guide: Barbell block pull. Left: Start with plates on blocks. Right: Stand tall.","width":1440,"height":960},
  "Barbell deadlift": {"slug":"barbell-deadlift-f4e6c3ff","left":"Set up over load","right":"Stand tall","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Barbell deadlift. Left: Set up over load. Right: Stand tall.","width":960,"height":640},
  "Barbell floor press": {"slug":"barbell-floor-press-640a647b","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Barbell floor press. Left: Lower to chest. Right: Press up."},
  "Barbell front squat": {"slug":"barbell-front-squat-948c1e25","left":"Stand tall","right":"Lower under control","cue":"Rest the bar across the front of your shoulders with arms crossed and elbows forward. Keep your feet planted, lower with control, and stand tall.","alt":"Original CGA AI-generated photo guide: Barbell front squat. Left: Stand tall. Right: Lower under control.","width":960,"height":640},
  "Barbell glute bridge": {"slug":"barbell-glute-bridge-78795007","left":"Hips down, shoulders on the floor","right":"Drive through your feet and lift your hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA AI-generated photo guide: Barbell glute bridge. Left: Hips down, shoulders on the floor. Right: Drive through your feet and lift your hips.","width":1440,"height":960},
  "Barbell incline press": {"slug":"barbell-incline-press-8a013fb9","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Barbell incline press. Left: Lower to chest. Right: Press up."},
  "Barbell overhead press": {"slug":"barbell-overhead-press-22b5faf7","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Barbell overhead press. Left: Load at shoulder. Right: Press overhead."},
  "Barbell Romanian deadlift": {"slug":"barbell-romanian-deadlift-66052fc1","left":"Stand tall","right":"Hinge at hips","cue":"Soften your knees, push your hips back, keep the bar close to your legs, then stand tall.","alt":"Original CGA AI-generated photo guide: Barbell Romanian deadlift. Left: Stand tall. Right: Hinge at hips.","width":1440,"height":960},
  "Barbell row": {"slug":"barbell-row-41e34473","left":"Reach forward or down","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA exercise illustration: Barbell row. Left: Reach forward or down. Right: Pull elbow back."},
  "Barbell speed deadlift": {"slug":"barbell-speed-deadlift-4e8d4000","left":"Set up from the floor","right":"Drive up to standing","cue":"Reset the bar on the floor each rep. Brace, then drive up fast with the bar close and finish standing tall.","alt":"Original CGA AI-generated photo guide: Barbell speed deadlift. Left: Set up from the floor. Right: Drive up to standing.","width":1440,"height":960},
  "Bear crawl": {"slug":"bear-crawl-0ca0b6ba","left":"Hover knees","right":"Opposite hand and foot","cue":"Keep your trunk stable and move the limbs without rocking side to side.","alt":"Original CGA exercise illustration: Bear crawl. Left: Hover knees. Right: Opposite hand and foot."},
  "Below-knee hang power clean": {"slug":"below-knee-hang-power-clean-4ce5359f","left":"Set at hang or floor","right":"Receive in front rack","cue":"Stand explosively, guide the load close and receive it on the shoulders.","alt":"Original CGA exercise illustration: Below-knee hang power clean. Left: Set at hang or floor. Right: Receive in front rack."},
  "Bench-supported dumbbell row": {"slug":"bench-supported-dumbbell-row-878fe61a","left":"Arm long, chest on pad","right":"Row to ribs","cue":"Chest on an incline bench, feet planted. Hold one dumbbell, row your elbow toward your ribs with chest on the pad, then lower slowly.","alt":"Original CGA AI-generated photo guide: Bench-supported dumbbell row. Left: Arm long, chest on pad. Right: Row to ribs.","width":1200,"height":600},
  "Benchmark — broad jump": {"slug":"benchmark-broad-jump-4207cd97","left":"Load","right":"Land and stick","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Benchmark — broad jump. Left: Load. Right: Land and stick."},
  "Benchmark — power clean heavy single": {"slug":"benchmark-power-clean-heavy-single-ce5dd65e","left":"Set at hang or floor","right":"Receive in front rack","cue":"Stand explosively, guide the load close and receive it on the shoulders.","alt":"Original CGA exercise illustration: Benchmark — power clean heavy single. Left: Set at hang or floor. Right: Receive in front rack."},
  "Benchmark — squat top set": {"slug":"benchmark-squat-top-set-a4ac194c","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Benchmark — squat top set. Left: Stand tall. Right: Lower under control."},
  "Benchmark — vertical jump": {"slug":"benchmark-vertical-jump-36a528fa","left":"Load","right":"Jump tall","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Benchmark — vertical jump. Left: Load. Right: Jump tall."},
  "Benchmark · Goblet squat reps": {"slug":"benchmark-goblet-squat-reps-9788b0a0","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Benchmark · Goblet squat reps. Left: Stand tall. Right: Lower under control."},
  "Benchmark · Hip thrust top set": {"slug":"benchmark-hip-thrust-top-set-5ba2cbfe","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA exercise illustration: Benchmark · Hip thrust top set. Left: Hips down. Right: Lift hips."},
  "Benchmark · Side plank hold": {"slug":"benchmark-side-plank-hold-119fc0c5","left":"Set side support","right":"Lift and hold","cue":"Keep your hips lifted and your body aligned; use the prescribed range.","alt":"Original CGA exercise illustration: Benchmark · Side plank hold. Left: Set side support. Right: Lift and hold."},
  "Bent-knee calf raise": {"slug":"bent-knee-calf-raise-e6e82f50","left":"Heels down","right":"Raise heels","cue":"Rise through the balls of your feet and lower the heels with control.","alt":"Original CGA exercise illustration: Bent-knee calf raise. Left: Heels down. Right: Raise heels."},
  "Bent-knee side plank": {"slug":"bent-knee-side-plank-5b743d71","left":"Set side support","right":"Lift and hold","cue":"Keep your hips lifted and your body aligned; use the prescribed range.","alt":"Original CGA exercise illustration: Bent-knee side plank. Left: Set side support. Right: Lift and hold."},
  "Bent-knee side plank reach-through": {"slug":"bent-knee-side-plank-reach-through-8d69db9c","left":"Set side support","right":"Reach under","cue":"Keep your hips lifted and your body aligned; use the prescribed range.","alt":"Original CGA exercise illustration: Bent-knee side plank reach-through. Left: Set side support. Right: Reach under."},
  "Bent-over dumbbell row": {"slug":"bent-over-dumbbell-row-67e5ab98","left":"Hinge, arms long","right":"Row to ribs","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA AI-generated photo guide: Bent-over dumbbell row. Left: Hinge, arms long. Right: Row to ribs.","width":1440,"height":960},
  "Bike + farmer carry": {"slug":"bike-farmer-carry-354c6d94","left":"Steady bike","right":"Farmer carry","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Bike + farmer carry. Left: Steady bike. Right: Farmer carry."},
  "Bird dog": {"slug":"bird-dog-f6c91bdf","left":"Hands and knees","right":"Reach opposite arm and leg","cue":"Keep your trunk stable and move the limbs without rocking side to side.","alt":"Original CGA AI-generated photo guide: Bird dog. Left: Hands and knees. Right: Reach opposite arm and leg.","width":1440,"height":960},
  "Board press": {"slug":"board-press-528615d2","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Board press. Left: Lower to chest. Right: Press up."},
  "Bodyweight box squat": {"slug":"bodyweight-box-squat-c85efe7f","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: Bodyweight box squat. Left: Stand tall. Right: Lower under control.","width":1200,"height":600},
  "Bodyweight reverse lunge": {"slug":"bodyweight-reverse-lunge-65969c55","left":"Stand tall","right":"Step back and lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA AI-generated photo guide: Bodyweight reverse lunge. Left: Stand tall. Right: Step back and lower.","width":1440,"height":960},
  "Bodyweight split squat": {"slug":"bodyweight-split-squat-9e85b457","left":"Set stance","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA exercise illustration: Bodyweight split squat. Left: Set stance. Right: Lower."},
  "Bodyweight squat": {"slug":"bodyweight-squat-52021c0b","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: Bodyweight squat. Left: Stand tall. Right: Lower under control.","width":1200,"height":600},
  "Bodyweight squats + brisk walk": {"slug":"bodyweight-squats-brisk-walk-9312d376","left":"Bodyweight squat","right":"Brisk walking intervals","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Bodyweight squats + brisk walk. Left: Bodyweight squat. Right: Brisk walking intervals."},
  "Box jump": {"slug":"box-jump-3c303660","left":"Load","right":"Land on box","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA AI-generated photo guide: Box jump. Left: Load. Right: Land on box.","width":1200,"height":600},
  "Box squat": {"slug":"box-squat-3bbb3606","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: Box squat. Left: Stand tall. Right: Lower under control.","width":1200,"height":600},
  "Brisk intervals + recovery": {"slug":"brisk-intervals-recovery-9c705e19","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Brisk intervals + recovery. Left: First stride. Right: Next stride."},
  "Brisk treadmill walk": {"slug":"brisk-treadmill-walk-5537459c","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Brisk treadmill walk. Left: First stride. Right: Next stride."},
  "Brisk walk + bodyweight squats": {"slug":"brisk-walk-bodyweight-squats-1ac8529e","left":"Brisk walking intervals","right":"Bodyweight squat","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Brisk walk + bodyweight squats. Left: Brisk walking intervals. Right: Bodyweight squat."},
  "Brisk walking intervals": {"slug":"brisk-walking-intervals-dc05d5dd","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA AI-generated photo guide: Brisk walking intervals. Left: First stride. Right: Next stride.","width":1200,"height":600},
  "Broad hip snap": {"slug":"broad-hip-snap-5a48b5b2","left":"Hips back","right":"Snap to tall","cue":"Push your hips back, then snap to standing tall. Keep both feet planted, use no load, and reset each rep.","alt":"Original CGA AI-generated photo guide: Broad hip snap. Left: Hips back. Right: Snap to tall.","width":1440,"height":960},
  "Broad jump": {"slug":"broad-jump-2e48b517","left":"Load","right":"Land and stick","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Broad jump. Left: Load. Right: Land and stick."},
  "Burpee": {"slug":"burpee-9ebce038","left":"Plank","right":"Return to stand and jump","cue":"Move from a supported squat into the plank and return to standing; use the named step-back or walk-out variation when prescribed.","alt":"Original CGA exercise illustration: Burpee. Left: Plank. Right: Return to stand and jump."},
  "Cable chest press": {"slug":"cable-chest-press-24a89fd2","left":"Handles by chest","right":"Press forward","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Cable chest press. Left: Handles by chest. Right: Press forward."},
  "Cable face pull": {"slug":"cable-face-pull-17200d41","left":"Arms long","right":"Pull toward face","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Cable face pull. Left: Arms long. Right: Pull toward face."},
  "Cable glute kickback": {"slug":"cable-glute-kickback-cad8ed1f","left":"Supported start","right":"Extend leg back","cue":"Hold the support, keep your torso steady, and extend the cuffed leg behind you without arching your back.","alt":"Original CGA AI-generated photo guide: Cable glute kickback. Left: Supported start. Right: Extend leg back.","width":1440,"height":960},
  "Cable hip abduction": {"slug":"cable-hip-abduction-b9b14868","left":"Stand supported","right":"Move leg out","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Cable hip abduction. Left: Stand supported. Right: Move leg out."},
  "Cable lat pulldown": {"slug":"cable-lat-pulldown-f4dc933d","left":"Reach up","right":"Pull to upper chest","cue":"Pull elbows toward your ribs without leaning back excessively.","alt":"Original CGA exercise illustration: Cable lat pulldown. Left: Reach up. Right: Pull to upper chest."},
  "Cable lateral raise": {"slug":"cable-lateral-raise-fc6e3e25","left":"Arms down","right":"Raise out to sides","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Cable lateral raise. Left: Arms down. Right: Raise out to sides."},
  "Cable lift": {"slug":"cable-lift-8845a2e1","left":"Start at hip","right":"Finish high","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Cable lift. Left: Start at hip. Right: Finish high."},
  "Cable Pallof press": {"slug":"cable-pallof-press-0218ce4c","left":"Handle at chest","right":"Press straight ahead","cue":"Do not let the cable or band rotate your trunk.","alt":"Original CGA AI-generated photo guide: Cable Pallof press. Left: Handle at chest. Right: Press straight ahead.","width":1440,"height":960},
  "Cable pull-through": {"slug":"cable-pull-through-19646e03","left":"Hinge at hips","right":"Stand tall","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: Cable pull-through. Left: Hinge at hips. Right: Stand tall.","width":1200,"height":600},
  "Cable pushdown": {"slug":"cable-pushdown-ff0b2cd7","left":"Elbows bent","right":"Straighten elbows","cue":"Keep your elbows near your ribs; straighten without swinging.","alt":"Original CGA AI-generated photo guide: Cable pushdown. Left: Elbows bent. Right: Straighten elbows.","width":1200,"height":600},
  "Cable reverse fly": {"slug":"cable-reverse-fly-2a5d5f33","left":"Reach","right":"Raise out to sides","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Cable reverse fly. Left: Reach. Right: Raise out to sides."},
  "Cable wood chop": {"slug":"cable-wood-chop-7b7d763f","left":"Start at shoulder","right":"Finish low","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Cable wood chop. Left: Start at shoulder. Right: Finish low."},
  "Chest-supported DB row": {"slug":"chest-supported-db-row-1a81830e","left":"Reach forward or down","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA exercise illustration: Chest-supported DB row. Left: Reach forward or down. Right: Pull elbow back."},
  "Chest-supported dumbbell reverse fly": {"slug":"chest-supported-dumbbell-reverse-fly-a9301a7f","left":"Reach","right":"Raise out to sides","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Chest-supported dumbbell reverse fly. Left: Reach. Right: Raise out to sides."},
  "Chest-supported dumbbell row": {"slug":"chest-supported-dumbbell-row-4ec76e74","left":"Arms hang from bench","right":"Row to ribs","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA AI-generated photo guide: Chest-supported dumbbell row. Left: Arms hang from bench. Right: Row to ribs.","width":1440,"height":960},
  "Chin-up": {"slug":"chin-up-6eb2d1ea","left":"Hang","right":"Pull chin above bar","cue":"Pull elbows down, then lower to a controlled hang.","alt":"Original CGA AI-generated photo guide: Chin-up. Left: Hang. Right: Pull chin above bar.","width":1200,"height":600},
  "Close-grip bench press": {"slug":"close-grip-bench-press-2d6cd57b","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Close-grip bench press. Left: Lower to chest. Right: Press up."},
  "Close-grip incline press": {"slug":"close-grip-incline-press-f89edf53","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Close-grip incline press. Left: Lower to chest. Right: Press up."},
  "Close-grip push-up": {"slug":"close-grip-push-up-76545798","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Close-grip push-up. Left: Arms straight. Right: Lower chest."},
  "Conversational run": {"slug":"conversational-run-f70239f6","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Conversational run. Left: First stride. Right: Next stride."},
  "Counter push-up": {"slug":"counter-push-up-76fb5155","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Counter push-up. Left: Arms straight. Right: Lower chest."},
  "DB bench press": {"slug":"db-bench-press-69ed8d18","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA AI-generated photo guide: DB bench press. Left: Lower to chest. Right: Press up.","width":1440,"height":960},
  "DB farmer carry": {"slug":"db-farmer-carry-9f3848a3","left":"Begin stepping","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA AI-generated photo guide: DB farmer carry. Left: Begin stepping. Right: Walk tall.","width":1440,"height":960},
  "DB overhead press": {"slug":"db-overhead-press-b4109852","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA AI-generated photo guide: DB overhead press. Left: Load at shoulder. Right: Press overhead.","width":1200,"height":600},
  "DB reverse lunge": {"slug":"db-reverse-lunge-69d273b2","left":"Stand","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"AI-generated photo guide: DB reverse lunge. Left: Stand. Right: Lower.","width":1200,"height":600},
  "DB Romanian deadlift": {"slug":"db-romanian-deadlift-4f200066","left":"Stand tall","right":"Hinge at hips","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: DB Romanian deadlift. Left: Stand tall. Right: Hinge at hips.","width":1440,"height":960},
  "Dead bug": {"slug":"dead-bug-9dbe1775","left":"Low back flat, arms up","right":"Reach opposite arm and leg","cue":"Keep your lower back gently supported; move only as far as you can control.","alt":"Original CGA AI-generated photo guide: Dead bug. Left: Low back flat, arms up. Right: Reach opposite arm and leg.","width":1200,"height":600},
  "Deadlift": {"slug":"deadlift-33cabc52","left":"Set up over load","right":"Stand tall","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Deadlift. Left: Set up over load. Right: Stand tall.","width":1200,"height":600},
  "Decline push-up": {"slug":"decline-push-up-4aeb8698","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA AI-generated photo guide: Decline push-up. Left: Arms straight. Right: Lower chest.","width":1200,"height":600},
  "Deficit deadlift": {"slug":"deficit-deadlift-0325d13a","left":"Feet raised, plates down","right":"Stand tall","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Deficit deadlift. Left: Feet raised, plates down. Right: Stand tall.","width":1440,"height":960},
  "Diagonal step and stick": {"slug":"diagonal-step-and-stick-bd00f307","left":"Stand ready","right":"Step and balance","cue":"Step with control and regain balance before the next repetition.","alt":"Original CGA exercise illustration: Diagonal step and stick. Left: Stand ready. Right: Step and balance."},
  "Dips": {"slug":"dips-25efb1bd","left":"Support","right":"Lower","cue":"Bend the elbows with control and press back up.","alt":"Original CGA exercise illustration: Dips. Left: Support. Right: Lower."},
  "Double dumbbell front squat": {"slug":"double-dumbbell-front-squat-0f67d183","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Double dumbbell front squat. Left: Stand tall. Right: Lower under control."},
  "Double dumbbell front-rack carry": {"slug":"double-dumbbell-front-rack-carry-ecd110c6","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA AI-generated photo guide: Double dumbbell front-rack carry. Left: Set posture. Right: Walk tall.","width":1200,"height":600},
  "Dumbbell bench press": {"slug":"dumbbell-bench-press-bf0d26b0","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA AI-generated photo guide: Dumbbell bench press. Left: Lower to chest. Right: Press up.","width":1440,"height":960},
  "Dumbbell box squat": {"slug":"dumbbell-box-squat-063d98e7","left":"Stand tall","right":"Sit to box","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: Dumbbell box squat. Left: Stand tall. Right: Sit to box.","width":1200,"height":600},
  "Dumbbell deadlift": {"slug":"dumbbell-deadlift-c69c4776","left":"Set up with both dumbbells on the floor, hips back and knees bent","right":"Stand tall with one dumbbell by each thigh","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Dumbbell deadlift. Left: Set up with both dumbbells on the floor, hips back and knees bent. Right: Stand tall with one dumbbell by each thigh.","width":1440,"height":960},
  "Dumbbell floor extension": {"slug":"dumbbell-floor-extension-ed4174ea","left":"Bend elbows","right":"Extend elbows","cue":"Keep your upper arms still and straighten your elbows.","alt":"Original CGA exercise illustration: Dumbbell floor extension. Left: Bend elbows. Right: Extend elbows."},
  "Dumbbell floor press": {"slug":"dumbbell-floor-press-99504ce2","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA AI-generated photo guide: Dumbbell floor press. Left: Lower to chest. Right: Press up.","width":1200,"height":600},
  "Dumbbell front squat": {"slug":"dumbbell-front-squat-3b4c6a54","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Dumbbell front squat. Left: Stand tall. Right: Lower under control."},
  "Dumbbell hang clean": {"slug":"dumbbell-hang-clean-8f82f701","left":"Hang with dumbbells","right":"Receive in front rack","cue":"Stand explosively, guide the load close and receive it on the shoulders.","alt":"Original CGA AI-generated photo guide: Dumbbell hang clean. Left: Hang with dumbbells. Right: Receive in front rack.","width":1200,"height":600},
  "Dumbbell hang high pull": {"slug":"dumbbell-hang-high-pull-2e5c289b","left":"Hang","right":"Pull elbows high","cue":"Extend the hips and guide the elbows high, then lower with control.","alt":"Original CGA exercise illustration: Dumbbell hang high pull. Left: Hang. Right: Pull elbows high."},
  "Dumbbell kickstand RDL, shorter range": {"slug":"dumbbell-kickstand-rdl-shorter-range-ca78d7d0","left":"Stand tall with your back heel raised and a dumbbell in each hand","right":"Push your hips back just until both dumbbells are above your knees","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: Dumbbell kickstand RDL, shorter range. Left: Stand tall with your back heel raised and a dumbbell in each hand. Right: Push your hips back just until both dumbbells are above your knees.","width":1440,"height":960},
  "Dumbbell kickstand Romanian deadlift": {"slug":"dumbbell-kickstand-romanian-deadlift-3724fa2a","left":"Stand tall with a dumbbell in each hand","right":"Push hips back with the front foot planted","cue":"Keep most of your weight on the front foot and your rear heel up. Push your hips back with both dumbbells close to your legs.","alt":"Original CGA AI-generated photo guide: Dumbbell kickstand Romanian deadlift. Left: Stand tall with a dumbbell in each hand. Right: Push hips back with the front foot planted.","width":1440,"height":960},
  "Dumbbell lateral lunge": {"slug":"dumbbell-lateral-lunge-20021567","left":"Stand","right":"Sit into side lunge","cue":"Hold one dumbbell in each hand and log the weight of one. Shift your hips over the bending leg and keep the opposite leg long.","alt":"Original CGA AI-generated photo guide: Dumbbell lateral lunge. Left: Stand. Right: Sit into side lunge.","width":1200,"height":600},
  "Dumbbell lateral step-up": {"slug":"dumbbell-lateral-step-up-561b5b3c","left":"Place foot on step","right":"Stand on step","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA exercise illustration: Dumbbell lateral step-up. Left: Place foot on step. Right: Stand on step."},
  "Dumbbell overhead press": {"slug":"dumbbell-overhead-press-1b3b23d2","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA AI-generated photo guide: Dumbbell overhead press. Left: Load at shoulder. Right: Press overhead.","width":1200,"height":600},
  "Dumbbell pullover": {"slug":"dumbbell-pullover-ba471250","left":"Load over chest","right":"Lower behind head","cue":"Keep ribs down and elbows slightly bent; return the weight over your chest.","alt":"Original CGA AI-generated photo guide: Dumbbell pullover. Left: Load over chest. Right: Lower behind head.","width":1200,"height":600},
  "Dumbbell push press": {"slug":"dumbbell-push-press-34ece9e3","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Dumbbell push press. Left: Load at shoulder. Right: Press overhead."},
  "Dumbbell reverse lunge": {"slug":"dumbbell-reverse-lunge-de66111b","left":"Stand","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA exercise illustration: Dumbbell reverse lunge. Left: Stand. Right: Lower."},
  "Dumbbell Romanian deadlift": {"slug":"dumbbell-romanian-deadlift-2be52bed","left":"Stand tall","right":"Hinge at hips","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: Dumbbell Romanian deadlift. Left: Stand tall. Right: Hinge at hips.","width":1440,"height":960},
  "Dumbbell row": {"slug":"dumbbell-row-659e29f8","left":"Arm hangs long","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA AI-generated photo guide: Dumbbell row. Left: Arm hangs long. Right: Pull elbow back.","width":1440,"height":960},
  "Dumbbell snatch": {"slug":"dumbbell-snatch-184a85d1","left":"Load close to body","right":"Receive overhead","cue":"Drive from the legs, keep the load close, and stabilize overhead.","alt":"Original CGA exercise illustration: Dumbbell snatch. Left: Load close to body. Right: Receive overhead."},
  "Dumbbell squat to a bench": {"slug":"dumbbell-squat-to-a-bench-42bce233","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Dumbbell squat to a bench. Left: Stand tall. Right: Lower under control."},
  "Dumbbell step-up": {"slug":"dumbbell-step-up-ffe154b1","left":"Set lead foot","right":"Stand on box","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA AI-generated photo guide: Dumbbell step-up. Left: Set lead foot. Right: Stand on box.","width":1440,"height":960},
  "Dumbbell suitcase carry": {"slug":"dumbbell-suitcase-carry-b488753c","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA exercise illustration: Dumbbell suitcase carry. Left: Set posture. Right: Walk tall."},
  "Dumbbell swing": {"slug":"dumbbell-swing-07d34e02","left":"Hip hinge","right":"Hip drive","cue":"Hinge with soft knees, drive your hips forward, and let the dumbbell float with relaxed arms; hinge again.","alt":"Original CGA AI-generated photo guide: Dumbbell swing. Left: Hip hinge. Right: Hip drive.","width":1440,"height":960},
  "Dumbbell thruster": {"slug":"dumbbell-thruster-fbbfb46e","left":"Squat with load racked","right":"Drive overhead","cue":"Drive through your legs and finish overhead in one continuous motion.","alt":"Original CGA exercise illustration: Dumbbell thruster. Left: Squat with load racked. Right: Drive overhead."},
  "Dumbbell thrusters + row": {"slug":"dumbbell-thrusters-row-103b4254","left":"Dumbbell thruster","right":"Steady row","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Dumbbell thrusters + row. Left: Dumbbell thruster. Right: Steady row."},
  "Easy incline treadmill walk": {"slug":"easy-incline-treadmill-walk-ebda15ff","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Easy incline treadmill walk. Left: First stride. Right: Next stride."},
  "Easy mobility walk": {"slug":"easy-mobility-walk-1d4c0e9f","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Easy mobility walk. Left: First stride. Right: Next stride."},
  "Easy outdoor run–walk": {"slug":"easy-outdoor-runwalk-15254c41","left":"Jog","right":"Walk","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Easy outdoor run–walk. Left: Jog. Right: Walk."},
  "Easy recovery": {"slug":"easy-recovery-e9d9ed3c","left":"Easy stride","right":"Continue steadily","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Easy recovery. Left: Easy stride. Right: Continue steadily."},
  "Easy row": {"slug":"easy-row-fa2398ff","left":"Catch","right":"Finish","cue":"Drive with legs first, then open the hips and pull the handle toward your ribs. Return in reverse order.","alt":"Original CGA exercise illustration: Easy row. Left: Catch. Right: Finish."},
  "Easy spin": {"slug":"easy-spin-69a1038f","left":"Pedal down","right":"Alternate legs","cue":"Keep a smooth pedal stroke and follow the planned effort and recovery.","alt":"Original CGA AI-generated photo guide: Easy spin. Left: Pedal down. Right: Alternate legs.","width":1200,"height":600},
  "Easy treadmill walk": {"slug":"easy-treadmill-walk-88d783b0","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Easy treadmill walk. Left: First stride. Right: Next stride."},
  "Easy walk": {"slug":"easy-walk-b3fcd89e","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA AI-generated photo guide: Easy walk. Left: First stride. Right: Next stride.","width":1200,"height":600},
  "Easy walk outdoors": {"slug":"easy-walk-outdoors-a25ff349","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Easy walk outdoors. Left: First stride. Right: Next stride."},
  "Elevated side plank": {"slug":"elevated-side-plank-1aa100bd","left":"Set side support","right":"Lift and hold","cue":"Keep your hips lifted and your body aligned; use the prescribed range.","alt":"Original CGA exercise illustration: Elevated side plank. Left: Set side support. Right: Lift and hold."},
  "Engine finisher · dumbbell thrusters + row": {"slug":"engine-finisher-dumbbell-thrusters-row-bdac3c40","left":"Dumbbell thruster","right":"Steady row","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Engine finisher · dumbbell thrusters + row. Left: Dumbbell thruster. Right: Steady row."},
  "Engine finisher · lunges + engine": {"slug":"engine-finisher-lunges-engine-8202a5d0","left":"Bodyweight reverse lunge","right":"Steady aerobic work","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Engine finisher · lunges + engine. Left: Bodyweight reverse lunge. Right: Steady aerobic work."},
  "Engine finisher · row + farmer carry": {"slug":"engine-finisher-row-farmer-carry-aed26399","left":"Steady row","right":"Farmer carry","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Engine finisher · row + farmer carry. Left: Steady row. Right: Farmer carry."},
  "Engine finisher · wall balls + row": {"slug":"engine-finisher-wall-balls-row-2c7caba3","left":"Medicine-ball wall throw","right":"Steady row","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Engine finisher · wall balls + row. Left: Medicine-ball wall throw. Right: Steady row."},
  "Explosive cable press": {"slug":"explosive-cable-press-0b6e585a","left":"Handles by chest","right":"Press forward","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Explosive cable press. Left: Handles by chest. Right: Press forward."},
  "Extra Work Day — carries + incline walk": {"slug":"extra-work-day-carries-incline-walk-20986d0e","left":"Farmer carry","right":"Steady incline walk","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Extra Work Day — carries + incline walk. Left: Farmer carry. Right: Steady incline walk."},
  "Extra Work Day — easy walk + mobility": {"slug":"extra-work-day-easy-walk-mobility-9aa60162","left":"Easy walk","right":"Standing trunk rotation","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Extra Work Day — easy walk + mobility. Left: Easy walk. Right: Standing trunk rotation."},
  "Extra Work Day — incline walk + band work": {"slug":"extra-work-day-incline-walk-band-work-c8f79bc2","left":"Steady incline walk","right":"Band pull-apart","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Extra Work Day — incline walk + band work. Left: Steady incline walk. Right: Band pull-apart."},
  "Farmer carry": {"slug":"farmer-carry-06325cfd","left":"Begin stepping","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA AI-generated photo guide: Farmer carry. Left: Begin stepping. Right: Walk tall.","width":1440,"height":960},
  "Farmer's carry": {"slug":"farmer-s-carry-08dfc288","left":"Begin stepping","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA AI-generated photo guide: Farmer's carry. Left: Begin stepping. Right: Walk tall.","width":1440,"height":960},
  "Fast incline push-up": {"slug":"fast-incline-push-up-9485f10a","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Fast incline push-up. Left: Arms straight. Right: Lower chest."},
  "Fast knee push-up": {"slug":"fast-knee-push-up-8f775170","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Fast knee push-up. Left: Arms straight. Right: Lower chest."},
  "Fast squat to calf raise": {"slug":"fast-squat-to-calf-raise-f5718db3","left":"Heels down","right":"Raise heels","cue":"Rise through the balls of your feet and lower the heels with control.","alt":"Original CGA exercise illustration: Fast squat to calf raise. Left: Heels down. Right: Raise heels."},
  "Fast standing march": {"slug":"fast-standing-march-9b31eeaf","left":"Raise one knee","right":"Alternate","cue":"Stay tall and move within a steady, comfortable range; drive the opposite arm forward.","alt":"Original CGA AI-generated photo guide: Fast standing march. Left: Raise one knee. Right: Alternate.","width":1200,"height":600},
  "Fast wall push-up": {"slug":"fast-wall-push-up-f2d5eae6","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Fast wall push-up. Left: Arms straight. Right: Lower chest."},
  "Flat dumbbell bench press": {"slug":"flat-dumbbell-bench-press-7c317a44","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Flat dumbbell bench press. Left: Lower to chest. Right: Press up."},
  "Flat walk": {"slug":"flat-walk-cc492e3f","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Flat walk. Left: First stride. Right: Next stride."},
  "Frog pump": {"slug":"frog-pump-91281bd2","left":"Soles together, hips down","right":"Lift hips and squeeze","cue":"Keep the soles together and knees wide. Lift your hips, squeeze your glutes, and lower with control.","alt":"Original CGA AI-generated photo guide: Frog pump. Left: Soles together, hips down. Right: Lift hips and squeeze.","width":1440,"height":960},
  "Gentle mobility": {"slug":"gentle-mobility-064ac15e","left":"Easy starting position","right":"Reach gently","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Gentle mobility. Left: Easy starting position. Right: Reach gently."},
  "Gentle treadmill walk": {"slug":"gentle-treadmill-walk-6148f93f","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Gentle treadmill walk. Left: First stride. Right: Next stride."},
  "Glute bridge": {"slug":"glute-bridge-366dcd03","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA AI-generated photo guide: Glute bridge. Left: Hips down. Right: Lift hips.","width":1440,"height":960},
  "Goblet carry": {"slug":"goblet-carry-a1cf1199","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA AI-generated photo guide: Goblet carry. Left: Set posture. Right: Walk tall.","width":1200,"height":600},
  "Goblet lateral lunge": {"slug":"goblet-lateral-lunge-dfe4b047","left":"Stand","right":"Sit into side lunge","cue":"Shift your hips over the bending leg and keep the opposite leg long.","alt":"Original CGA exercise illustration: Goblet lateral lunge. Left: Stand. Right: Sit into side lunge."},
  "Goblet reverse lunge": {"slug":"goblet-reverse-lunge-331e84bd","left":"Stand","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA exercise illustration: Goblet reverse lunge. Left: Stand. Right: Lower."},
  "Goblet squat": {"slug":"goblet-squat-3357cfd4","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: Goblet squat. Left: Stand tall. Right: Lower under control.","width":1440,"height":960},
  "Goblet squat + push press + bike": {"slug":"goblet-squat-push-press-bike-db7bb5fa","left":"Goblet squat + Push press","right":"Steady bike","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Goblet squat + push press + bike. Left: Goblet squat + Push press. Right: Steady bike."},
  "Good morning": {"slug":"good-morning-90a90a48","left":"Stand tall, bar on upper back","right":"Hinge back with soft knees","cue":"Keep the bar supported on your upper back, soften your knees, then push your hips back. Keep your back long as you stand again.","alt":"Original CGA AI-generated photo guide: Good morning. Left: Stand tall, bar on upper back. Right: Hinge back with soft knees.","width":1440,"height":960},
  "Half-kneeling ankle rock": {"slug":"half-kneeling-ankle-rock-62960718","left":"Set front foot","right":"Rock knee forward","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Half-kneeling ankle rock. Left: Set front foot. Right: Rock knee forward."},
  "Half-kneeling cable chop": {"slug":"half-kneeling-cable-chop-4b1e12c1","left":"Start at shoulder","right":"Finish low","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Half-kneeling cable chop. Left: Start at shoulder. Right: Finish low."},
  "Half-kneeling cable lift": {"slug":"half-kneeling-cable-lift-1e0820f5","left":"Start at hip","right":"Finish high","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Half-kneeling cable lift. Left: Start at hip. Right: Finish high."},
  "Half-kneeling cable Pallof press": {"slug":"half-kneeling-cable-pallof-press-9e256638","left":"Handle close","right":"Press straight out","cue":"Do not let the cable or band rotate your trunk.","alt":"Original CGA AI-generated photo guide: Half-kneeling cable Pallof press. Left: Handle close. Right: Press straight out.","width":1200,"height":600},
  "Half-kneeling cable rotation": {"slug":"half-kneeling-cable-rotation-7441b111","left":"Start at side","right":"Finish across","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Half-kneeling cable rotation. Left: Start at side. Right: Finish across."},
  "Half-kneeling medicine-ball chop": {"slug":"half-kneeling-medicine-ball-chop-fbfaf2fa","left":"Start at shoulder","right":"Finish low","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Half-kneeling medicine-ball chop. Left: Start at shoulder. Right: Finish low."},
  "Half-kneeling pallof press": {"slug":"half-kneeling-pallof-press-35377d8a","left":"Handle close","right":"Press straight out","cue":"Do not let the cable or band rotate your trunk.","alt":"Original CGA exercise illustration: Half-kneeling pallof press. Left: Handle close. Right: Press straight out."},
  "Half-kneeling single-arm cable press": {"slug":"half-kneeling-single-arm-cable-press-c87b2f5c","left":"Handles by chest","right":"Press forward","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Half-kneeling single-arm cable press. Left: Handles by chest. Right: Press forward."},
  "Half-kneeling single-arm DB press": {"slug":"half-kneeling-single-arm-db-press-0f44dab1","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA AI-generated photo guide: Half-kneeling single-arm DB press. Left: Load at shoulder. Right: Press overhead.","width":1200,"height":600},
  "Half-kneeling single-arm dumbbell press": {"slug":"half-kneeling-single-arm-dumbbell-press-f3ae1c9e","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA AI-generated photo guide: Half-kneeling single-arm dumbbell press. Left: Load at shoulder. Right: Press overhead.","width":1200,"height":600},
  "Half-kneeling thoracic rotation": {"slug":"half-kneeling-thoracic-rotation-36341c9f","left":"Arms reach forward","right":"Open chest and rotate","cue":"Keep your front foot planted and hips steady. Open one arm at shoulder height, rotate through your upper back, then return with control.","alt":"Original CGA AI-generated photo guide: Half-kneeling thoracic rotation. Left: Arms reach forward. Right: Open chest and rotate.","width":1440,"height":960},
  "Hamstring walkout": {"slug":"hamstring-walkout-258cb0e8","left":"A · Start with knees bent","right":"B · Walk heels out","cue":"Lift into a low bridge. Take small alternating heel steps out, then back in, keeping hips lifted and steady.","alt":"Original CGA AI-generated photo guide: Hamstring walkout. Top: bridge with knees bent. Bottom: walk heels out while keeping hips lifted.","width":1440,"height":960},
  "Hand-release push-up": {"slug":"hand-release-push-up-52532644","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Hand-release push-up. Left: Arms straight. Right: Lower chest."},
  "Hang power clean": {"slug":"hang-power-clean-7d477f7c","left":"Set at hang or floor","right":"Receive in front rack","cue":"Stand explosively, guide the load close and receive it on the shoulders.","alt":"Original CGA exercise illustration: Hang power clean. Left: Set at hang or floor. Right: Receive in front rack."},
  "Hang power snatch": {"slug":"hang-power-snatch-8b04e2dc","left":"Load close to body","right":"Receive overhead","cue":"Drive from the legs, keep the load close, and stabilize overhead.","alt":"Original CGA exercise illustration: Hang power snatch. Left: Load close to body. Right: Receive overhead."},
  "Hanging knee raise": {"slug":"hanging-knee-raise-ff79ab4b","left":"Hang","right":"Lift knees","cue":"Lift your knees with control and avoid swinging.","alt":"Original CGA exercise illustration: Hanging knee raise. Left: Hang. Right: Lift knees."},
  "Heel tap": {"slug":"heel-tap-20e12904","left":"Knees over hips","right":"Tap one heel","cue":"Keep your lower back gently supported; move only as far as you can control.","alt":"Original CGA exercise illustration: Heel tap. Left: Knees over hips. Right: Tap one heel."},
  "Heel tap dead bug": {"slug":"heel-tap-dead-bug-122f77ee","left":"Knees over hips","right":"Tap one heel","cue":"Keep your lower back gently supported; move only as far as you can control.","alt":"Original CGA AI-generated photo guide: Heel tap dead bug. Left: Knees over hips. Right: Tap one heel.","width":1200,"height":600},
  "Heel walk": {"slug":"heel-walk-4903779c","left":"Heel step","right":"Next heel step","cue":"Keep your heels down and lift your forefeet toward your shins.","alt":"Original CGA exercise illustration: Heel walk. Left: Heel step. Right: Next heel step."},
  "Heel-dig bridge": {"slug":"heel-dig-bridge-3f9fe043","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA AI-generated photo guide: Heel-dig bridge. Left: Hips down. Right: Lift hips.","width":1200,"height":600},
  "Hex-bar deadlift": {"slug":"hex-bar-deadlift-e6cf7153","left":"Plates on floor","right":"Stand tall","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Hex-bar deadlift. Left: Plates on floor. Right: Stand tall.","width":1440,"height":960},
  "High-bar back squat": {"slug":"high-bar-back-squat-7e007312","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA AI-generated photo guide: High-bar back squat. Left: Stand tall. Right: Lower under control.","width":1200,"height":600},
  "High-incline push-up": {"slug":"high-incline-push-up-ee12e9ef","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: High-incline push-up. Left: Arms straight. Right: Lower chest."},
  "Hip hinge drill": {"slug":"hip-hinge-drill-f6a0851c","left":"Stand tall, hands at hips","right":"Push hips back","cue":"Place your hands at your hips. With soft knees and feet flat, push your hips back, then stand tall.","alt":"Original CGA AI-generated photo guide: Hip hinge drill. Left: Stand tall, hands at hips. Right: Push hips back.","width":1440,"height":960},
  "Hip thrust": {"slug":"hip-thrust-f8b4300d","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA exercise illustration: Hip thrust. Left: Hips down. Right: Lift hips."},
  "Incline chest-supported dumbbell row": {"slug":"incline-chest-supported-dumbbell-row-7f23c9bb","left":"Arms hang from bench","right":"Row to ribs","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA AI-generated photo guide: Incline chest-supported dumbbell row. Left: Arms hang from bench. Right: Row to ribs.","width":1440,"height":960},
  "Incline DB bench press": {"slug":"incline-db-bench-press-4daae386","left":"Lower to upper chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA AI-generated photo guide: Incline DB bench press. Left: Lower to upper chest. Right: Press up.","width":1440,"height":960},
  "Incline push-up": {"slug":"incline-push-up-ccc9948b","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA AI-generated photo guide: Incline push-up. Left: Arms straight. Right: Lower chest.","width":1200,"height":600},
  "Inverted barbell row": {"slug":"inverted-barbell-row-efbe484b","left":"Arms extended","right":"Pull chest up","cue":"Hold a straight body line; pull your chest toward the handles.","alt":"Original CGA exercise illustration: Inverted barbell row. Left: Arms extended. Right: Pull chest up."},
  "Inverted row": {"slug":"inverted-row-d43b218a","left":"Arms extended","right":"Pull chest up","cue":"Hold a straight body line; pull your chest toward the handles.","alt":"Original CGA AI-generated photo guide: Inverted row. Left: Arms extended. Right: Pull chest up.","width":1200,"height":600},
  "Jumping lunges": {"slug":"jumping-lunges-27d056ec","left":"Set stance","right":"Switch in air","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA exercise illustration: Jumping lunges. Left: Set stance. Right: Switch in air."},
  "Kettlebell deadlift": {"slug":"kettlebell-deadlift-234970d9","left":"Bell on floor","right":"Stand tall","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Kettlebell deadlift. Left: Bell on floor. Right: Stand tall.","width":1440,"height":960},
  "Kettlebell goblet box squat": {"slug":"kettlebell-goblet-box-squat-4e5226f3","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Kettlebell goblet box squat. Left: Stand tall. Right: Lower under control."},
  "Kettlebell goblet carry": {"slug":"kettlebell-goblet-carry-145b0c85","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA exercise illustration: Kettlebell goblet carry. Left: Set posture. Right: Walk tall."},
  "Kettlebell high pull": {"slug":"kettlebell-high-pull-a8e1afdc","left":"Hang","right":"Pull elbows high","cue":"Extend the hips and guide the elbows high, then lower with control.","alt":"Original CGA exercise illustration: Kettlebell high pull. Left: Hang. Right: Pull elbows high."},
  "Kettlebell Romanian deadlift": {"slug":"kettlebell-romanian-deadlift-e581f441","left":"Stand tall, both hands on one bell","right":"Hinge, keeping the bell close","cue":"Hold one kettlebell with both hands. Push your hips back, keeping the bell close and off the floor.","alt":"Original CGA AI-generated photo guide: Kettlebell Romanian deadlift. Left: Stand tall, both hands on one bell. Right: Hinge, keeping the bell close.","width":1440,"height":960},
  "Kettlebell swing": {"slug":"kettlebell-swing-0a58c708","left":"Hinge, bell behind knees","right":"Float to shoulder height","cue":"Snap your hips forward; let the load float, then hinge again.","alt":"Original CGA AI-generated photo guide: Kettlebell swing. Left: Hinge, bell behind knees. Right: Float to shoulder height.","width":1200,"height":600},
  "Kettlebell thruster": {"slug":"kettlebell-thruster-dd331c03","left":"Squat with load racked","right":"Drive overhead","cue":"Drive through your legs and finish overhead in one continuous motion.","alt":"Original CGA exercise illustration: Kettlebell thruster. Left: Squat with load racked. Right: Drive overhead."},
  "Kickstand dumbbell RDL": {"slug":"kickstand-dumbbell-rdl-6ac3f518","left":"Stand tall","right":"Hinge at hips","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA exercise illustration: Kickstand dumbbell RDL. Left: Stand tall. Right: Hinge at hips."},
  "Landmine press": {"slug":"landmine-press-addf8fd2","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA AI-generated photo guide: Landmine press. Left: Load at shoulder. Right: Press overhead.","width":1200,"height":600},
  "Lat pulldown": {"slug":"lat-pulldown-8a9f60a3","left":"Reach up","right":"Pull to upper chest","cue":"Pull elbows toward your ribs without leaning back excessively.","alt":"Original CGA exercise illustration: Lat pulldown. Left: Reach up. Right: Pull to upper chest."},
  "Lateral bound and stick": {"slug":"lateral-bound-and-stick-41f6a69a","left":"Load on one side","right":"Land on other side","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Lateral bound and stick. Left: Load on one side. Right: Land on other side."},
  "Lateral raise": {"slug":"lateral-raise-1f8b39fc","left":"Weights at sides","right":"Raise to shoulder height","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA AI-generated photo guide: Lateral raise. Left: Weights at sides. Right: Raise to shoulder height.","width":1440,"height":960},
  "Lateral step and stick": {"slug":"lateral-step-and-stick-eb195793","left":"Stand ready","right":"Step and balance","cue":"Step with control and regain balance before the next repetition.","alt":"Original CGA exercise illustration: Lateral step and stick. Left: Stand ready. Right: Step and balance."},
  "Lateral step-overs": {"slug":"lateral-step-overs-5fec62d6","left":"Place foot on step","right":"Step over to opposite side","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA exercise illustration: Lateral step-overs. Left: Place foot on step. Right: Step over to opposite side."},
  "Lateral two-foot hop and stick": {"slug":"lateral-two-foot-hop-and-stick-e33a7189","left":"Load on one side","right":"Land on other side","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA AI-generated photo guide: Lateral two-foot hop and stick. Left: Load on one side. Right: Land on other side.","width":1200,"height":600},
  "Light suitcase carry": {"slug":"light-suitcase-carry-8bebcda4","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA exercise illustration: Light suitcase carry. Left: Set posture. Right: Walk tall."},
  "Light treadmill walk": {"slug":"light-treadmill-walk-5ffa4854","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA AI-generated photo guide: Light treadmill walk. Left: First stride. Right: Next stride.","width":1200,"height":600},
  "Low alternating step taps": {"slug":"low-alternating-step-taps-5007fdd7","left":"Stand ready","right":"Step and balance","cue":"Step with control and regain balance before the next repetition.","alt":"Original CGA exercise illustration: Low alternating step taps. Left: Stand ready. Right: Step and balance."},
  "Low box jump": {"slug":"low-box-jump-9ac2961b","left":"Load","right":"Land on box","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Low box jump. Left: Load. Right: Land on box."},
  "Low dumbbell step-up": {"slug":"low-dumbbell-step-up-3000e9dd","left":"Place foot on step","right":"Stand on step","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA AI-generated photo guide: Low dumbbell step-up. Left: Place foot on step. Right: Stand on step.","width":1200,"height":600},
  "Low step-up": {"slug":"low-step-up-76e84777","left":"Place foot on step","right":"Stand on step","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA exercise illustration: Low step-up. Left: Place foot on step. Right: Stand on step."},
  "Low vertical jump and stick": {"slug":"low-vertical-jump-and-stick-1b2c5acb","left":"Jump","right":"Land and stick","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Low vertical jump and stick. Left: Jump. Right: Land and stick."},
  "Lying knee tuck": {"slug":"lying-knee-tuck-b2087ac7","left":"Legs long","right":"Tuck knees","cue":"Keep your lower back gently supported; move only as far as you can control.","alt":"Original CGA exercise illustration: Lying knee tuck. Left: Legs long. Right: Tuck knees."},
  "Lying leg curl": {"slug":"lying-leg-curl-e4cf63f7","left":"Legs straight","right":"Curl heels up","cue":"Keep your hips steady and move from the knee with control.","alt":"Original CGA AI-generated photo guide: Lying leg curl. Left: Legs straight. Right: Curl heels up.","width":1200,"height":600},
  "March in place": {"slug":"march-in-place-9bb31277","left":"Raise one knee","right":"Alternate","cue":"Stay tall and move within a steady, comfortable range.","alt":"Original CGA exercise illustration: March in place. Left: Raise one knee. Right: Alternate."},
  "Med-ball chest throw": {"slug":"med-ball-chest-throw-c5288546","left":"Ball at chest","right":"Pass forward","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA AI-generated photo guide: Med-ball chest throw. Left: Ball at chest. Right: Pass forward.","width":1200,"height":600},
  "Medicine-ball chest pass": {"slug":"medicine-ball-chest-pass-6b3fd74c","left":"Ball at chest","right":"Pass forward","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA AI-generated photo guide: Medicine-ball chest pass. Left: Ball at chest. Right: Pass forward.","width":1200,"height":600},
  "Medicine-ball overhead throw": {"slug":"medicine-ball-overhead-throw-d2b4b0d6","left":"Ball overhead","right":"Throw forward overhead","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA exercise illustration: Medicine-ball overhead throw. Left: Ball overhead. Right: Throw forward overhead."},
  "Medicine-ball scoop toss": {"slug":"medicine-ball-scoop-toss-43c8e051","left":"Load beside hip","right":"Drive and toss","cue":"Load the ball beside your hip, then drive and toss it forward into a safe, clear space.","alt":"Original CGA AI-generated photo guide: Medicine-ball scoop toss. Left: Load beside hip. Right: Drive and toss.","width":1200,"height":600},
  "Medicine-ball slam": {"slug":"medicine-ball-slam-3734a620","left":"Ball overhead","right":"Slam down","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA exercise illustration: Medicine-ball slam. Left: Ball overhead. Right: Slam down."},
  "Medicine-ball wall throw": {"slug":"medicine-ball-wall-throw-1f001da0","left":"Squat with ball","right":"Drive and throw","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA exercise illustration: Medicine-ball wall throw. Left: Squat with ball. Right: Drive and throw."},
  "Mobility flow": {"slug":"mobility-flow-eeae4491","left":"Half-kneeling hip-flexor reach","right":"Reach up gently","cue":"Move slowly through a half-kneeling hip-flexor reach; keep the ribs down and do not force a backbend.","alt":"Original CGA AI-generated photo guide: Mobility flow. Left: Half-kneeling hip-flexor reach. Right: Reach up gently.","width":1200,"height":600},
  "Mountain climbers": {"slug":"mountain-climbers-e4f60fad","left":"High plank","right":"Drive knee forward","cue":"Alternate knee drives while keeping your shoulders over your hands.","alt":"Original CGA exercise illustration: Mountain climbers. Left: High plank. Right: Drive knee forward."},
  "Neutral-grip dumbbell bench press": {"slug":"neutral-grip-dumbbell-bench-press-4ad112aa","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Neutral-grip dumbbell bench press. Left: Lower to chest. Right: Press up."},
  "Neutral-grip pulldown": {"slug":"neutral-grip-pulldown-927648ed","left":"Reach up","right":"Pull to upper chest","cue":"Pull elbows toward your ribs without leaning back excessively.","alt":"Original CGA AI-generated photo guide: Neutral-grip pulldown. Left: Reach up. Right: Pull to upper chest.","width":1200,"height":600},
  "Nordic curl negatives": {"slug":"nordic-curl-negatives-8e10e596","left":"Kneel upright","right":"Lower slowly","cue":"Keep your hips steady and move from the knee with control.","alt":"Original CGA AI-generated photo guide: Nordic curl negatives. Left: Kneel upright. Right: Lower slowly.","width":1200,"height":600},
  "Norwegian 4×4 · bike": {"slug":"norwegian-44-bike-cdc7948a","left":"Pedal down","right":"Alternate legs","cue":"Keep a smooth pedal stroke and follow the planned effort and recovery.","alt":"Original CGA exercise illustration: Norwegian 4×4 · bike. Left: Pedal down. Right: Alternate legs."},
  "Norwegian 4×4 · rower": {"slug":"norwegian-44-rower-c11fc59f","left":"Catch","right":"Finish","cue":"Drive with legs first, then open the hips and pull the handle toward your ribs. Return in reverse order.","alt":"Original CGA exercise illustration: Norwegian 4×4 · rower. Left: Catch. Right: Finish."},
  "Norwegian 4×4 · treadmill": {"slug":"norwegian-44-treadmill-e319000d","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Norwegian 4×4 · treadmill. Left: First stride. Right: Next stride."},
  "One-arm dumbbell row": {"slug":"one-arm-dumbbell-row-fec410d5","left":"Arm hangs long","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA AI-generated photo guide: One-arm dumbbell row. Left: Arm hangs long. Right: Pull elbow back.","width":1440,"height":960},
  "Pallof press": {"slug":"pallof-press-76481480","left":"Handle close","right":"Press straight out","cue":"Do not let the cable or band rotate your trunk.","alt":"Original CGA AI-generated photo guide: Pallof press. Left: Handle close. Right: Press straight out.","width":1200,"height":600},
  "Paused bench press": {"slug":"paused-bench-press-04e11b8f","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused bench press. Left: Lower to chest. Right: Press up."},
  "Paused bodyweight squat": {"slug":"paused-bodyweight-squat-e7830318","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused bodyweight squat. Left: Stand tall. Right: Lower under control."},
  "Paused chest-supported row": {"slug":"paused-chest-supported-row-d641d3e5","left":"Reach forward or down","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused chest-supported row. Left: Reach forward or down. Right: Pull elbow back."},
  "Paused dead bug": {"slug":"paused-dead-bug-b5fc7cdf","left":"Arms and knees up","right":"Extend opposite limbs","cue":"Keep your lower back gently supported; move only as far as you can control. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused dead bug. Left: Arms and knees up. Right: Extend opposite limbs."},
  "Paused dumbbell box squat": {"slug":"paused-dumbbell-box-squat-af5fc037","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused dumbbell box squat. Left: Stand tall. Right: Lower under control."},
  "Paused dumbbell overhead press": {"slug":"paused-dumbbell-overhead-press-d873d564","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused dumbbell overhead press. Left: Load at shoulder. Right: Press overhead."},
  "Paused glute bridge": {"slug":"paused-glute-bridge-3c69b8d1","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused glute bridge. Left: Hips down. Right: Lift hips."},
  "Paused goblet squat": {"slug":"paused-goblet-squat-68ba6981","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused goblet squat. Left: Stand tall. Right: Lower under control."},
  "Paused split squat": {"slug":"paused-split-squat-ea06f1bc","left":"Set stance","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot. Pause at the prescribed position and duration.","alt":"Original CGA exercise illustration: Paused split squat. Left: Set stance. Right: Lower."},
  "Pike push-up": {"slug":"pike-push-up-d4089afb","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Pike push-up. Left: Arms straight. Right: Lower chest."},
  "Pin press": {"slug":"pin-press-fd95a2cd","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Pin press. Left: Lower to chest. Right: Press up."},
  "Plank": {"slug":"plank-74c0ca2f","left":"Set forearms","right":"Hold straight body line","cue":"Brace your abdomen and keep your lower back from sagging.","alt":"Original CGA exercise illustration: Plank. Left: Set forearms. Right: Hold straight body line."},
  "Plyo push-up": {"slug":"plyo-push-up-bb0b92a7","left":"Arms straight","right":"Explode upward","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA exercise illustration: Plyo push-up. Left: Arms straight. Right: Explode upward."},
  "Power clean": {"slug":"power-clean-3575aa0b","left":"Set at hang or floor","right":"Receive in front rack","cue":"Stand explosively, guide the load close and receive it on the shoulders.","alt":"Original CGA exercise illustration: Power clean. Left: Set at hang or floor. Right: Receive in front rack."},
  "Prone band hamstring curl": {"slug":"prone-band-hamstring-curl-65043c3a","left":"Legs straight","right":"Curl heels up","cue":"Keep your hips steady and move from the knee with control.","alt":"Original CGA exercise illustration: Prone band hamstring curl. Left: Legs straight. Right: Curl heels up."},
  "Prone glute squeeze": {"slug":"prone-glute-squeeze-a2b7d4bb","left":"Lie face down","right":"Squeeze glutes","cue":"Make a gentle contraction without arching the lower back.","alt":"Original CGA exercise illustration: Prone glute squeeze. Left: Lie face down. Right: Squeeze glutes."},
  "Prone single-arm W raise": {"slug":"prone-single-arm-w-raise-583ce1b6","left":"Arms in position","right":"Raise or sweep arms","cue":"Lift gently from the shoulder blades without arching your back.","alt":"Original CGA exercise illustration: Prone single-arm W raise. Left: Arms in position. Right: Raise or sweep arms."},
  "Prone snow angel": {"slug":"prone-snow-angel-d16a4437","left":"Arms in position","right":"Raise or sweep arms","cue":"Lift gently from the shoulder blades without arching your back.","alt":"Original CGA exercise illustration: Prone snow angel. Left: Arms in position. Right: Raise or sweep arms."},
  "Prone T raise": {"slug":"prone-t-raise-a76aeed9","left":"Arms in position","right":"Raise or sweep arms","cue":"Lift gently from the shoulder blades without arching your back.","alt":"Original CGA exercise illustration: Prone T raise. Left: Arms in position. Right: Raise or sweep arms."},
  "Prone W raise": {"slug":"prone-w-raise-fd498ff2","left":"Arms in position","right":"Raise or sweep arms","cue":"Lift gently from the shoulder blades without arching your back.","alt":"Original CGA AI-generated photo guide: Prone W raise. Left: Arms in position. Right: Raise or sweep arms.","width":1200,"height":600},
  "Prone Y raise": {"slug":"prone-y-raise-6d791b9c","left":"Arms in position","right":"Raise or sweep arms","cue":"Lift gently from the shoulder blades without arching your back.","alt":"Original CGA AI-generated photo guide: Prone Y raise. Left: Arms in position. Right: Raise or sweep arms.","width":1200,"height":600},
  "Pull-up": {"slug":"pull-up-46c2adbf","left":"Hang with control","right":"Chin above bar","cue":"Pull elbows down, then lower to a controlled hang.","alt":"Original CGA AI-generated photo guide: Pull-up. Left: Hang with control. Right: Chin above bar.","width":1440,"height":960},
  "Push jerk": {"slug":"push-jerk-97a24a3d","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Push jerk. Left: Load at shoulder. Right: Press overhead."},
  "Push press": {"slug":"push-press-c1ed44dc","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Push press. Left: Load at shoulder. Right: Press overhead."},
  "Push-up": {"slug":"push-up-e0a78c5e","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA AI-generated photo guide: Push-up. Left: Arms straight. Right: Lower chest.","width":1440,"height":960},
  "Quadruped reach-through": {"slug":"quadruped-reach-through-ae03f883","left":"Hands and knees","right":"Reach through","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Quadruped reach-through. Left: Hands and knees. Right: Reach through."},
  "Quadruped shoulder reach": {"slug":"quadruped-shoulder-reach-b8b7725b","left":"Hands and knees","right":"Reach shoulder","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Quadruped shoulder reach. Left: Hands and knees. Right: Reach shoulder."},
  "Quick heel raises": {"slug":"quick-heel-raises-b1213ff5","left":"Heels down","right":"Raise heels","cue":"Rise through the balls of your feet and lower the heels with control.","alt":"Original CGA exercise illustration: Quick heel raises. Left: Heels down. Right: Raise heels."},
  "Quick low line hops": {"slug":"quick-low-line-hops-d66134a7","left":"Load on one side","right":"Land on other side","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Quick low line hops. Left: Load on one side. Right: Land on other side."},
  "Rack pull": {"slug":"rack-pull-471a9e03","left":"Bar on rack safeties","right":"Stand tall","cue":"Set the rack safeties just below your knees. Brace, stand tall with the bar close, then lower back to the safeties.","alt":"Original CGA AI-generated photo guide: Rack pull. Left: Bar on rack safeties. Right: Stand tall.","width":1440,"height":960},
  "Rear-delt raise": {"slug":"rear-delt-raise-7d0186c8","left":"Reach","right":"Raise out to sides","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Rear-delt raise. Left: Reach. Right: Raise out to sides."},
  "Rear-foot-elevated split squat": {"slug":"rear-foot-elevated-split-squat-0719e42b","left":"Set stance","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA AI-generated photo guide: Rear-foot-elevated split squat. Left: Set stance. Right: Lower.","width":1440,"height":960},
  "Recovery walk": {"slug":"recovery-walk-25f22f40","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA AI-generated photo guide: Recovery walk. Left: First stride. Right: Next stride.","width":1200,"height":600},
  "Relaxed outdoor walk": {"slug":"relaxed-outdoor-walk-53d3f90e","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Relaxed outdoor walk. Left: First stride. Right: Next stride."},
  "Reverse lunges + engine": {"slug":"reverse-lunges-engine-f29af56e","left":"Bodyweight reverse lunge","right":"Steady aerobic work","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Reverse lunges + engine. Left: Bodyweight reverse lunge. Right: Steady aerobic work."},
  "Ring row": {"slug":"ring-row-b000b32c","left":"Arms extended","right":"Pull chest up","cue":"Hold a straight body line; pull your chest toward the handles.","alt":"Original CGA exercise illustration: Ring row. Left: Arms extended. Right: Pull chest up."},
  "Rotational med-ball throw": {"slug":"rotational-med-ball-throw-5b3cb209","left":"Load across hip","right":"Drive and toss","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA exercise illustration: Rotational med-ball throw. Left: Load across hip. Right: Drive and toss."},
  "Run + suitcase carry": {"slug":"run-suitcase-carry-d7afb025","left":"Conversational run","right":"Suitcase carry","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Run + suitcase carry. Left: Conversational run. Right: Suitcase carry."},
  "Russian twist": {"slug":"russian-twist-55334f50","left":"Rotate one way","right":"Rotate other way","cue":"Rotate your rib cage smoothly while keeping a stable seated base.","alt":"Original CGA exercise illustration: Russian twist. Left: Rotate one way. Right: Rotate other way."},
  "Safety squat bar squat": {"slug":"safety-squat-bar-squat-a42c3b75","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Safety squat bar squat. Left: Stand tall. Right: Lower under control."},
  "Sandbag bear-hug carry": {"slug":"sandbag-bear-hug-carry-a975bee4","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA exercise illustration: Sandbag bear-hug carry. Left: Set posture. Right: Walk tall."},
  "Sandbag front-load carry": {"slug":"sandbag-front-load-carry-51f80191","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA exercise illustration: Sandbag front-load carry. Left: Set posture. Right: Walk tall."},
  "Seated ankle dorsiflexion": {"slug":"seated-ankle-dorsiflexion-e205b157","left":"Feet flat","right":"Lift toes","cue":"Keep your heels down and lift your forefeet toward your shins.","alt":"Original CGA exercise illustration: Seated ankle dorsiflexion. Left: Feet flat. Right: Lift toes."},
  "Seated cable row": {"slug":"seated-cable-row-e2117131","left":"Extend arms","right":"Row to ribs","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA AI-generated photo guide: Seated cable row. Left: Extend arms. Right: Row to ribs.","width":1440,"height":960},
  "Seated dumbbell calf raise": {"slug":"seated-dumbbell-calf-raise-dde7ab9b","left":"Heels down","right":"Raise heels","cue":"Rise through the balls of your feet and lower the heels with control.","alt":"Original CGA exercise illustration: Seated dumbbell calf raise. Left: Heels down. Right: Raise heels."},
  "Seated dumbbell overhead press": {"slug":"seated-dumbbell-overhead-press-aa1849d8","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Seated dumbbell overhead press. Left: Load at shoulder. Right: Press overhead."},
  "Seated fast march": {"slug":"seated-fast-march-195b929f","left":"Raise one knee","right":"Alternate","cue":"Stay tall and move within a steady, comfortable range.","alt":"Original CGA exercise illustration: Seated fast march. Left: Raise one knee. Right: Alternate."},
  "Seated march": {"slug":"seated-march-26f3ff39","left":"Raise one knee","right":"Alternate","cue":"Stay tall and move within a steady, comfortable range.","alt":"Original CGA exercise illustration: Seated march. Left: Raise one knee. Right: Alternate."},
  "Seated medicine-ball chest pass": {"slug":"seated-medicine-ball-chest-pass-3e413204","left":"Ball at chest","right":"Pass forward","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA exercise illustration: Seated medicine-ball chest pass. Left: Ball at chest. Right: Pass forward."},
  "Seated single-arm dumbbell press": {"slug":"seated-single-arm-dumbbell-press-30cb0690","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Seated single-arm dumbbell press. Left: Load at shoulder. Right: Press overhead."},
  "Seated toe raise": {"slug":"seated-toe-raise-89ecf195","left":"Feet flat","right":"Lift toes","cue":"Keep your heels down and lift your forefeet toward your shins.","alt":"Original CGA exercise illustration: Seated toe raise. Left: Feet flat. Right: Lift toes."},
  "Shallow supported split squat": {"slug":"shallow-supported-split-squat-c38556fd","left":"Set stance","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA exercise illustration: Shallow supported split squat. Left: Set stance. Right: Lower."},
  "Short lateral bound and stick": {"slug":"short-lateral-bound-and-stick-834a4291","left":"Load on one side","right":"Land on other side","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Short lateral bound and stick. Left: Load on one side. Right: Land on other side."},
  "Short run–walk": {"slug":"short-runwalk-beb4d6d7","left":"Jog","right":"Walk","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Short run–walk. Left: Jog. Right: Walk."},
  "Short-range hamstring walkout": {"slug":"short-range-hamstring-walkout-53e0e3f3","left":"Bridge with knees bent","right":"Extend legs","cue":"Keep your hips steady and move from the knee with control.","alt":"Original CGA exercise illustration: Short-range hamstring walkout. Left: Bridge with knees bent. Right: Extend legs."},
  "Side plank": {"slug":"side-plank-07eb2c05","left":"Set forearm and feet","right":"Lift hips and hold","cue":"Keep your hips lifted and your body aligned; use the prescribed range.","alt":"Original CGA AI-generated photo guide: Side plank. Left: Set forearm and feet. Right: Lift hips and hold.","width":1440,"height":960},
  "Side plank with rotation": {"slug":"side-plank-with-rotation-67933fc4","left":"Set side support","right":"Reach under","cue":"Keep your hips lifted and your body aligned; use the prescribed range.","alt":"Original CGA exercise illustration: Side plank with rotation. Left: Set side support. Right: Reach under."},
  "Side plank with staggered feet": {"slug":"side-plank-with-staggered-feet-14bed46a","left":"Set side support","right":"Lift and hold","cue":"Keep your hips lifted and your body aligned; use the prescribed range.","alt":"Original CGA exercise illustration: Side plank with staggered feet. Left: Set side support. Right: Lift and hold."},
  "Side steps": {"slug":"side-steps-9faad17b","left":"Stand ready","right":"Step and balance","cue":"Step with control and regain balance before the next repetition.","alt":"Original CGA exercise illustration: Side steps. Left: Stand ready. Right: Step and balance."},
  "Side-lying abduction": {"slug":"side-lying-abduction-ec68b2ac","left":"Legs together","right":"Lift top leg","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Side-lying abduction. Left: Legs together. Right: Lift top leg."},
  "Single-arm cable pulldown": {"slug":"single-arm-cable-pulldown-458bdd6f","left":"Reach up","right":"Pull to upper chest","cue":"Pull elbows toward your ribs without leaning back excessively.","alt":"Original CGA exercise illustration: Single-arm cable pulldown. Left: Reach up. Right: Pull to upper chest."},
  "Single-arm cable row": {"slug":"single-arm-cable-row-f7ff6388","left":"Reach forward or down","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA exercise illustration: Single-arm cable row. Left: Reach forward or down. Right: Pull elbow back."},
  "Single-arm dumbbell row": {"slug":"single-arm-dumbbell-row-cc319eb7","left":"Reach forward or down","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control.","alt":"Original CGA exercise illustration: Single-arm dumbbell row. Left: Reach forward or down. Right: Pull elbow back."},
  "Single-arm front rack carry": {"slug":"single-arm-front-rack-carry-8fb2cfc3","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA exercise illustration: Single-arm front rack carry. Left: Set posture. Right: Walk tall."},
  "Single-arm wall press": {"slug":"single-arm-wall-press-7a9a2ce0","left":"Set against wall","right":"Press","cue":"Brace your trunk and keep your standing foot stable.","alt":"Original CGA exercise illustration: Single-arm wall press. Left: Set against wall. Right: Press."},
  "Single-leg balance reach": {"slug":"single-leg-balance-reach-030fd54c","left":"Balance on one leg","right":"Reach","cue":"Use support if needed and keep your standing knee soft.","alt":"Original CGA exercise illustration: Single-leg balance reach. Left: Balance on one leg. Right: Reach."},
  "Single-leg bridge, shorter range": {"slug":"single-leg-bridge-shorter-range-510fe703","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA exercise illustration: Single-leg bridge, shorter range. Left: Hips down. Right: Lift hips."},
  "Single-leg dumbbell Romanian deadlift": {"slug":"single-leg-dumbbell-romanian-deadlift-7a058a1f","left":"Balance on one foot with a dumbbell in one hand","right":"Reach your free leg back and hinge, keeping the dumbbell near your standing leg","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: Single-leg dumbbell Romanian deadlift. Left: Balance on one foot with a dumbbell in one hand. Right: Reach your free leg back and hinge, keeping the dumbbell near your standing leg.","width":1440,"height":960},
  "Single-leg glute bridge": {"slug":"single-leg-glute-bridge-9196cfbb","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA exercise illustration: Single-leg glute bridge. Left: Hips down. Right: Lift hips."},
  "Single-leg Romanian deadlift": {"slug":"single-leg-romanian-deadlift-1e3fe051","left":"Balance on one leg","right":"Hinge and reach back","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: Single-leg Romanian deadlift. Left: Balance on one leg. Right: Hinge and reach back.","width":1440,"height":960},
  "Sit-to-stand": {"slug":"sit-to-stand-337baf77","left":"Sit","right":"Stand","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Sit-to-stand. Left: Sit. Right: Stand."},
  "Skater hops": {"slug":"skater-hops-c10d9380","left":"Load on one side","right":"Land on other side","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Skater hops. Left: Load on one side. Right: Land on other side."},
  "Slider hamstring curl": {"slug":"slider-hamstring-curl-5541de86","left":"Bridge with knees bent","right":"Extend legs","cue":"Keep your hips steady and move from the knee with control.","alt":"Original CGA AI-generated photo guide: Slider hamstring curl. Left: Bridge with knees bent. Right: Extend legs.","width":1200,"height":600},
  "Slow treadmill walk": {"slug":"slow-treadmill-walk-f872a03a","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Slow treadmill walk. Left: First stride. Right: Next stride."},
  "Small diagonal hop and stick": {"slug":"small-diagonal-hop-and-stick-1f5969da","left":"Load on one side","right":"Land on other side","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Small diagonal hop and stick. Left: Load on one side. Right: Land on other side."},
  "Small two-foot line hop": {"slug":"small-two-foot-line-hop-70d85400","left":"Load on one side","right":"Land on other side","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Small two-foot line hop. Left: Load on one side. Right: Land on other side."},
  "Snap-down to athletic stance": {"slug":"snap-down-to-athletic-stance-a9c4832e","left":"Reach tall","right":"Snap to stable stance","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Snap-down to athletic stance. Left: Reach tall. Right: Snap to stable stance."},
  "Snatch balance drill": {"slug":"snatch-balance-drill-a656a183","left":"Load close to body","right":"Receive overhead","cue":"Drive from the legs, keep the load close, and stabilize overhead.","alt":"Original CGA exercise illustration: Snatch balance drill. Left: Load close to body. Right: Receive overhead."},
  "Speed bench press": {"slug":"speed-bench-press-1285c690","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Speed bench press. Left: Lower to chest. Right: Press up."},
  "Speed box squat": {"slug":"speed-box-squat-9aa08fc9","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Speed box squat. Left: Stand tall. Right: Lower under control."},
  "Split squat": {"slug":"split-squat-13d76c42","left":"Set stance","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA exercise illustration: Split squat. Left: Set stance. Right: Lower."},
  "Split-stance cross-body reach": {"slug":"split-stance-cross-body-reach-94bb5109","left":"Set posture","right":"Reach and rotate","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Split-stance cross-body reach. Left: Set posture. Right: Reach and rotate."},
  "Squat to calf raise": {"slug":"squat-to-calf-raise-4963099e","left":"Heels down","right":"Raise heels","cue":"Rise through the balls of your feet and lower the heels with control.","alt":"Original CGA exercise illustration: Squat to calf raise. Left: Heels down. Right: Raise heels."},
  "Squat to pins": {"slug":"squat-to-pins-adcc7195","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Squat to pins. Left: Stand tall. Right: Lower under control."},
  "Stability-ball back extension": {"slug":"stability-ball-back-extension-5e2abda9","left":"Fold over ball","right":"Lift chest gently","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Stability-ball back extension. Left: Fold over ball. Right: Lift chest gently."},
  "Stability-ball dead bug": {"slug":"stability-ball-dead-bug-ed8209fb","left":"Arms and knees up","right":"Extend opposite limbs","cue":"Keep your lower back gently supported; move only as far as you can control.","alt":"Original CGA exercise illustration: Stability-ball dead bug. Left: Arms and knees up. Right: Extend opposite limbs."},
  "Stability-ball dumbbell bench press": {"slug":"stability-ball-dumbbell-bench-press-21162987","left":"Lower to chest","right":"Press up","cue":"Lower the load with control and press above your chest without bouncing.","alt":"Original CGA exercise illustration: Stability-ball dumbbell bench press. Left: Lower to chest. Right: Press up."},
  "Stability-ball hamstring curl": {"slug":"stability-ball-hamstring-curl-f5b24146","left":"Bridge, legs straight","right":"Curl ball in","cue":"Keep your hips lifted and curl the ball in with your knees.","alt":"Original CGA AI-generated photo guide: Stability-ball hamstring curl. Left: Bridge, legs straight. Right: Curl ball in.","width":1200,"height":600},
  "Stability-ball rollout": {"slug":"stability-ball-rollout-be38c9be","left":"Kneeling on mat","right":"Roll ball forward","cue":"Brace your abdomen and keep your lower back from sagging.","alt":"Original CGA exercise illustration: Stability-ball rollout. Left: Kneeling on mat. Right: Roll ball forward."},
  "Staggered glute bridge": {"slug":"staggered-glute-bridge-873d668f","left":"Hips down","right":"Lift hips","cue":"Press into your feet and raise your hips without overextending the lower back.","alt":"Original CGA exercise illustration: Staggered glute bridge. Left: Hips down. Right: Lift hips."},
  "Standing ankle rock": {"slug":"standing-ankle-rock-7a88a473","left":"Set front foot","right":"Rock knee forward","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Standing ankle rock. Left: Set front foot. Right: Rock knee forward."},
  "Standing broad jump": {"slug":"standing-broad-jump-2064998d","left":"Load","right":"Land and stick","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Standing broad jump. Left: Load. Right: Land and stick."},
  "Standing cable crunch": {"slug":"standing-cable-crunch-ded539eb","left":"Tall trunk","right":"Curl ribs down","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Standing cable crunch. Left: Tall trunk. Right: Curl ribs down."},
  "Standing cable rotation": {"slug":"standing-cable-rotation-66b1646c","left":"Start at side","right":"Finish across","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Standing cable rotation. Left: Start at side. Right: Finish across."},
  "Standing calf raise": {"slug":"standing-calf-raise-1e0cc350","left":"Heels down","right":"Rise onto toes","cue":"Rise through the balls of your feet and lower the heels with control.","alt":"Original CGA AI-generated photo guide: Standing calf raise. Left: Heels down. Right: Rise onto toes.","width":1440,"height":960},
  "Standing controlled march": {"slug":"standing-controlled-march-4173438e","left":"Raise one knee","right":"Alternate","cue":"Stay tall and move within a steady, comfortable range.","alt":"Original CGA exercise illustration: Standing controlled march. Left: Raise one knee. Right: Alternate."},
  "Standing fast arm drive": {"slug":"standing-fast-arm-drive-c40ca5eb","left":"Arm drive","right":"Switch arms","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Standing fast arm drive. Left: Arm drive. Right: Switch arms."},
  "Standing medicine-ball chop": {"slug":"standing-medicine-ball-chop-dc7d3dcb","left":"Start at shoulder","right":"Finish low","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Standing medicine-ball chop. Left: Start at shoulder. Right: Finish low."},
  "Standing medicine-ball lift": {"slug":"standing-medicine-ball-lift-bddb04fa","left":"Start at hip","right":"Finish high","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Standing medicine-ball lift. Left: Start at hip. Right: Finish high."},
  "Standing medicine-ball scoop toss": {"slug":"standing-medicine-ball-scoop-toss-88e4c3da","left":"Load across hip","right":"Drive and toss","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA exercise illustration: Standing medicine-ball scoop toss. Left: Load across hip. Right: Drive and toss."},
  "Standing one-arm dumbbell press": {"slug":"standing-one-arm-dumbbell-press-ba0142b8","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Standing one-arm dumbbell press. Left: Load at shoulder. Right: Press overhead."},
  "Standing scapular retraction": {"slug":"standing-scapular-retraction-758df0ad","left":"Relax shoulders","right":"Draw shoulder blades back","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Standing scapular retraction. Left: Relax shoulders. Right: Draw shoulder blades back."},
  "Standing single-arm dumbbell press": {"slug":"standing-single-arm-dumbbell-press-d71d90d6","left":"Load at shoulder","right":"Press overhead","cue":"Brace your trunk and finish with the load controlled above you.","alt":"Original CGA exercise illustration: Standing single-arm dumbbell press. Left: Load at shoulder. Right: Press overhead."},
  "Standing toe raise with support": {"slug":"standing-toe-raise-with-support-db351be0","left":"Feet flat","right":"Lift toes","cue":"Keep your heels down and lift your forefeet toward your shins.","alt":"Original CGA exercise illustration: Standing toe raise with support. Left: Feet flat. Right: Lift toes."},
  "Standing trunk rotation": {"slug":"standing-trunk-rotation-3821797c","left":"Set posture","right":"Reach and rotate","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Standing trunk rotation. Left: Set posture. Right: Reach and rotate."},
  "Standing vertical jump": {"slug":"standing-vertical-jump-e10ca1cc","left":"Load","right":"Jump tall","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Standing vertical jump. Left: Load. Right: Jump tall."},
  "Steady aerobic work": {"slug":"steady-aerobic-work-41357583","left":"Easy stride","right":"Continue steadily","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Steady aerobic work. Left: Easy stride. Right: Continue steadily."},
  "Steady bike": {"slug":"steady-bike-ab9cdf60","left":"Pedal down","right":"Alternate legs","cue":"Keep a smooth pedal stroke and follow the planned effort and recovery.","alt":"Original CGA exercise illustration: Steady bike. Left: Pedal down. Right: Alternate legs."},
  "Steady brisk walk": {"slug":"steady-brisk-walk-618d327b","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA AI-generated photo guide: Steady brisk walk. Left: First stride. Right: Next stride.","width":1200,"height":600},
  "Steady incline walk": {"slug":"steady-incline-walk-150caec7","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA AI-generated photo guide: Steady incline walk. Left: First stride. Right: Next stride.","width":1200,"height":600},
  "Steady row": {"slug":"steady-row-5a56db88","left":"Catch","right":"Finish","cue":"Drive with legs first, then open the hips and pull the handle toward your ribs. Return in reverse order.","alt":"Original CGA exercise illustration: Steady row. Left: Catch. Right: Finish."},
  "Step-back push-up burpee": {"slug":"step-back-push-up-burpee-b26be68d","left":"Hands down","right":"Step back and lower","cue":"Move from a supported squat into the plank and return to standing; use the named step-back or walk-out variation when prescribed.","alt":"Original CGA exercise illustration: Step-back push-up burpee. Left: Hands down. Right: Step back and lower."},
  "Step-up": {"slug":"step-up-f82eba1e","left":"Place foot on step","right":"Stand on step","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA exercise illustration: Step-up. Left: Place foot on step. Right: Stand on step."},
  "Step-ups + engine": {"slug":"step-ups-engine-7ee4db3e","left":"Step-up","right":"Steady aerobic work","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Step-ups + engine. Left: Step-up. Right: Steady aerobic work."},
  "Suitcase carry": {"slug":"suitcase-carry-c4240900","left":"Set posture","right":"Walk tall","cue":"Hold one dumbbell in one hand; keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA AI-generated photo guide: Suitcase carry. Left: Set posture. Right: Walk tall.","width":1200,"height":600},
  "Suitcase hold": {"slug":"suitcase-hold-528d1076","left":"Right-hand hold","right":"Left-hand hold","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA AI-generated photo guide: Suitcase hold. Left: Right-hand hold. Right: Left-hand hold.","width":1200,"height":600},
  "Suitcase march": {"slug":"suitcase-march-f002f9f1","left":"Set posture","right":"Walk tall","cue":"Keep your trunk tall and level and avoid leaning toward the load.","alt":"Original CGA exercise illustration: Suitcase march. Left: Set posture. Right: Walk tall."},
  "Sumo deadlift": {"slug":"sumo-deadlift-498b3752","left":"Wide stance, plates down","right":"Stand tall","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Sumo deadlift. Left: Wide stance, plates down. Right: Stand tall.","width":1440,"height":960},
  "Supine alternating march": {"slug":"supine-alternating-march-11e8cbb4","left":"Raise one knee","right":"Alternate","cue":"Stay tall and move within a steady, comfortable range.","alt":"Original CGA exercise illustration: Supine alternating march. Left: Raise one knee. Right: Alternate."},
  "Supported ankle circles": {"slug":"supported-ankle-circles-25436ca7","left":"Foot lifted","right":"Circle ankle","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Supported ankle circles. Left: Foot lifted. Right: Circle ankle."},
  "Supported hip extension": {"slug":"supported-hip-extension-cc255930","left":"Stand supported","right":"Move leg back","cue":"Move smoothly through a comfortable range; return with control.","alt":"Original CGA exercise illustration: Supported hip extension. Left: Stand supported. Right: Move leg back."},
  "Supported knee drive": {"slug":"supported-knee-drive-9f53bd86","left":"Raise one knee","right":"Alternate","cue":"Stay tall and move within a steady, comfortable range.","alt":"Original CGA exercise illustration: Supported knee drive. Left: Raise one knee. Right: Alternate."},
  "Supported lateral lunge": {"slug":"supported-lateral-lunge-c7efeece","left":"Stand","right":"Sit into side lunge","cue":"Shift your hips over the bending leg and keep the opposite leg long.","alt":"Original CGA exercise illustration: Supported lateral lunge. Left: Stand. Right: Sit into side lunge."},
  "Supported lateral weight shift": {"slug":"supported-lateral-weight-shift-a5a5687d","left":"Shift left","right":"Shift right","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Supported lateral weight shift. Left: Shift left. Right: Shift right."},
  "Supported low step-up": {"slug":"supported-low-step-up-02eabbe0","left":"Place foot on step","right":"Stand on step","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA exercise illustration: Supported low step-up. Left: Place foot on step. Right: Stand on step."},
  "Supported reverse lunge": {"slug":"supported-reverse-lunge-ce6d4438","left":"Stand","right":"Lower","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA exercise illustration: Supported reverse lunge. Left: Stand. Right: Lower."},
  "Supported single-leg balance reach": {"slug":"supported-single-leg-balance-reach-7884b8fe","left":"Balance on one leg","right":"Reach","cue":"Use support if needed and keep your standing knee soft.","alt":"Original CGA AI-generated photo guide: Supported single-leg balance reach. Left: Balance on one leg. Right: Reach.","width":1200,"height":600},
  "Supported single-leg calf raise": {"slug":"supported-single-leg-calf-raise-2679f7a4","left":"Heel down","right":"Raise heel","cue":"Rise through the ball of your foot and lower your heel with control.","alt":"Original CGA AI-generated photo guide: Supported single-leg calf raise. Left: Heel down. Right: Raise heel.","width":1200,"height":600},
  "Supported single-leg dumbbell RDL": {"slug":"supported-single-leg-dumbbell-rdl-ba93374c","left":"Stand on one foot with a dumbbell in one hand and your other hand on a fixed support","right":"Keep your hand on the support as you hinge and reach your free leg back","cue":"Keep your spine long, push your hips back, and keep the load close.","alt":"Original CGA AI-generated photo guide: Supported single-leg dumbbell RDL. Left: Stand on one foot with a dumbbell in one hand and your other hand on a fixed support. Right: Keep your hand on the support as you hinge and reach your free leg back.","width":1440,"height":960},
  "Supported single-leg stance": {"slug":"supported-single-leg-stance-d9ce2c18","left":"Stand with support","right":"Maintain balance","cue":"Use support if needed and keep your standing knee soft.","alt":"Original CGA exercise illustration: Supported single-leg stance. Left: Stand with support. Right: Maintain balance."},
  "Supported split squat": {"slug":"supported-split-squat-ea39b946","left":"Set split stance","right":"Lower rear knee","cue":"Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.","alt":"Original CGA AI-generated photo guide: Supported split squat. Left: Set split stance. Right: Lower rear knee.","width":1440,"height":960},
  "Supported squat": {"slug":"supported-squat-0fb36564","left":"Stand tall","right":"Lower under control","cue":"Keep your feet planted, brace, and sit between your hips; stand tall again.","alt":"Original CGA exercise illustration: Supported squat. Left: Stand tall. Right: Lower under control."},
  "Supported step-up": {"slug":"supported-step-up-29972c0a","left":"Place foot on step","right":"Stand on step","cue":"Place the whole foot on the step and drive through it under control.","alt":"Original CGA exercise illustration: Supported step-up. Left: Place foot on step. Right: Stand on step."},
  "Supported toe tap": {"slug":"supported-toe-tap-23aba5d7","left":"Stand","right":"Tap toe forward","cue":"Stay tall and move within a steady, comfortable range.","alt":"Original CGA exercise illustration: Supported toe tap. Left: Stand. Right: Tap toe forward."},
  "Tall clean drill": {"slug":"tall-clean-drill-2ec7aca8","left":"Set at hang or floor","right":"Receive in front rack","cue":"Stand explosively, guide the load close and receive it on the shoulders.","alt":"Original CGA exercise illustration: Tall clean drill. Left: Set at hang or floor. Right: Receive in front rack."},
  "Tall-kneeling medicine-ball slam": {"slug":"tall-kneeling-medicine-ball-slam-940a6dfe","left":"Ball overhead","right":"Slam down","cue":"Use a controlled loading position and make the prescribed throw into a safe, clear space.","alt":"Original CGA exercise illustration: Tall-kneeling medicine-ball slam. Left: Ball overhead. Right: Slam down."},
  "Tandem stance reach": {"slug":"tandem-stance-reach-7d894799","left":"Set posture","right":"Reach and rotate","cue":"Move slowly through a comfortable range without forcing the motion.","alt":"Original CGA exercise illustration: Tandem stance reach. Left: Set posture. Right: Reach and rotate."},
  "Tempo band-resisted push-up": {"slug":"tempo-band-resisted-push-up-83265e0e","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control. Follow the prescribed tempo.","alt":"Original CGA exercise illustration: Tempo band-resisted push-up. Left: Arms straight. Right: Lower chest."},
  "Tempo dumbbell RDL": {"slug":"tempo-dumbbell-rdl-bd6e4215","left":"Stand tall","right":"Hinge at hips","cue":"Keep your spine long, push your hips back, and keep the load close. Follow the prescribed tempo.","alt":"Original CGA AI-generated photo guide: Tempo dumbbell RDL. Left: Stand tall. Right: Hinge at hips.","width":1440,"height":960},
  "Tempo dumbbell row": {"slug":"tempo-dumbbell-row-eb4a595e","left":"Reach forward or down","right":"Pull elbow back","cue":"Maintain a steady torso; pull through the elbow and lower with control. Follow the prescribed tempo.","alt":"Original CGA exercise illustration: Tempo dumbbell row. Left: Reach forward or down. Right: Pull elbow back."},
  "Tempo incline push-up": {"slug":"tempo-incline-push-up-27383948","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control. Follow the prescribed tempo.","alt":"Original CGA exercise illustration: Tempo incline push-up. Left: Arms straight. Right: Lower chest."},
  "Tempo inverted row": {"slug":"tempo-inverted-row-da763830","left":"Arms extended","right":"Pull chest up","cue":"Hold a straight body line; pull your chest toward the handles. Follow the prescribed tempo.","alt":"Original CGA exercise illustration: Tempo inverted row. Left: Arms extended. Right: Pull chest up."},
  "Tempo push-up": {"slug":"tempo-push-up-af739ea6","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control. Follow the prescribed tempo.","alt":"Original CGA AI-generated photo guide: Tempo push-up. Left: Arms straight. Right: Lower chest.","width":1440,"height":960},
  "Trap-bar deadlift": {"slug":"trap-bar-deadlift-9bfcee6f","left":"Plates on floor","right":"Stand tall","cue":"Brace before lifting; drive through the floor with the load close.","alt":"Original CGA AI-generated photo guide: Trap-bar deadlift. Left: Plates on floor. Right: Stand tall.","width":1440,"height":960},
  "Treadmill test · 15 min at 4% incline": {"slug":"treadmill-test-15-min-at-4-incline-afea9599","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Treadmill test · 15 min at 4% incline. Left: First stride. Right: Next stride."},
  "Treadmill walk": {"slug":"treadmill-walk-47fa31df","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Treadmill walk. Left: First stride. Right: Next stride."},
  "Treadmill walk · intervals": {"slug":"treadmill-walk-intervals-f424f5ff","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Treadmill walk · intervals. Left: First stride. Right: Next stride."},
  "Treadmill walk · steady": {"slug":"treadmill-walk-steady-c11dfe6a","left":"First stride","right":"Next stride","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Treadmill walk · steady. Left: First stride. Right: Next stride."},
  "Tuck jump": {"slug":"tuck-jump-72737802","left":"Load","right":"Tuck knees","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA exercise illustration: Tuck jump. Left: Load. Right: Tuck knees."},
  "Vertical jump and stick": {"slug":"vertical-jump-and-stick-86f9e52e","left":"Jump","right":"Land and stick","cue":"Use a controlled loading position, land softly, and regain balance between efforts.","alt":"Original CGA AI-generated photo guide: Vertical jump and stick. Left: Jump. Right: Land and stick.","width":1200,"height":600},
  "Walk-out burpee": {"slug":"walk-out-burpee-c4392282","left":"Hinge and plant hands","right":"Walk out to plank","cue":"Move from a supported squat into the plank and return to standing; use the named step-back or walk-out variation when prescribed.","alt":"Original CGA AI-generated photo guide: Walk-out burpee. Left: Hinge and plant hands. Right: Walk out to plank.","width":1200,"height":600},
  "Wall balls + row": {"slug":"wall-balls-row-7c6c5bf7","left":"Medicine-ball wall throw","right":"Steady row","cue":"Complete the listed components in order at the prescribed pace and effort.","alt":"Original CGA exercise illustration: Wall balls + row. Left: Medicine-ball wall throw. Right: Steady row."},
  "Wall push-up": {"slug":"wall-push-up-a00f0ec1","left":"Arms straight","right":"Lower chest","cue":"Keep your trunk braced as a unit and lower with control.","alt":"Original CGA AI-generated photo guide: Wall push-up. Left: Arms straight. Right: Lower chest.","width":1200,"height":600},
  "Wall sit": {"slug":"wall-sit-d8740765","left":"Back to wall","right":"Hold seated position","cue":"Keep your back against the wall and hold at a comfortable depth.","alt":"Original CGA AI-generated photo guide: Wall sit. Left: Back to wall. Right: Hold seated position.","width":1440,"height":960},
  "Wall-supported shin raise": {"slug":"wall-supported-shin-raise-386296f9","left":"Feet flat","right":"Lift toes","cue":"Keep your heels down and lift your forefeet toward your shins.","alt":"Original CGA exercise illustration: Wall-supported shin raise. Left: Feet flat. Right: Lift toes."},
  "Wide-stance good morning": {"slug":"wide-stance-good-morning-5e63537f","left":"Stand tall in a wide stance","right":"Push hips back","cue":"Plant your feet wide, keep the bar on your upper back, and push your hips back with softly bent knees.","alt":"Original CGA AI-generated photo guide: Wide-stance good morning. Left: Stand tall in a wide stance. Right: Push hips back.","width":1440,"height":960},
  "Zone 2 · steady bike": {"slug":"zone-2-steady-bike-1ef290ba","left":"Pedal down","right":"Alternate legs","cue":"Keep a smooth pedal stroke and follow the planned effort and recovery.","alt":"Original CGA exercise illustration: Zone 2 · steady bike. Left: Pedal down. Right: Alternate legs."},
  "Zone 2 · steady incline walk or jog": {"slug":"zone-2-steady-incline-walk-or-jog-fde9b697","left":"Jog","right":"Walk","cue":"Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.","alt":"Original CGA exercise illustration: Zone 2 · steady incline walk or jog. Left: Jog. Right: Walk."},
  "Zone 2 · steady row": {"slug":"zone-2-steady-row-97ac7fc4","left":"Catch","right":"Finish","cue":"Drive with legs first, then open the hips and pull the handle toward your ribs. Return in reverse order.","alt":"Original CGA exercise illustration: Zone 2 · steady row. Left: Catch. Right: Finish."},
  /* CGA_GENERATED_GUIDES_END */
  "Dumbbell split squat": {slug:"db-split-squat", left:"Start", right:"Lower", cue:"Keep both feet in place; lower the rear knee toward the floor, then stand. Drive through the front foot.", alt:"Athlete in a stationary split stance with two dumbbells at her sides, then lowering her rear knee toward the floor."},
  "Bodyweight squat jump": {slug:"squat-jump", left:"Load", right:"Jump", cue:"Land softly, reset, repeat.", alt:"Athlete in a loaded bodyweight squat, then airborne in a vertical jump."},
  "Countermovement jump": {slug:"countermovement-jump", left:"Quick dip", right:"Jump", cue:"Dip quickly, jump tall, land softly and reset.", alt:"Athlete makes a shallow dip with arms back, then jumps vertically."},
  "Practice countermovement jump": {slug:"countermovement-jump", left:"Quick dip", right:"Jump", cue:"Easy efforts. Land softly and reset between jumps.", alt:"Athlete makes a shallow dip with arms back, then jumps vertically."},
  "Low pogos": {slug:"low-pogos", left:"Stand tall", right:"Small bounce", cue:"Keep the hops low and spring gently from your ankles.", alt:"Athlete stands upright, then makes a small airborne ankle-driven bounce."},
  "Practice low pogos": {slug:"low-pogos", left:"Stand tall", right:"Small bounce", cue:"Keep the hops low, knees soft and torso tall.", alt:"Athlete stands upright, then makes a small airborne ankle-driven bounce."},
  "Practice DB squat jump": {slug:"db-squat-jump", left:"Load", right:"Jump", cue:"Keep the weights steady at your sides, land quietly and reset.", alt:"Athlete holds a dumbbell in each hand while loading into a squat and jumping vertically."},
  "Light DB squat jump": {slug:"db-squat-jump", left:"Load", right:"Jump", cue:"Keep the weights steady at your sides, land quietly and reset.", alt:"Athlete holds a dumbbell in each hand while loading into a squat and jumping vertically."}
});
// Safety holds are reserved for a positively identified wrong visual; an
// empty registry means every exact guide is shown. The #256 technique-only
// hold for Bench-supported dumbbell row was lifted 2026-12-29 with the
// independently approved replacement image (Refs #111 comment 8137495661).
const exerciseDemoHolds = Object.freeze({});
function exerciseDemoHeld(name) {
  return Object.hasOwn(exerciseDemoHolds,name);
}
function exercisePhotoFor(name) {
  if (exerciseDemoHeld(name)) return null;
  return Object.hasOwn(cgaPhotoDemonstrations,name) ? cgaPhotoDemonstrations[name] : null;
}
function exercisePhotoGuideHTML(name, interactive = true) {
  const p = exercisePhotoFor(name);
  if (!p) return "";
  const safe = exerciseVideoEscape(name);
  const picture = `<img class="cga-photo-image" src="/cga-photo-${p.slug}.webp" width="${p.width ?? 960}" height="${p.height ?? 640}" loading="lazy" decoding="async" alt="${exerciseVideoEscape(p.alt)}"><span class="cga-photo-labels"><span>${exerciseVideoEscape(p.left)}</span><span>${exerciseVideoEscape(p.right)}</span></span>`;
  return `<figure class="cga-photo-guide" data-photo-exercise="${safe}">${interactive ? `<a class="cga-photo-enlarge" ${exerciseVideoAttrs(name)} aria-label="Enlarge the ${safe} demonstration">${picture}</a>` : picture}<figcaption>${exerciseVideoEscape(p.cue)}</figcaption></figure>`;
}
function exerciseVideoPin(name) {
  if (exerciseDemoHeld(name)) return null;
  const photoreal = exercisePhotorealFor(name);
  if (photoreal) return {id:photoreal,start:0,kind:"photoreal"};
  const photo = exercisePhotoFor(name);
  if (photo) return {id:photo.slug,start:0,kind:"photo"};
  if (Object.hasOwn(cgaOriginalDemos, name)) return {id:cgaOriginalDemos[name],start:0,kind:"local"};
  const pin = pinnedExerciseVideos[name];
  if (!pin) return null;
  const [id, start] = String(pin).split("@");
  return { id, start: Number(start) || 0 };
}

function exerciseVideoURL(name) {
  const pin = exerciseVideoPin(name);
  if (pin?.kind === "photoreal") return "/cga-photoreal-" + pin.id + ".mp4";
  if (pin?.kind === "photo") return "/cga-photo-" + pin.id + ".webp";
  if (pin?.kind === "local") return "/cga-demo-" + pin.id + ".mp4";
  if (pin) return "https://www.youtube.com/watch?v=" + pin.id + (pin.start ? "&t=" + pin.start + "s" : "");
  return null; // Never route an unpinned exercise to YouTube search.
}

// The embedded player for the pop-up: privacy-enhanced domain, muted
// autoplay (browsers block autoplay with sound), looping, inline on
// phones, no unrelated-channel suggestions at the end.
function exerciseVideoEmbedURL(name) {
  const pin = exerciseVideoPin(name);
  if (!pin || pin.kind === "local" || pin.kind === "photo" || pin.kind === "photoreal") return null;
  const params = new URLSearchParams({
    autoplay: "1", mute: "1", playsinline: "1", loop: "1", playlist: pin.id,
    rel: "0", modestbranding: "1"
  });
  if (pin.start) params.set("start", String(pin.start));
  return "https://www.youtube-nocookie.com/embed/" + pin.id + "?" + params.toString();
}

function exerciseVideoEscape(value) {
  return String(value).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Attributes shared by both link styles. A pinned demo opens in the
// in-app pop-up (data-video-id); the href is the same specific video, for
// a long-press or if scripts fail.
function exerciseVideoAttrs(name) {
  const pin = exerciseVideoPin(name);
  const safe = exerciseVideoEscape(name);
  if (pin?.kind === "photoreal") return `href="${exerciseVideoEscape(exerciseVideoURL(name))}" data-exercise-video="${safe}" data-video-photoreal="${exerciseVideoEscape(pin.id)}"`;
  if (pin?.kind === "photo") return `href="${exerciseVideoEscape(exerciseVideoURL(name))}" data-exercise-video="${safe}" data-demo-photo="${exerciseVideoEscape(pin.id)}"`;
  if (pin?.kind === "local") return `href="${exerciseVideoEscape(exerciseVideoURL(name))}" data-exercise-video="${safe}" data-video-local="${exerciseVideoEscape(pin.id)}"`;
  if (!pin) return `href="#demo-unavailable" data-exercise-video="${safe}" data-demo-unavailable="true"`;
  return `href="${exerciseVideoEscape(exerciseVideoURL(name))}" target="_blank" rel="noopener noreferrer" data-exercise-video="${safe}" data-video-id="${exerciseVideoEscape(pin.id)}"`;
}

// The exercise name itself, as a link to its demo. The ▶ marker is drawn
// by CSS so the link's text stays exactly the exercise name.
function exerciseVideoLink(name) {
  const safe = exerciseVideoEscape(name);
  return `<a class="exercise-video-link" ${exerciseVideoAttrs(name)} aria-label="${safe} — view the demonstration">${safe}</a>`;
}

// A small "Watch how" link, for places where the exercise name sits
// inside a button (an Alternatives option, a conditioning plan, a logged
// set) and so cannot be the link itself.
function exerciseVideoButtonHTML(name, compact = false) {
  if (exerciseVideoNotAnExercise.has(name)) return "";
  const safe = exerciseVideoEscape(name);
  if (exerciseDemoHeld(name)) return `<div class="howto${compact ? " compact" : ""}"><a class="howto-video" ${exerciseVideoAttrs(name)} aria-label="Read technique for ${safe}">Read technique</a></div>`;
  return `<div class="howto${compact ? " compact" : ""}"><a class="howto-video" ${exerciseVideoAttrs(name)} aria-label="View how to do ${safe}"><span aria-hidden="true">${exercisePhotorealFor(name) ? "▶" : exercisePhotoFor(name) ? "▧" : "▶"}</span> ${exercisePhotorealFor(name) ? "Watch demo" : exercisePhotoFor(name) ? "View poses" : "Watch how"}</a></div>`;
}

// Inline demo for the active exercise card: an expandable 16:9 player
// that mounts the pinned exercise-specific video in place (no modal,
// no new tab). The iframe is created only when opened, so a workout
// page never loads dozens of players at once.
function exerciseInlineDemoHTML(name) {
  if (exerciseVideoNotAnExercise.has(name)) return "";
  const pin = exerciseVideoPin(name);
  const safe = exerciseVideoEscape(name);
  if (exerciseDemoHeld(name)) return `<div class="inline-demo cga-demo-placeholder" data-demo-placeholder="${safe}"><span class="cga-demo-note">Visual guide under review — follow the technique below.</span><p>${exerciseVideoEscape(exerciseTechniqueCue(name))}</p></div>`;
  if (pin?.kind === "photoreal") {
    // Poster-first, lazy: only the poster image loads with the card; the
    // video file is fetched when the member opens the demo.
    return `<details class="inline-demo inline-demo--photoreal" data-inline-demo="${safe}"><summary aria-label="Watch the ${safe} demo inline"><img class="inline-demo-poster inline-demo-poster--photoreal" src="${exercisePhotorealPosterURL(name)}" width="360" height="640" loading="lazy" decoding="async" alt=""><span class="inline-demo-play" aria-hidden="true">▶</span><span class="inline-demo-label">View demonstration</span>${typeof cgaLiveTimerChipHTML==="function"?cgaLiveTimerChipHTML():""}<small class="cga-demo-origin">Original CGA video</small></summary><div class="inline-demo-frame inline-demo-frame--photoreal"></div></details>`;
  }
  if (pin?.kind === "photo") return exercisePhotoGuideHTML(name);
  if (!pin) return `<div class="inline-demo cga-demo-placeholder" data-demo-placeholder="${safe}"><span class="cga-demo-brand">CGA ATHLETICS</span><span class="cga-demo-name">${safe}</span><span class="cga-demo-note">Demonstration coming soon — follow the technique below.</span></div>`;
  // CGA-branded demo area: no third-party thumbnail, logo or watermark is
  // shown on the CGA surface; the pinned video plays inline on tap.
  return `<details class="inline-demo" data-inline-demo="${safe}"><summary aria-label="Watch the ${safe} demo inline"><span class="inline-demo-poster cga-demo-art" aria-hidden="true"><span class="cga-demo-brand">CGA ATHLETICS</span><span class="cga-demo-name">${safe}</span></span><span class="inline-demo-play" aria-hidden="true">▶</span><span class="inline-demo-label">View demonstration</span>${typeof cgaLiveTimerChipHTML==="function"?cgaLiveTimerChipHTML():""}<small class="cga-demo-origin">${pin.kind === "local" ? "Original CGA video" : "External video · plays here"}</small></summary><div class="inline-demo-frame"></div></details>`;
}
function exerciseTechniqueCue(name) {
  return exerciseDemoHeld(name) ? exerciseDemoHolds[name] : exerciseVideoVariantCues[name] || "";
}
// One player factory is used by both inline cards and the exercise-name modal.
function exerciseMountDemo(frame, name) {
  const pin = exerciseVideoPin(name);
  if (!pin || frame.querySelector("iframe,video,.cga-photo-guide")) return false;
  if (pin.kind === "photo") { frame.innerHTML = exercisePhotoGuideHTML(name,false); return true; }
  if (pin.kind === "local" || pin.kind === "photoreal") {
    const video = document.createElement("video");
    video.src = exerciseVideoURL(name);
    if (pin.kind === "photoreal") video.poster = exercisePhotorealPosterURL(name);
    video.title = name + " — original CGA demonstration";
    video.setAttribute("aria-label", video.title);
    video.muted = true;
    video.defaultMuted = true;
    video.autoplay = true;
    video.loop = true;
    video.controls = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.preload = "metadata";
    video.style.cssText = "display:block;width:100%;height:100%;object-fit:contain";
    frame.appendChild(video);
    return true;
  }
  const embed = exerciseVideoEmbedURL(name);
  if (!embed) return false;
  const iframe = document.createElement("iframe");
  iframe.src = embed;
  iframe.title = name + " — demo";
  iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
  iframe.setAttribute("allowfullscreen", "");
  iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  frame.appendChild(iframe);
  return true;
}
function exerciseStopDemo(frame) {
  if (!frame) return;
  // Removing source and element stops local playback and network activity.
  for (const video of frame.querySelectorAll("video")) {
    video.removeAttribute("autoplay");
    video.removeAttribute("src");
  }
  frame.innerHTML = "";
}
if (typeof document !== "undefined") {
  document.addEventListener("toggle", event => {
    const box = event.target;
    if (!box?.matches?.("details.inline-demo")) return;
    const frame = box.querySelector(".inline-demo-frame");
    if (!frame) return;
    if (!box.open) { exerciseStopDemo(frame); return; }
    exerciseMountDemo(frame, box.dataset.inlineDemo);
  }, true);
}

// ---- The in-app pop-up player ---------------------------------------------
function exerciseVideoClose() {
  const dialog = document.getElementById("demo-player");
  if (!dialog) return;
  const frame = dialog.querySelector(".demo-player-frame");
  exerciseStopDemo(frame);
  if (typeof cgaModalClose === "function") cgaModalClose(dialog, { restoreFocus: false });
  else {
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    dialog.removeAttribute("open");
    dialog.hidden = true;
  }
  const back = exerciseVideoClose.returnFocus;
  exerciseVideoClose.returnFocus = null;
  if (back && document.contains(back) && typeof back.focus === "function") {
    try { back.focus({ preventScroll: true }); } catch { back.focus(); }
  }
}

function exerciseVideoOpen(name, trigger) {
  // An unknown name opens a local error, never a search results page.
  let dialog = document.getElementById("demo-player");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "demo-player";
    dialog.className = "demo-player cga-modal";
    dialog.setAttribute("aria-labelledby", "demo-player-title");
    dialog.setAttribute("aria-modal", "true");
    dialog.tabIndex = -1;
    // Shared modal shell (Issue #255): fixed header + X, independently
    // scrollable body and a fixed Got it footer with safe-area spacing.
    dialog.innerHTML = `<div class="cga-modal-shell">` +
      `<div class="cga-modal-head demo-player-head"><h2 id="demo-player-title"></h2>` +
      `<button type="button" class="cga-modal-x demo-player-close" data-demo-close data-cga-modal-close aria-label="Close the demo"><span aria-hidden="true">✕</span></button></div>` +
      `<div class="cga-modal-body demo-player-body"><p class="demo-player-cue" hidden></p><div class="demo-player-frame"></div></div>` +
      `<div class="cga-modal-foot"><button type="button" class="button primary cga-modal-gotit" data-demo-close data-cga-modal-close>Got it</button></div>` +
      `</div>`;
    if (typeof cgaModalSetup === "function") cgaModalSetup(dialog, { onDismiss: exerciseVideoClose });
    else {
      dialog.addEventListener("click", event => {
        if (event.target === dialog || event.target.closest("[data-demo-close]")) exerciseVideoClose();
      });
      dialog.addEventListener("cancel", event => { event.preventDefault(); exerciseVideoClose(); });
    }
    document.body.appendChild(dialog);
  }
  dialog.querySelector("#demo-player-title").textContent = name;
  const cue = dialog.querySelector(".demo-player-cue");
  cue.textContent = exerciseTechniqueCue(name);
  cue.hidden = !cue.textContent;
  const frame = dialog.querySelector(".demo-player-frame");
  exerciseStopDemo(frame);
  if (!exerciseMountDemo(frame, name)) {
    frame.textContent = "A verified demonstration is not available for this exercise yet.";
  }
  exerciseVideoClose.returnFocus = trigger || null;
  dialog.hidden = false;
  if (typeof cgaModalOpen === "function") cgaModalOpen(dialog, { returnFocus: trigger || null, onDismiss: exerciseVideoClose });
  else {
    if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute("open", "");
    dialog.querySelector("[data-demo-close]")?.focus();
  }
  return true;
}

// One delegated listener covers every demo link the app ever renders.
if (typeof document !== "undefined") {
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[data-exercise-video]");
    if (!link || event.defaultPrevented) return;
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (exerciseVideoOpen(link.dataset.exerciseVideo, link)) event.preventDefault();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.getElementById("demo-player")?.hasAttribute("open")) exerciseVideoClose();
  });
}
