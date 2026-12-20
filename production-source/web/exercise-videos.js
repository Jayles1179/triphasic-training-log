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
const cgaDemoPlaceholders = new Set();
const brandedDemoBlocklist = ["96zJo3nlmHI","4wNNCQj2mV4","BDA3DERQKFk","-cdph8hv0O0"];

// Dec 18: first-party static photo sheets take precedence. Exact names only.
const cgaPhotoDemonstrations = Object.freeze({
  "Dumbbell split squat": {slug:"db-split-squat", left:"Start", right:"Lower", cue:"Keep both feet in place; lower the rear knee toward the floor, then stand. Drive through the front foot.", alt:"Athlete in a stationary split stance with two dumbbells at her sides, then lowering her rear knee toward the floor."},
  "Bodyweight squat jump": {slug:"squat-jump", left:"Load", right:"Jump", cue:"Land softly, reset, repeat.", alt:"Athlete in a loaded bodyweight squat, then airborne in a vertical jump."},
  "Countermovement jump": {slug:"countermovement-jump", left:"Quick dip", right:"Jump", cue:"Dip quickly, jump tall, land softly and reset.", alt:"Athlete makes a shallow dip with arms back, then jumps vertically."},
  "Practice countermovement jump": {slug:"countermovement-jump", left:"Quick dip", right:"Jump", cue:"Easy efforts. Land softly and reset between jumps.", alt:"Athlete makes a shallow dip with arms back, then jumps vertically."},
  "Low pogos": {slug:"low-pogos", left:"Stand tall", right:"Small bounce", cue:"Keep the hops low and spring gently from your ankles.", alt:"Athlete stands upright, then makes a small airborne ankle-driven bounce."},
  "Practice low pogos": {slug:"low-pogos", left:"Stand tall", right:"Small bounce", cue:"Keep the hops low, knees soft and torso tall.", alt:"Athlete stands upright, then makes a small airborne ankle-driven bounce."},
  "Practice DB squat jump": {slug:"db-squat-jump", left:"Load", right:"Jump", cue:"Keep the weights steady at your sides, land quietly and reset.", alt:"Athlete holds a dumbbell in each hand while loading into a squat and jumping vertically."},
  "Light DB squat jump": {slug:"db-squat-jump", left:"Load", right:"Jump", cue:"Keep the weights steady at your sides, land quietly and reset.", alt:"Athlete holds a dumbbell in each hand while loading into a squat and jumping vertically."}
});
function exercisePhotoFor(name) {
  return Object.hasOwn(cgaPhotoDemonstrations,name) ? cgaPhotoDemonstrations[name] : null;
}
function exercisePhotoGuideHTML(name, interactive = true) {
  const p = exercisePhotoFor(name);
  if (!p) return "";
  const safe = exerciseVideoEscape(name);
  const picture = `<img class="cga-photo-image" src="/cga-photo-${p.slug}.webp" width="960" height="640" loading="lazy" decoding="async" alt="${exerciseVideoEscape(p.alt)}"><span class="cga-photo-labels"><span>${exerciseVideoEscape(p.left)}</span><span>${exerciseVideoEscape(p.right)}</span></span>`;
  return `<figure class="cga-photo-guide" data-photo-exercise="${safe}">${interactive ? `<a class="cga-photo-enlarge" ${exerciseVideoAttrs(name)} aria-label="Enlarge the ${safe} demonstration">${picture}</a>` : picture}<figcaption>${exerciseVideoEscape(p.cue)}</figcaption></figure>`;
}
function exerciseVideoPin(name) {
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
  if (!pin || pin.kind === "local" || pin.kind === "photo") return null;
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
  return `<div class="howto${compact ? " compact" : ""}"><a class="howto-video" ${exerciseVideoAttrs(name)} aria-label="View how to do ${safe}"><span aria-hidden="true">${exercisePhotoFor(name) ? "▧" : "▶"}</span> ${exercisePhotoFor(name) ? "View poses" : "Watch how"}</a></div>`;
}

// Inline demo for the active exercise card: an expandable 16:9 player
// that mounts the pinned exercise-specific video in place (no modal,
// no new tab). The iframe is created only when opened, so a workout
// page never loads dozens of players at once.
function exerciseInlineDemoHTML(name) {
  if (exerciseVideoNotAnExercise.has(name)) return "";
  const pin = exerciseVideoPin(name);
  const safe = exerciseVideoEscape(name);
  if (pin?.kind === "photo") return exercisePhotoGuideHTML(name);
  if (!pin) return `<div class="inline-demo cga-demo-placeholder" data-demo-placeholder="${safe}"><span class="cga-demo-brand">CGA ATHLETICS</span><span class="cga-demo-name">${safe}</span><span class="cga-demo-note">Demonstration coming soon — follow the technique below.</span></div>`;
  // CGA-branded demo area: no third-party thumbnail, logo or watermark is
  // shown on the CGA surface; the pinned video plays inline on tap.
  return `<details class="inline-demo" data-inline-demo="${safe}"><summary aria-label="Watch the ${safe} demo inline"><span class="inline-demo-poster cga-demo-art" aria-hidden="true"><span class="cga-demo-brand">CGA ATHLETICS</span><span class="cga-demo-name">${safe}</span></span><span class="inline-demo-play" aria-hidden="true">▶</span><span class="inline-demo-label">View demonstration</span><small class="cga-demo-origin">${pin.kind === "local" ? "Original CGA video" : "External video · plays here"}</small></summary><div class="inline-demo-frame"></div></details>`;
}
function exerciseTechniqueCue(name) {
  return exerciseVideoVariantCues[name] || "";
}
// One player factory is used by both inline cards and the exercise-name modal.
function exerciseMountDemo(frame, name) {
  const pin = exerciseVideoPin(name);
  if (!pin || frame.querySelector("iframe,video,.cga-photo-guide")) return false;
  if (pin.kind === "photo") { frame.innerHTML = exercisePhotoGuideHTML(name,false); return true; }
  if (pin.kind === "local") {
    const video = document.createElement("video");
    video.src = exerciseVideoURL(name);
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
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  dialog.removeAttribute("open");
  dialog.hidden = true;
  const back = exerciseVideoClose.returnFocus;
  exerciseVideoClose.returnFocus = null;
  if (back && document.contains(back)) back.focus();
}

function exerciseVideoOpen(name, trigger) {
  // An unknown name opens a local error, never a search results page.
  let dialog = document.getElementById("demo-player");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "demo-player";
    dialog.className = "demo-player";
    dialog.setAttribute("aria-labelledby", "demo-player-title");
    dialog.innerHTML = `<div class="demo-player-head"><h2 id="demo-player-title"></h2>` +
      `<button type="button" class="button demo-player-close" data-demo-close aria-label="Close the demo">Close</button></div>` +
      `<p class="demo-player-cue" hidden></p><div class="demo-player-frame"></div>`;
    dialog.addEventListener("click", event => {
      if (event.target === dialog || event.target.closest("[data-demo-close]")) exerciseVideoClose();
    });
    dialog.addEventListener("cancel", event => { event.preventDefault(); exerciseVideoClose(); });
    document.body.appendChild(dialog);
  }
  dialog.querySelector("#demo-player-title").textContent = name;
  const cue = dialog.querySelector(".demo-player-cue");
  cue.textContent = exerciseVideoVariantCues[name] || "";
  cue.hidden = !cue.textContent;
  const frame = dialog.querySelector(".demo-player-frame");
  exerciseStopDemo(frame);
  if (!exerciseMountDemo(frame, name)) {
    frame.textContent = "A verified demonstration is not available for this exercise yet.";
  }
  exerciseVideoClose.returnFocus = trigger || null;
  dialog.hidden = false;
  if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
  else dialog.setAttribute("open", "");
  dialog.querySelector("[data-demo-close]").focus();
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
