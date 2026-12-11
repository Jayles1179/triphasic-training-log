const cgaMovementDiagrams = (function diagramLibrary(){
 // Each profile explicitly assigns an authored exercise to a movement sequence.
 // Anatomical silhouette illustrations; coordinates: shoulder, hip, near elbow, near hand, near knee, near ankle,
 // far elbow, far hand, far knee, far ankle. Front/side views are schematic.
 const P={
 supportedSplitStand:[88,44,86,78,94,61,94,77,107,105,123,132,110,55,137,55,66,105,50,132],
 supportedSplitLow:[88,66,86,99,95,82,95,99,117,99,123,132,109,63,137,55,61,126,50,132],
 supportedSplitShallow:[88,54,86,87,94,72,94,88,111,104,123,132,110,60,137,55,65,112,50,132],
 supportedLungeStand:[98,44,97,78,104,61,104,77,113,104,123,132,115,55,137,55,104,103,113,132],
 supportedStepSetup:[78,45,76,79,82,62,82,78,79,105,78,132,108,69,137,69,101,99,119,114],
 supportedStepTop:[110,27,110,61,116,44,116,60,115,87,119,114,125,48,137,69,106,86,109,114],
 lowStepSetup:[78,45,76,79,83,62,83,78,79,105,78,132,71,61,71,77,101,99,119,114],
 lowStepTop:[110,27,110,61,116,44,116,60,115,87,119,114,105,44,105,60,106,86,109,114],
 kickStand:[80,44,80,78,85,62,85,78,83,105,86,132,74,61,74,77,69,105,65,132],
 kickHingeShallow:[98,52,71,76,99,75,98,99,81,103,86,132,90,75,89,99,68,104,65,132],
 kickHingeFull:[110,65,65,80,108,90,104,115,80,105,86,132,101,90,97,113,65,106,65,132],
 supportedHingeStand:[95,43,91,78,98,62,98,80,91,105,90,132,116,56,137,64,78,98,76,112],
 supportedHingeLow:[106,65,63,79,105,91,102,116,83,105,90,132,123,66,137,64,37,84,9,89],
 staggeredBridgeDown:[48,122,94,122,73,129,98,132,111,98,123,132,66,129,91,132,126,98,149,132],
 staggeredBridgeUp:[48,122,92,91,73,129,98,132,108,94,123,132,66,129,91,132,125,91,149,132],
 singleBridgeStart:[48,122,94,122,73,129,98,132,118,94,135,132,66,129,91,132,89,77,115,71],
 singleBridgeShort:[48,122,92,109,73,129,98,132,115,93,135,132,66,129,91,132,87,67,113,62],
 supportedHipStand:[96,44,93,78,116,54,137,54,94,104,94,132,113,59,137,60,86,104,85,132],
 supportedHipReach:[96,44,93,78,116,54,137,54,94,104,94,132,113,59,137,60,66,99,47,118],
 highInclinePress:[57,33,87,72,47,54,35,75,104,103,130,132,54,57,46,75,110,103,137,132],
 highInclineLower:[49,58,83,84,50,78,35,75,106,107,130,132,56,80,46,75,112,107,137,132],
 counterPress:[51,50,87,84,43,72,35,94,108,110,130,132,52,73,46,94,115,110,137,132],
 counterLower:[48,77,87,96,49,97,35,94,110,114,130,132,57,99,46,94,116,114,137,132],
 proneTopW:[80,36,80,83,115,53,119,30,89,108,89,135,45,53,41,30,71,108,71,135],
 proneTopT:[80,36,80,83,113,36,139,36,89,108,89,135,47,36,21,36,71,108,71,135],
 proneTopY:[80,36,80,83,105,19,124,0,89,108,89,135,55,19,36,0,71,108,71,135],
 proneTopSingleW:[80,36,80,83,115,53,119,30,89,108,89,135,63,64,58,84,71,108,71,135],
 scapulaReach:[86,44,80,78,109,54,134,55,82,104,82,132,106,58,131,58,74,104,74,132],
 scapulaSet:[80,44,80,78,104,54,129,55,82,104,82,132,101,58,126,58,74,104,74,132],
 benchOneRowOut:[105,58,63,96,110,82,114,108,56,111,42,132,98,79,91,77,66,113,56,132],
 benchOneRowIn:[105,58,63,96,78,77,94,91,56,111,42,132,98,79,91,77,66,113,56,132],
 neutralPressBottom:[51,79,97,82,53,98,55,72,117,100,124,132,68,92,70,68,109,100,116,132],
 neutralPressTop:[51,79,97,82,54,53,57,28,117,100,124,132,68,52,72,27,109,100,116,132],
 bikePedalDown:[94,52,64,78,111,62,131,61,89,93,88,122,107,62,127,62,96,84,105,96],
 bikePedalUp:[94,52,64,78,111,62,131,61,96,84,105,96,107,62,127,62,89,93,88,122],
 rowSeatCatch:[103,64,75,105,122,73,142,81,108,82,124,114,118,76,139,84,103,85,121,114],
 rowSeatDrive:[69,69,57,105,94,74,120,79,91,102,124,114,90,77,116,82,86,104,121,114],
 rowSeatFinish:[40,67,55,105,22,84,54,83,88,107,124,114,17,87,50,86,85,109,121,114],
 rowSeatRecover:[59,67,55,105,83,74,107,79,88,107,124,114,80,77,103,83,85,109,121,114],
 stand:[80,44,80,78,86,61,87,77,82,104,82,132,73,61,73,77,74,104,74,132],
 rack:[80,44,80,78,100,62,88,43,82,104,82,132,62,62,72,43,74,104,74,132],
 overhead:[80,44,80,78,86,26,86,8,82,104,82,132,74,26,74,8,74,104,74,132],
 singleOH:[80,44,80,78,87,26,87,8,82,104,82,132,73,61,73,77,74,104,74,132],
 singleRack:[80,44,80,78,100,62,88,43,82,104,82,132,73,61,73,77,74,104,74,132],
 hinge:[108,65,61,79,111,88,115,108,78,105,82,132,101,87,105,108,70,104,74,132],
 hingeLow:[108,80,62,86,112,104,113,129,80,107,82,132,102,104,103,129,72,107,74,132],
 singleHinge:[108,69,66,84,108,91,109,114,77,106,78,132,98,89,101,112,37,87,9,94],
 kickHinge:[108,68,64,82,108,91,109,114,81,105,82,132,98,90,101,113,55,105,41,132],
 squat:[84,76,65,106,102,91,89,72,101,113,82,132,69,90,75,72,92,112,73,132],
 squatHands:[84,76,65,106,104,83,119,86,101,113,82,132,91,87,105,91,92,112,73,132],
 quarter:[80,57,75,91,100,72,89,56,93,109,82,132,62,72,70,56,85,109,74,132],
 dip:[80,57,75,91,100,72,89,56,93,109,82,132,62,72,70,56,85,109,74,132],
 pullHigh:[80,36,80,70,107,49,93,65,82,102,88,128,54,49,67,65,74,102,79,128],
 swing:[80,44,80,78,108,47,132,47,82,104,82,132,103,51,128,51,74,104,74,132],
 backswing:[108,65,61,79,89,94,53,109,78,105,82,132,86,97,48,112,70,104,74,132],
 deadliftLow:[102,77,62,99,106,104,110,129,95,111,82,132,96,104,101,129,87,111,74,132],
 splitStand:[80,44,80,78,86,61,87,77,104,105,120,132,73,61,73,77,56,104,39,132],
 splitLow:[80,67,77,101,86,84,87,100,117,101,120,132,73,84,73,100,50,129,39,132],
 lateralStand:[80,44,80,78,86,61,87,77,104,105,125,132,73,61,73,77,56,104,35,132],
 lateralLow:[103,60,99,94,109,77,110,93,125,108,125,132,96,77,97,93,57,111,35,132],
 lateralReach:[105,60,99,94,123,73,145,75,125,108,125,132,91,77,85,96,57,111,35,132],
 stepStart:[70,44,70,78,76,61,77,77,72,104,72,132,63,61,63,77,103,92,123,96],
 stepEnd:[123,8,123,42,129,25,130,41,124,69,124,96,116,25,116,41,116,69,116,96],
 marchA:[80,44,80,78,102,58,116,43,111,81,110,105,60,68,54,84,74,104,74,132],
 marchB:[80,44,80,78,60,58,46,43,82,104,82,132,102,68,108,84,53,81,53,105],
 walkA:[80,44,80,78,62,62,49,70,103,104,118,132,99,58,112,45,57,104,43,132],
 walkB:[80,44,80,78,99,58,112,45,57,104,43,132,62,62,49,70,103,104,118,132],
 runA:[85,43,80,77,111,57,118,42,109,78,119,106,62,65,48,78,53,94,29,80],
 runB:[85,43,80,77,62,65,48,78,53,94,29,80,111,57,118,42,109,78,119,106],
 hop:[80,30,80,64,90,47,95,62,82,92,88,118,70,47,65,62,74,92,80,118],
 calf:[80,38,80,72,86,55,87,71,82,100,87,126,73,55,73,71,74,100,79,126],
 ankleA:[80,44,80,78,101,56,119,56,105,102,111,132,74,61,74,78,53,103,37,132],
 ankleB:[88,44,88,78,108,56,119,56,119,103,111,132,82,61,82,78,60,104,37,132],
 kneel:[80,55,80,89,86,72,87,88,115,89,115,132,73,72,73,88,70,131,42,132],
 kneelRack:[80,55,80,89,100,71,88,54,115,89,115,132,73,72,73,88,70,131,42,132],
 kneelOH:[80,55,80,89,86,36,86,18,115,89,115,132,73,72,73,88,70,131,42,132],
 kneelReach:[80,55,80,89,104,62,129,62,115,89,115,132,101,67,126,67,70,131,42,132],
 kneelRotate:[80,55,80,89,55,63,29,63,115,89,115,132,100,62,126,62,70,131,42,132],
 kneelLow:[80,55,80,89,92,83,119,96,115,89,115,132,88,87,114,100,70,131,42,132],
 kneelHigh:[80,55,80,89,63,38,40,20,115,89,115,132,60,43,37,25,70,131,42,132],
 tallKneel:[80,55,80,89,86,72,87,88,82,131,49,132,73,72,73,88,74,131,41,132],
 tallKneelHigh:[80,55,80,89,88,35,90,17,82,131,49,132,72,35,70,17,74,131,41,132],
 tallKneelLow:[94,74,80,89,103,94,110,119,82,131,49,132,93,94,100,119,74,131,41,132],
 pressOut:[80,44,80,78,107,50,135,50,82,104,82,132,101,55,129,55,74,104,74,132],
 pressIn:[80,44,80,78,96,63,91,49,82,104,82,132,90,63,85,49,74,104,74,132],
 rowOut:[80,44,80,78,107,50,135,50,82,104,82,132,101,55,129,55,74,104,74,132],
 rowIn:[80,44,80,78,63,60,91,50,82,104,82,132,57,64,85,54,74,104,74,132],
 rowHingeOut:[104,60,64,91,108,83,112,108,79,110,82,132,100,83,104,108,71,110,74,132],
 rowHingeIn:[104,60,64,91,78,77,93,91,79,110,82,132,70,78,85,93,71,110,74,132],
 benchRowOut:[105,58,63,96,110,82,114,108,56,111,42,132,102,83,106,109,66,113,56,132],
 benchRowIn:[105,58,63,96,78,77,94,91,56,111,42,132,70,78,86,93,66,113,56,132],
 pulldownUp:[80,49,80,83,88,25,90,8,107,83,107,132,72,25,70,8,99,83,99,132],
 pulldownDown:[80,49,80,83,103,70,90,43,107,83,107,132,57,70,70,43,99,83,99,132],
 hang:[80,54,80,89,86,33,86,12,81,113,81,138,74,33,74,12,73,113,73,138],
 pullUp:[80,26,80,61,107,46,86,12,81,90,81,116,53,46,74,12,73,90,73,116],
 hangKnee:[80,54,80,89,86,33,86,12,108,89,108,115,74,33,74,12,100,89,100,115],
 plank:[43,82,91,99,43,105,43,132,115,115,137,132,50,105,50,132,109,115,130,132],
 pushLow:[43,112,91,113,25,118,43,132,115,122,137,132,32,118,50,132,109,122,130,132],
 inclinePlank:[43,58,91,84,43,81,43,105,115,108,137,132,50,81,50,105,109,108,130,132],
 inclineLow:[55,84,91,91,34,94,43,105,115,111,137,132,41,94,50,105,109,111,130,132],
 wallStand:[80,44,73,78,108,48,136,48,68,105,55,132,103,53,131,53,60,105,47,132],
 wallLean:[104,46,87,78,117,66,136,48,70,105,55,132,112,66,131,53,62,105,47,132],
 pike:[52,80,94,42,42,104,36,132,110,88,127,132,49,104,43,132,104,88,121,132],
 pikeLow:[48,107,94,42,24,117,36,132,110,88,127,132,31,117,43,132,104,88,121,132],
 quadruped:[49,72,99,72,49,102,49,132,99,132,132,132,57,102,57,132,107,132,140,132],
 birdDog:[49,72,99,72,25,72,3,72,124,72,148,72,57,102,57,132,107,132,140,132],
 quadReach:[49,72,99,72,24,72,3,72,99,132,132,132,57,102,57,132,107,132,140,132],
 quadUnder:[49,76,99,72,69,101,94,113,99,132,132,132,57,102,57,132,107,132,140,132],
 bear:[49,77,99,77,49,102,49,132,99,116,132,132,57,102,57,132,107,116,140,132],
 bearStep:[49,77,99,77,36,101,24,132,82,112,111,132,65,102,70,132,107,116,140,132],
 supine:[48,116,95,116,48,95,48,74,95,82,121,82,56,95,56,74,103,82,129,82],
 deadbug:[48,116,95,116,22,103,3,91,119,105,148,111,56,95,56,74,103,82,129,82],
 heelTap:[48,116,95,116,48,95,48,74,117,88,134,132,56,95,56,74,103,82,129,82],
 bridgeDown:[48,122,94,122,73,129,98,132,118,94,135,132,66,129,91,132,111,94,128,132],
 bridgeUp:[48,122,89,88,73,129,98,132,118,86,135,132,66,129,91,132,111,86,128,132],
 bridgeSingle:[48,122,89,88,73,129,98,132,118,86,135,132,66,129,91,132,109,65,134,48],
 bridgeWalk:[48,122,89,88,73,129,98,132,123,108,151,132,66,129,91,132,115,104,143,132],
 sideStaggered:[44,96,88,110,44,130,67,130,115,119,143,130,44,65,44,43,109,119,131,130],
 seatedToe:[80,44,80,78,86,61,87,77,110,80,110,132,73,61,73,77,102,80,102,132],
 sidePlank:[44,96,88,110,44,130,67,130,115,119,143,130,44,65,44,43,112,116,141,126],
 sideBent:[44,94,86,110,44,130,67,130,112,130,91,130,44,65,44,43,108,126,87,126],
 sideUnder:[46,99,88,110,44,130,67,130,115,119,143,130,70,113,91,126,112,116,141,126],
 sideBentUnder:[46,97,86,110,44,130,67,130,112,130,91,130,70,113,90,125,108,126,87,126],
 sideElevated:[44,72,87,95,44,104,64,104,115,113,143,130,44,43,44,18,112,109,141,126],
 sideLie:[43,120,91,120,58,129,75,132,118,120,145,120,43,96,64,110,112,126,139,126],
 sideLift:[43,120,91,120,58,129,75,132,116,94,140,68,43,96,64,110,112,126,139,126],
 prone:[43,122,91,122,62,129,80,132,118,122,145,122,55,126,73,132,112,127,139,127],
 proneCurl:[43,122,91,122,62,129,80,132,118,122,118,93,55,126,73,132,112,127,112,98],
 proneHip:[43,122,91,122,62,129,80,132,116,111,144,100,55,126,73,132,112,127,139,127],
 proneT:[43,122,91,122,43,97,43,73,118,122,145,122,43,130,43,141,112,127,139,127],
 proneY:[43,122,91,122,25,101,5,80,118,122,145,122,24,128,5,137,112,127,139,127],
 proneW:[43,122,91,122,64,96,43,78,118,122,145,122,58,132,40,142,112,127,139,127],
 seated:[80,44,80,78,86,61,87,77,110,80,110,132,73,61,73,77,102,80,102,132],
 seatMarch:[80,44,80,78,86,61,87,77,110,61,110,107,73,61,73,77,102,80,102,132],
 seatRack:[80,44,80,78,100,62,88,43,110,80,110,132,73,61,73,77,102,80,102,132],
 seatOH:[80,44,80,78,86,26,86,8,110,80,110,132,73,61,73,77,102,80,102,132],
 seatPressIn:[80,44,80,78,96,63,91,49,110,80,110,132,90,63,85,49,102,80,102,132],
 seatPressOut:[80,44,80,78,107,50,135,50,110,80,110,132,101,55,129,55,102,80,102,132],
 benchPressIn:[48,78,95,82,49,103,49,76,117,99,124,132,55,103,55,76,109,99,116,132],
 benchPressOut:[48,78,95,82,49,55,49,30,117,99,124,132,55,55,55,30,109,99,116,132],
 lowReach:[80,44,80,78,94,73,119,91,82,104,82,132,88,77,113,95,74,104,74,132],
 highReach:[80,44,80,78,63,26,40,10,82,104,82,132,57,31,34,15,74,104,74,132],
 rotateA:[80,44,80,78,105,50,130,52,82,104,82,132,100,57,125,59,74,104,74,132],
 rotateB:[80,44,80,78,55,50,30,52,82,104,82,132,60,57,35,59,74,104,74,132],
 frontStand:[80,44,80,78,60,61,60,78,68,106,65,132,100,61,100,78,92,106,95,132],
 abduction:[80,44,80,78,60,61,60,78,68,106,65,132,100,61,100,78,116,103,137,124],
 hipExtension:[80,44,80,78,105,57,124,57,82,104,82,132,73,61,73,77,50,98,24,119],
 singleStand:[80,44,80,78,86,61,87,77,82,104,82,132,73,61,73,77,61,95,63,110],
 dipTop:[80,39,80,73,82,65,82,91,80,100,85,127,73,65,73,91,74,100,79,127],
 dipBottom:[84,66,84,100,64,79,82,91,89,117,71,127,58,79,74,91,81,117,63,127],
 latRaise:[80,44,80,78,110,46,139,48,82,104,82,132,50,46,21,48,74,104,74,132],
 bandAbduct:[80,44,80,78,60,61,60,78,68,106,65,132,100,61,100,78,115,103,137,124],
 bikeA:[90,52,66,78,111,66,130,66,91,94,86,121,103,69,125,69,61,97,55,111],
 bikeB:[90,52,66,78,111,66,130,66,61,97,55,111,103,69,125,69,91,94,86,121],
 rowerCatch:[95,60,66,85,111,67,133,71,100,85,120,118,105,71,128,75,94,89,115,118],
 rowerFinish:[51,51,65,85,28,70,57,70,94,102,120,118,34,74,62,74,89,105,115,118],
 hipSwitchA:[80,48,80,107,58,74,36,107,110,105,110,132,101,74,124,107,50,105,50,132],
 hipSwitchB:[80,48,80,107,58,74,36,107,106,129,133,129,101,74,124,107,54,129,27,129],
 toeStand:[80,44,80,78,86,61,87,77,82,104,82,132,73,61,73,77,74,104,74,132],
 toeUp:[80,44,80,78,86,61,87,77,82,104,82,132,73,61,73,77,74,104,74,132],
 rollStart:[80,55,80,89,105,73,123,84,82,131,49,132,98,77,116,87,74,131,41,132],
 rollEnd:[111,81,79,95,128,87,145,96,82,131,49,132,121,91,138,99,74,131,41,132]
 };
 Object.assign(P,{"boxSit":[94,72,63,103,111,81,124,83,101,105,104,132,105,85,119,87,94,105,97,132],"chairStand":[101,66,76,97,118,79,132,83,107,112,104,132,112,82,128,86,100,112,97,132],"standingLunge":[80,44,80,78,86,61,87,77,82,104,82,132,73,61,73,77,74,104,74,132],"reverseLunge":[82,67,78,101,89,85,89,101,108,101,108,132,74,85,73,101,48,128,26,123],"dbDip":[81,55,79,89,100,72,88,54,89,109,82,132,62,72,72,54,81,109,74,132],"highPush":[43,82,91,99,43,105,43,132,115,115,137,132,50,105,50,132,109,115,130,132],"bandCrunchUp":[73,54,73,88,94,67,79,53,73,131,44,132,85,67,70,53,67,129,38,130],"bandCrunchDown":[106,98,73,89,121,111,106,99,73,131,44,132,115,115,99,100,67,129,38,130],"facePullStart":[70,44,70,78,98,43,125,43,72,104,72,132,94,48,121,48,64,104,64,132],"facePullEnd":[70,44,70,78,53,50,77,39,72,104,72,132,87,53,69,35,64,104,64,132],"bandThruHinge":[108,65,61,79,88,83,70,101,78,105,82,132,82,83,65,101,70,104,74,132],"bandThruTall":[80,44,80,78,86,61,85,83,82,104,82,132,74,61,78,83,74,104,74,132],"bandDownStart":[79,44,79,78,84,68,109,65,81,104,81,132,76,68,101,65,73,104,73,132],"bandDownEnd":[79,44,79,78,84,68,87,94,81,104,81,132,76,68,79,94,73,104,73,132],"blockPullLow":[103,68,62,96,105,89,105,109,96,111,82,132,98,89,98,109,88,111,74,132],"blockPullTop":[80,44,80,78,86,61,86,91,82,104,82,132,74,61,74,91,74,104,74,132],"assistedHang":[80,44,80,79,86,27,86,10,87,105,87,132,74,27,74,10,77,105,77,132],"assistedTop":[80,17,80,52,107,38,86,10,87,78,87,105,53,38,74,10,77,78,77,105]});
 const catalog=Object.create(null);
 const add=(names,poses,labels,cues,gear="")=>{for(const name of names.split("|")){if(catalog[name.toLowerCase()])throw Error("Duplicate demo "+name);catalog[name.toLowerCase()]={name,poses:poses.split(" "),labels:labels.split("|"),cues:cues.split("|"),gear}}};
 add("Dumbbell hang clean","hinge pullHigh quarter rack","Mid-thigh hinge|Triple extension|Quarter-squat catch|Stand","Hinge to mid-thigh with dumbbells close and back neutral.|Drive hips, knees and ankles tall before pulling elbows high.|Rotate elbows under, catch in a quarter squat and stand.","db");
 add("Tall clean drill","stand pullHigh quarter rack","Tall start|Shrug and pull|Pull under|Stand","Start tall with light implement and soft knees.|Shrug and pull under quickly; avoid a deep dip or hip swing.|Receive in a stable quarter squat and reset.","bar");
 add("Double dumbbell front squat","rack squat rack","Front rack|Squat|Stand","Hold a dumbbell at each shoulder.|Sit between hips with heels grounded and knees tracking toes.|Drive through the whole foot to stand.","db");
 add("Safety squat bar squat","rack squat rack","Set the padded yoke|Squat|Stand","Set the safety bar on upper back and hold its handles.|Brace and descend between hips; use rack safeties.|Drive through the whole foot to stand.","ssb");
 add("Squat to pins","rack squat rack","Brace|Dead stop on pins|Stand","Set both rack pins to the prescribed depth.|Lower the bar to the pins under control and settle briefly.|Rebrace and drive up without bouncing.","pins");
 add("Dumbbell split squat|Bodyweight split squat|Split squat","splitStand splitLow splitStand","Split stance|Lower straight down|Rise","Plant both feet in a split stance; use support if prescribed.|Bend both knees to a comfortable depth; keep front foot planted.|Drive through the front foot; feet stay in place.");
 add("Goblet reverse lunge","stand splitLow stand","Stand|Step back and lower|Return","Stand tall, holding a goblet load or support as prescribed.|Step backward and lower both knees under control.|Push through front foot and bring rear foot forward.");
 add("Dumbbell lateral lunge|Goblet lateral lunge|Supported lateral lunge|Supported lateral weight shift","frontStand lateralLow frontStand","Center|Shift hips sideways|Return","Start with feet apart or step sideways as prescribed.|Shift hips back over the working leg; keep opposite leg long.|Push through the working foot to return; use support where prescribed.");
 add("Dumbbell lateral step-up|Low alternating step taps|Supported toe tap","stepStart stepEnd stepStart","Place foot on low step|Step or tap|Return","Use a stable low step; stand beside it for lateral work.|For step-ups drive through the whole planted foot; for taps touch lightly without stepping fully up.|Return under control; use support if needed.","step");
 add("Supported split squat","supportedSplitStand supportedSplitLow supportedSplitStand","Set split stance|Lower with support|Rise","Use a fixed rail for balance.|Lower through both knees with the front foot planted.|Press through the front foot to stand.","support");
 add("Shallow supported split squat","supportedSplitStand supportedSplitShallow supportedSplitStand","Set split stance|Shallow dip|Rise","Use a fixed rail for balance.|Bend both knees only a few inches.|Keep your front foot down as you rise.","support");
 add("Supported reverse lunge","supportedLungeStand supportedSplitLow supportedLungeStand","Hold rail|Step back and lower|Return","Use one hand lightly on a fixed rail.|Step back with one foot and bend both knees.|Push through the front foot to return.","support");
 add("Supported low step-up","supportedStepSetup supportedStepTop supportedStepSetup","Plant foot and hold rail|Stand on low step|Step down","Place the whole leading foot on a low step and hold the rail.|Drive through the planted foot and stand tall.|Step down slowly.","lowStepSupport");
 add("Low dumbbell step-up","lowStepSetup lowStepTop lowStepSetup","Plant foot on low step|Stand tall|Step down","Hold one dumbbell in each hand and plant the whole leading foot on the low step.|Drive through the planted foot to stand.|Step down under control.","lowStepDb");
 add("Dumbbell deadlift|Kettlebell deadlift","deadliftLow stand deadliftLow","Weights low|Stand tall|Reset","Set feet securely and hinge with knees bent; keep weights close.|Push through feet and extend hips and knees together.|Lower under control and reset each rep.");
 add("Kettlebell Romanian deadlift","stand hingeLow stand","Stand|Hip hinge|Stand","Hold kettlebell close to thighs.|Push hips back with soft knees and neutral spine.|Stop at hamstring tension, then drive hips forward.","kb");
 add("Dumbbell kickstand Romanian deadlift|Kickstand dumbbell RDL","kickStand kickHingeFull kickStand","Rear toes lightly down|Hinge|Return","Place rear toes just behind the front foot.|Keep most of your weight on the front leg and push your hips back.|Stand tall without twisting.","db");
 add("Dumbbell kickstand RDL, shorter range","kickStand kickHingeShallow kickStand","Rear toes lightly down|Short hip hinge|Return","Place rear toes just behind the front foot.|Push hips back a short distance with soft knees.|Stand back up slowly.","db");
 add("Single-leg dumbbell Romanian deadlift|Single-leg balance reach|Supported single-leg balance reach","singleStand singleHinge singleStand","Balance|Hinge and reach|Return","Stand on one leg; use stable support if prescribed.|Hinge as free leg reaches back, keeping hips square.|Return to tall balance slowly.");
 add("Supported single-leg dumbbell RDL","supportedHingeStand supportedHingeLow supportedHingeStand","One weight, hand on rail|Hinge on one leg|Stand tall","Hold a single weight and brace the free hand on fixed support.|Hinge as the free leg reaches back; keep hips square.|Return to standing on the planted leg.","supportedDb");
 add("Dumbbell swing|Kettlebell swing","backswing swing backswing","Hinge|Hip snap to chest height|Hinge","Hinge and guide the weight between thighs.|Snap hips forward and let the weight float to chest height; arms guide it.|Let it return into the next hinge.");
 add("Kettlebell high pull","backswing pullHigh backswing","Hinge|Hip drive and high elbow|Return","Hinge with the bell close.|Drive hips and guide elbow up as bell floats toward shoulder height.|Extend arm and guide bell into the hinge.","kb");
 add("Dumbbell snatch","hingeLow pullHigh singleOH stand","Hinge|Drive and pull|Overhead catch|Reset","Start with one dumbbell close to the body.|Drive hips and knees, then pull the dumbbell up close.|Punch under to a stable overhead finish; lower under control.","oneDb");
 add("Dumbbell thruster","rack squat overhead rack","Front rack|Squat|Drive overhead|Lower","Rack two dumbbells and descend into a squat.|Drive up through legs and continue directly into overhead press.|Lower dumbbells to shoulders with control.","db");
 add("Fast squat to calf raise|Squat to calf raise","stand squatHands calf stand","Start|Squat|Rise onto toes|Reset","Descend into a controlled squat.|Drive upward and rise onto toes without jumping.|Lower heels softly and reset.");
 add("Light DB squat jump|Practice DB squat jump","stand squatHands hop stand","Start|Dip|Jump|Land","Use light dumbbells at sides if prescribed.|Dip briefly and jump vertically with control.|Land softly with knees bent and reset.","db");
 add("Vertical jump and stick|Low vertical jump and stick","stand squatHands hop quarter","Start|Dip|Jump|Stick landing","Dip at hips and knees.|Jump vertically at prescribed height.|Land softly, hold a stable quarter squat, and reset.");
 add("Low pogos|Practice low pogos|Band-assisted vertical jump or pogos","stand calf hop stand","Tall stance|Ankle drive|Short hop|Soft contact","Stay tall and use small ankle-driven contacts.|Keep landings quiet and stop before speed drops.|For band assistance use only a secure, practiced overhead setup.");
 add("Quick low line hops|Small two-foot line hop|Lateral two-foot hop and stick|Small diagonal hop and stick","frontStand hop quarter","Start beside line|Hop across|Land and stabilize","Start with both feet and a small comfortable stance.|Hop over an imaginary line in the prescribed direction.|Land quietly with knees soft; stick the landing when prescribed.");
 add("Lateral bound and stick|Short lateral bound and stick","singleStand lateralReach singleStand","Load one leg|Bound sideways|Stick opposite leg","Load one hip with a soft knee.|Push sideways to the opposite foot, keeping distance modest as prescribed.|Absorb the landing and hold your balance before resetting.");
 add("Diagonal step and stick|Lateral step and stick|Lateral step-overs|Side steps","frontStand lateralStand lateralLow","Start|Step sideways or diagonally|Stabilize","Step in the prescribed direction without jumping.|Keep hips and knees soft and feet under control.|Stabilize or step back as prescribed.");
 add("Snap-down to athletic stance","stand quarter","Tall stance|Athletic stance","Start tall with arms relaxed.|Quickly bend hips and knees into an athletic stance without leaving the floor.|Hold stable feet and reset.");
 add("Bear crawl","bear bearStep bear","Hands and feet|Opposite hand and foot step|Reset","Set hands under shoulders and knees hovering.|Move opposite hand and foot together in small steps.|Keep trunk quiet and hips low.");
 add("Bird dog","quadruped birdDog quadruped","All fours|Opposite arm and leg reach|Return","Start with hands under shoulders and knees under hips.|Reach opposite arm and leg while keeping pelvis level.|Return slowly; alternate sides.");
 add("Quadruped shoulder reach","quadruped quadReach quadruped","All fours|One arm reaches|Return","Brace in all-fours position.|Reach one arm forward without turning the trunk.|Return and alternate.");
 add("Quadruped reach-through","quadruped quadUnder quadReach","All fours|Reach under|Rotate open","Keep hips over knees.|Thread one arm under the opposite side, rotating through upper back.|Return and rotate open gently.");
 add("Dead bug heel tap|Heel tap|Heel tap dead bug","supine heelTap supine","Tabletop|Tap heel|Return","Lie on back with hips and knees bent.|Lower one heel to the floor while keeping ribs down.|Return to tabletop and alternate.");
 add("Stability-ball dead bug","supine deadbug supine","Hold ball between limbs|Opposite reach|Return","Press opposite hand and thigh into the stability ball.|Extend the free arm and leg without arching the back.|Return slowly and switch sides.","ball");
 add("Supine alternating march","supine heelTap supine","Tabletop|Lower one foot|Return","Lie on back with knees bent and ribs down.|Alternate lowering one foot with pelvis steady.|Keep the movement controlled.");
 add("Hamstring walkout|Short-range hamstring walkout","bridgeUp bridgeWalk bridgeUp","Bridge|Walk heels out|Walk back","Lift hips into a bridge and keep pelvis level.|Take small heel steps away; shorten range as prescribed.|Walk heels back without dropping hips.");
 add("Heel-dig bridge|Frog pump","bridgeDown bridgeUp bridgeDown","Set feet|Lift hips|Lower","Lie on back and set feet as prescribed: heels digging, staggered stance, or soles together for frog pump.|Drive hips upward without arching the lower back.|Lower under control; use a small range for frog pumps.");
 add("Staggered glute bridge","staggeredBridgeDown staggeredBridgeUp staggeredBridgeDown","One foot closer|Lift hips with both feet down|Lower","Place one foot nearer your hips than the other.|Press mainly through the nearer heel, leaving both feet down.|Lower with the pelvis level.");
 add("Single-leg bridge, shorter range","singleBridgeStart singleBridgeShort singleBridgeStart","One foot planted|Small hip lift|Lower","Keep the nonworking knee raised throughout.|Lift only a few inches through the planted heel.|Lower the hips without putting the raised foot down.");
 add("Bent-knee side plank","sideBent sideBent","Knee-supported plank|Hold","Set elbow under shoulder and knees bent.|Lift hips into a straight shoulder-to-knee line.|Hold without rolling backward.");
 add("Bent-knee side plank reach-through","sideBent sideBentUnder sideBent","Knee-supported plank|Reach under|Open","Set elbow under shoulder and support on bent knees.|Reach free arm under trunk while maintaining hip height.|Rotate open slowly.");
 add("Side plank with rotation","sidePlank sideUnder sidePlank","Side plank|Reach under|Open","Set elbow under shoulder, legs extended or bent as prescribed.|Reach free arm beneath trunk without losing hip height.|Rotate open under control.");
 add("Side plank with staggered feet","sideStaggered sideStaggered","Staggered feet|Hold","Place top foot slightly in front of bottom foot.|Lift hips into a straight side plank.|Hold trunk steady.");
 add("Elevated side plank","sideElevated sideElevated","Elevated elbow|Hold","Place elbow on a stable bench, feet on floor.|Lift hips into a straight line.|Hold without rolling or sagging.","bench");
 add("Side-lying abduction","sideLie sideLift sideLie","Side-lying start|Lift top leg|Lower","Lie on side with hips stacked.|Lift top leg slowly without rolling pelvis backward.|Lower with control.");
 add("Cable hip abduction","frontStand abduction frontStand","Stand side-on|Move leg outward|Return","Attach low cable to working ankle and hold stable support.|Move leg out to side without leaning or twisting.|Return slowly against cable.","lowCable");
 add("Supported hip extension","supportedHipStand supportedHipReach supportedHipStand","Stand supported|Move leg back|Return","Hold a stable support.|Move one leg backward from hip, keeping ribs and pelvis steady.|Return slowly without arching back.","support");
 add("Prone glute squeeze","prone proneHip prone","Face down|Small leg lift|Lower","Lie face down and brace gently.|Squeeze glute to lift one leg a small amount without arching.|Lower and alternate.");
 add("Prone band hamstring curl","prone proneCurl prone","Face down|Bend knee|Lower","Secure a light band at ankle level.|Bend knee against band while keeping thigh down.|Return slowly through comfortable range.","lowBand");
 add("Prone T raise","proneTopT proneTopT proneTopT","Face down, arms out|Lift both arms slightly|Lower","Lie face down with both arms out in a T.|Lift both arms without shrugging.|Lower slowly.");
 add("Prone Y raise","proneTopY proneTopY proneTopY","Face down, arms in a Y|Lift both arms slightly|Lower","Lie face down with both arms diagonally overhead.|Lift both arms slightly while keeping ribs down.|Lower slowly.");
 add("Prone W raise","proneTopW proneTopW proneTopW","Face down, arms in a W|Lift both arms slightly|Lower","Form a W with bent elbows while lying face down.|Lift both arms slightly without shrugging.|Lower slowly.");
 add("Prone single-arm W raise","proneTopSingleW proneTopSingleW proneTopSingleW","One arm forms half a W|Lift the bent arm only|Lower and switch sides","Lie face down and bend one arm, leaving the other relaxed.|Lift the bent arm slightly and keep your torso still.|Lower and repeat on the other side.");
 add("Prone snow angel","prone proneT proneY prone","Arms by hips|Sweep out|Sweep overhead|Return","Lie face down with arms near hips.|Lift arms slightly and sweep out toward overhead.|Return along the same arc with trunk still.");
 add("Standing scapular retraction","scapulaReach scapulaSet scapulaReach","Reach forward|Glide shoulder blades back|Release","Stand tall with arms extended comfortably at chest height.|Draw shoulder blades back gently while keeping elbows straight.|Release slowly without leaning.");
 add("Band row","rowOut rowIn rowOut","Arms extended|Row to ribs|Return","Anchor band at chest height and step back securely.|Drive elbows toward ribs and keep torso still.|Return with control.","band");
 add("Band pulldown","pulldownUp pulldownDown pulldownUp","Arms overhead|Pull elbows down|Return","Secure band overhead.|Pull elbows down toward ribs without arching.|Control the return.","highBand");
 add("Lat pulldown|Neutral-grip pulldown","pulldownUp pulldownDown pulldownUp","Reach overhead|Pull toward chest|Return","Sit securely under cable and select prescribed grip.|Drive elbows down toward ribs; avoid swinging backward.|Return to a comfortable overhead reach.","highCable");
 add("Assisted pull-up","assistedHang assistedTop assistedHang","Band-assisted hang|Pull up|Lower","Secure a suitable assistance band to the bar and place a foot in its loop; follow the equipment instructions.|Pull elbows down until chin approaches the bar; keep motion controlled.|Lower under control and dismount safely.","assistedBand");
 add("Hanging knee raise","hang hangKnee hang","Hang|Raise knees|Lower","Hang from a secure bar and brace.","pullup");
 // Replace the single-string cue above with the complete movement-specific sequence.
 catalog["hanging knee raise"].cues=["Hang from a secure bar and brace.","Raise knees toward chest without swinging.","Lower under control and reset."];
 add("Incline chest-supported dumbbell row","benchRowOut benchRowIn benchRowOut","Bench support|Row toward ribs|Lower","Support chest on incline bench or one hand on stable bench as prescribed.|Pull dumbbell toward ribs with elbow close; keep back steady.|Lower with control.","benchDb");
 add("Bent-over dumbbell row","rowHingeOut rowHingeIn rowHingeOut","Hip hinge|Row|Lower","Hinge with knees soft and neutral spine.|Row dumbbells toward ribs without raising torso.|Lower slowly.","db");
 add("Stability-ball dumbbell bench press","benchPressIn benchPressOut benchPressIn","Weights near chest|Press up|Lower","Support your upper back on a suitably sized stability ball with both feet planted; keep the hips stable.|Press weights above chest with wrists stacked.|Lower under control.","benchDb");
 add("Neutral-grip dumbbell bench press","neutralPressBottom neutralPressTop neutralPressBottom","Palms face in|Press over chest|Lower with palms facing in","Lie on a flat bench with feet planted and palms facing each other.|Press above the chest with wrists over elbows.|Lower with the same grip.","neutralBenchDb");
 add("Bench-supported dumbbell row","benchOneRowOut benchOneRowIn benchOneRowOut","Chest supported, one weight|Row to ribs|Lower","Keep your chest against an incline bench and hold one dumbbell.|Drive the elbow back toward the ribs.|Lower slowly and repeat on the other side.","benchOneDb");
 add("Counter push-up","counterPress counterLower counterPress","Hands on counter|Lower chest|Press away","Place both hands on a stable waist-high countertop.|Bend the elbows, bringing the chest toward the edge with the trunk braced.|Press away without letting the hips drop.","counterSupport");
 add("High-incline push-up","highInclinePress highInclineLower highInclinePress","Hands on high support|Lower chest|Press away","Place both hands on a fixed chest-height support.|Bring the chest toward the support while keeping the body in line.|Press away under control.","highPressSupport");
 add("Wall push-up|Single-arm wall press","wallStand wallLean wallStand","Hands on wall|Lean toward wall|Press away","Place one or both hands on wall as prescribed.|Bend elbow(s) and lean forward with body aligned.|Press away gently.","wall");
 add("Pike push-up","pike pikeLow pike","Hips high|Lower head between hands|Press","Start in an inverted V with hips high.|Bend elbows to lower head toward floor between hands.|Press away while keeping hips high.");
 add("Burpee","stand squatHands plank pushLow plank squatHands hop stand","Stand|Squat and place hands|Step or jump back|Chest toward floor|Plank|Feet in|Jump|Land","Squat and place hands on floor; step or jump back into plank.|Lower chest as prescribed, press up and return feet toward hands.|Stand or jump as prescribed, land softly and reset.");
 add("Half-kneeling single-arm DB press|Half-kneeling single-arm dumbbell press","kneelRack kneelOH kneelRack","Half-kneeling rack|Press overhead|Lower","Set one knee down and opposite foot flat.|Brace and press one dumbbell overhead without leaning.|Lower under control; repeat both sides.","oneDb");
 add("Half-kneeling single-arm cable press","kneel kneelReach kneel","Half kneel|Press forward|Return","Set half-kneeling stance facing away from cable at chest height.|Press with one arm, keeping torso stable.|Return slowly.","cable");
 add("Cable Pallof press","pressIn pressOut pressIn","Hands at chest|Press straight out|Return","Stand side-on to cable at chest height.|Press hands straight away from chest; resist rotation.|Return with torso steady.","cable");
 add("Half-kneeling cable Pallof press|Half-kneeling pallof press","kneel kneelReach kneel","Half kneel|Press straight out|Return","Kneel side-on to a cable or secured band at chest height.|Press straight forward without turning hips or shoulders.|Return slowly.","cable");
 add("Half-kneeling cable chop|Half-kneeling cable lift|Half-kneeling medicine-ball chop","kneelLow kneelHigh kneelLow","Low diagonal|High diagonal|Return","Set one knee down and brace.|Move diagonally across trunk: low-to-high for lift, high-to-low for chop.|Control the return, without twisting the knee.");
 add("Half-kneeling cable rotation|Half-kneeling thoracic rotation","kneelReach kneelRotate kneelReach","Face forward|Rotate upper trunk|Return","Set one knee down and opposite foot flat.|Rotate gently through upper trunk while keeping hips steady.|Return slowly.");
 add("Standing cable rotation|Standing trunk rotation","rotateA rotateB rotateA","Start|Rotate trunk|Return","Stand with stable feet; use cable only if prescribed.|Rotate through trunk within comfortable range without forcing knees.|Return under control.");
 add("Standing medicine-ball chop|Standing medicine-ball lift","lowReach highReach lowReach","Low diagonal|High diagonal|Return","Hold a light medicine ball with stable stance.|Move diagonally high-to-low for chop or low-to-high for lift.|Return with control.","medball");
 add("Split-stance cross-body reach","splitStand lateralReach splitStand","Split stance|Reach across|Return","Set a comfortable split stance.|Reach diagonally across body while keeping balance.|Return under control.");
 add("Standing one-arm dumbbell press","singleRack singleOH singleRack","Shoulder rack|Overhead|Lower","Brace with feet planted and one dumbbell at shoulder.|Press overhead without leaning.|Lower slowly.","oneDb");
 add("Seated single-arm dumbbell press","seatRack seatOH seatRack","Seated rack|Overhead|Lower","Sit tall with one dumbbell at shoulder.|Press overhead without arching.|Lower with control.","oneDbSeat");
 add("Seated medicine-ball chest pass","seatPressIn seatPressOut","Ball at chest|Chest pass","Sit securely with space ahead.|Explosively extend arms to throw ball forward from chest.|Reset safely before next throw.","medballSeat");
 add("Rotational med-ball throw","rotateA rotateB","Load rotation|Throw across body","Stand side-on to a suitable wall or open throwing area.|Load hips and rotate explosively to release ball across body.|Reset and repeat on both sides.","medball");
 add("Medicine-ball slam","overhead hingeLow stand","Ball overhead|Slam to floor|Reset","Use a slam-rated ball and clear space.|Raise ball overhead and forcefully slam toward floor, hinging at hips.|Reset with control.","medball");
 add("Tall-kneeling medicine-ball slam","tallKneelHigh tallKneelLow tallKneel","Tall kneel|Slam down|Reset","Kneel tall with a light slam-rated ball overhead.|Brace and slam ball down without falling forward.|Return to tall kneeling.","medball");
 add("Double dumbbell front-rack carry","rack rack","Front rack|Walk tall","Rack both dumbbells at shoulders.|Walk with controlled steps, ribs stacked over hips.|Keep elbows forward and avoid leaning.","db");
 add("Single-arm front rack carry","singleRack singleRack","Single shoulder rack|Walk tall","Hold one weight at shoulder in front rack.|Walk upright without leaning toward or away from weight.|Switch sides as prescribed.","oneDb");
 add("Goblet carry|Kettlebell goblet carry","pressIn pressIn","Hold weight at chest|Walk tall","Hold one weight at chest with both hands.|Walk controlled steps while keeping ribs and pelvis stacked.|Stop safely and lower weight.","goblet");
 add("Sandbag bear-hug carry|Sandbag front-load carry","pressIn pressIn","Secure bag in front|Walk tall","Hug bag against chest or cradle in elbow crooks as prescribed.|Walk tall without leaning backward.|Set bag down safely.","bag");
 add("Suitcase carry|Dumbbell suitcase carry|Light suitcase carry|Suitcase hold","stand stand","Weight at one side|Stay upright","Hold one dumbbell at side.|For carries walk with even steps; for hold remain still.|Resist side bending and switch sides.","oneDb");
 add("Suitcase march","marchA marchB","March one knee|Alternate","Hold one weight at side and brace.|Lift alternating knees with slow controlled steps.|Keep pelvis level and switch loaded side.","oneDb");
 add("Bent-knee calf raise|Supported single-leg calf raise","stand calf stand","Heel down|Rise onto toes|Lower","Keep knees softly bent; use support and one leg if prescribed.|Raise heel through comfortable range.|Lower slowly without bouncing.");
 add("Heel walk|Standing toe raise with support","toeStand toeUp","Heels grounded|Lift toes","Hold support if prescribed and keep heels grounded.|Lift toes toward shins; for heel walk take short steps on heels.|Lower toes under control.");
 add("Seated ankle dorsiflexion|Seated toe raise","seated seatedToe","Heels down|Lift toes","Sit with feet flat.|Keep heels grounded and lift toes toward shins.|Lower slowly.","seat");
 add("Standing ankle rock|Half-kneeling ankle rock","ankleA ankleB ankleA","Heel planted|Knee travels forward|Return","Set split stance or half-kneeling stance as prescribed.|Guide front knee forward over toes without lifting heel.|Return gently.");
 add("Supported single-leg stance","singleStand singleStand","One foot planted|Hold balance","Hold a stable support as needed.|Stand on one leg with soft knee and pelvis level.|Hold without hopping, then switch sides.","support");
 add("Tandem stance reach","splitStand pressOut splitStand","Tandem stance|Reach forward|Return","Stand with feet nearly in line and maintain balance.|Reach forward slowly without shifting feet.|Return and switch lead foot.");
 add("Supported knee drive","stand marchA stand","Stand supported|Drive knee up|Return","Hold a stable support.|Lift one knee without hopping or leaning.|Lower and alternate.","support");
 add("Fast standing march|March in place|Standing controlled march","marchA marchB","Lift one knee|Alternate","Stand tall and lift alternating knees.|Swing arms naturally; adjust speed to prescription.|Keep feet landing quietly without jumping.");
 add("Standing fast arm drive","walkA walkB","Opposite arm forward|Switch arms","Stand in a stable stance.","");
 catalog["standing fast arm drive"].cues=["Stand in a stable stance with soft knees.","Drive alternating arms forward and back from shoulders with elbows bent.","Keep feet grounded and trunk still."];
 add("Seated march|Seated fast march","seated seatMarch seated","Sit tall|Lift one knee|Lower","Sit on stable chair with feet flat.|Lift alternating knees to a comfortable height at prescribed speed.|Keep trunk tall and feet controlled.","seat");
 add("Stability-ball rollout","rollStart rollEnd rollStart","Kneel at ball|Roll forward|Return","Kneel with forearms on stability ball and brace.|Roll ball forward without sagging through low back.|Draw ball back using trunk control.","rollball");
 add("Mobility flow","hipSwitchA kneel quadUnder wallLean","Hip switch|Hip-flexor stretch|Upper-back rotation|Wall reach","Use the exact sequence and duration in the workout prescription.|Move gently through hip switches, half-kneeling hip-flexor stretch and upper-back rotation.|Finish with the prescribed wall movement, avoiding forced range.");
 add("Alactic treadmill sprints","runA runB","Sprint stride|Alternate stride","Warm up and set prescribed grade/speed only if experienced with treadmill sprinting.|Use short controlled sprint intervals; never jump onto a moving belt.|Recover at safe walking speed.","treadmill");
 add("Conversational run|Easy outdoor run–walk","runA runB","Easy running stride|Alternate stride","Start with easy walking or jogging.|Run at conversational effort; alternate walking when prescribed.|Slow to cool down.");
 add("Brisk treadmill walk|Easy incline treadmill walk|Easy treadmill walk|Gentle treadmill walk|Light treadmill walk|Slow treadmill walk|Steady incline walk|Treadmill test · 15 min at 4% incline|Treadmill walk · intervals|Treadmill walk · steady","walkA walkB","Walking stride|Alternate stride","Set treadmill speed and incline to the prescription, starting easy.|Walk with natural arm swing and stable posture.|Slow gradually before stepping off.","treadmill");
 add("Brisk walking intervals|Easy walk|Easy walk outdoors|Recovery walk|Relaxed outdoor walk|Steady brisk walk","walkA walkB","Walking stride|Alternate stride","Start with comfortable steps and relaxed shoulders.|Adjust pace and intervals to the prescription.|Finish at an easy pace.");
 
 add("Alactic bike sprints|Alactic bike sprints + steady ride","bikeA bikeB","Pedal stroke|Alternate","Adjust saddle and resistance before starting.|Pedal smoothly, using the prescribed effort and interval duration.|Slow to an easy cadence before stopping.","bike");
 add("Alactic rowing sprints|Alactic rowing sprints + steady row","rowerCatch rowerFinish rowerCatch","Catch|Leg drive then pull|Recovery","Set feet securely and begin at the catch with arms long.|Drive with legs, then open hips slightly and pull handle to lower ribs.|Recover arms, body, then knees; follow prescribed pace.","rower");
 add("Steady bike|Easy spin","bikePedalDown bikePedalUp","Left pedal down|Right pedal down","Adjust the stationary bike seat and set a comfortable resistance.|Keep both feet on the pedals, with a slight knee bend at the bottom.|Pedal smoothly at the prescribed effort.","stationaryBike");
 add("Steady row|Easy row","rowSeatCatch rowSeatDrive rowSeatFinish rowSeatRecover","Catch|Leg drive, arms long|Finish at ribs|Hands away first","Keep feet attached to the machine and sit on the sliding seat.|Drive the seat back with your legs before pulling to your ribs.|Extend arms first, tip forward from the hips, then bend the knees.","slidingRower");
 add("Alactic treadmill sprints + steady walk","runA runB walkA walkB","Sprint stride|Alternate stride|Steady walk|Alternate stride","Warm up before sprinting and choose a safe treadmill speed.|Follow the prescribed sprint and walking intervals; never jump onto a moving belt.|Finish with steady walking.","treadmill");
 add("Aerobic run–walk|Short run–walk","runA runB walkA walkB","Easy jog|Jog stride|Walk recovery|Walk stride","Alternate easy jogging and walking at the prescribed effort.|Use comfortable strides and relaxed shoulders.|Finish with an easy walk.");
 add("Easy mobility walk|Flat walk|Brisk intervals + recovery|Easy recovery","walkA walkB","Walking stride|Alternate stride","Start easy and match the written pace and intervals.|Keep a comfortable stride and posture.|For mobility or recovery work follow the rest of the written session.");
 add("Steady aerobic work","walkA walkB","Example: steady walking|Alternate stride","Use the modality specified in the session plan.|Maintain the prescribed sustainable aerobic effort.|Cool down gradually.");
 add("Gentle mobility","hipSwitchA hipSwitchB kneel quadUnder","Seated hip switches|Switch sides|Half-kneeling mobility|Upper-back rotation","Use a comfortable range and follow the written sequence.|Move slowly through the prescribed mobility drills.|Avoid forcing positions.");
 add("Extra Work Day — carries + incline walk","stand walkA walkB","Carry posture|Incline walk|Alternate stride","Use the prescribed carry and walking intervals.|Hold the assigned weight close with upright posture.|Walk at the written incline and pace.","");
 add("Extra Work Day — incline walk + band work","walkA rowOut rowIn","Incline walk|Example band row: reach|Row to ribs","Follow the exact incline and band movements listed in the session.|Use a secure anchor for band work.|Keep repetitions controlled.");
 add("Extra Work Day — easy walk + mobility","walkA hipSwitchA kneel quadUnder","Easy walk|Hip mobility|Half-kneeling mobility|Upper-back rotation","Follow the prescribed easy walking and mobility sequence.|Move gently and keep breathing steady.|Use comfortable range rather than forcing a stretch.");
 // Circuit tiers are session choices, not a single prescribed exercise. The
 // actual station cards have their own individual illustrations.
 add("HIGH tier — 20-minute circuit|MID tier — 15-minute circuit|LOW tier — 10-minute circuit","stand squatHands stand","Example station: stand|Squat|Reset","This is a circuit selection, not a specific movement.|Open the assigned station cards for their individual exercise demonstrations.|Follow the prescribed interval and readiness tier.");

 add("Single-leg Romanian deadlift","singleStand singleHinge singleStand","Balance|Hip hinge|Return","Stand on one leg with soft knee; use the prescribed load if any.|Hinge as the free leg reaches back, keeping hips square.|Stand tall and reset.");
 add("Dips","dipTop dipBottom dipTop","Support on bars|Lower with control|Press up","Support yourself on stable parallel bars with shoulders down.|Bend elbows to a comfortable depth without forcing shoulder extension.|Press up until arms straighten without shrugging.","dipbars");
 add("Lateral raise","frontStand latRaise frontStand","Weights by sides|Raise to sides|Lower","Hold dumbbells at sides with elbows slightly bent.|Raise arms out to about shoulder height without swinging or shrugging.|Lower under control.","db");
 add("Banded abduction","frontStand bandAbduct frontStand","Band around legs|Move leg outward|Return","Loop a light band around the legs and use support if needed.|Move one leg sideways without leaning or rotating the hips.|Control the return and switch sides.","loopband");
 // Exact challenge variations: reuse verified base movement photos with specific cues.
 add("Bodyweight box squat","stand boxSit stand","Start standing|Sit back to box|Stand","Stand in front of a stable box with feet planted.|Sit back until the hips lightly contact the box; stay braced.|Drive through the whole foot to stand.","boxSeat");
 add("Sit-to-stand","boxSit chairStand stand","Seated|Shift forward and rise|Stand","Begin seated on a stable chair with feet flat.|Lean slightly forward from the hips, then push through both feet.|Stand tall and lower back to the chair under control.","boxSeat");
 add("Bodyweight reverse lunge","standingLunge reverseLunge standingLunge","Stand|Step back and lower|Return","Stand without external load.|Step back and lower both knees, keeping the front foot planted.|Push through the front foot and return to standing.","bodyweight");
 add("Dumbbell push press","rack dbDip overhead rack","Front rack|Knee dip|Leg drive overhead|Reset","Hold two dumbbells at shoulder height.|Make a shallow vertical knee and hip dip; drive through the legs.|Finish with weights overhead; lower to shoulders under control.","db");
 add("Band push-up|Band-resisted push-up","highPush pushLow highPush","Band secured, arms extended|Chest lowers|Press away","Loop a light band across the upper back, trapping both ends under the palms.|Lower the chest with trunk braced.|Press against the band to return; stop if the band slips.","pushBand");
 add("Band crunch","bandCrunchUp bandCrunchDown bandCrunchUp","Tall kneeling|Curl ribs toward pelvis|Return","Secure a band overhead and kneel facing the anchor.|Hold the band beside the head and curl the trunk without shifting the hips.|Return slowly under control.","crunchBand");
 add("Band face pull","facePullStart facePullEnd facePullStart","Arms extended|Pull toward face|Return","Anchor a band at face height and stand securely.|Pull both ends toward the face, elbows out and hands beside the ears.|Return without leaning back.","faceBand");
 add("Band pull-through","bandThruTall bandThruHinge bandThruTall","Stand facing away from anchor|Hinge|Extend hips","Anchor a band low behind you and hold both ends between the legs.|Hinge with soft knees and a neutral trunk.|Stand by extending the hips; avoid pulling with the arms.","throughBand");
 add("Band pushdown","bandDownStart bandDownEnd bandDownStart","Elbows bent|Straighten elbows|Return","Anchor a band overhead and grip both ends.|Keep elbows beside ribs and extend the forearms downward.|Return slowly without moving the upper arms.","downBand");
 add("Barbell block pull","blockPullLow blockPullTop blockPullLow","Bar on blocks|Stand tall|Return to blocks","Set matching stable blocks beneath the loaded bar plates.|Brace, push through the floor and stand without leaning back.|Lower the bar to the blocks under control.","blockBar");
 add("Supported step-up","supportedStepSetup supportedStepTop supportedStepSetup","Plant foot and hold rail|Stand on step|Step down","Plant the whole leading foot on a stable step and hold a fixed rail.|Stand by pushing through the lead foot; use the rail only for balance.|Step down slowly.","lowStepSupport");
 const challengePhotoAliases={
    "tempo push-up":["Push-up","Lower for three seconds; maintain a straight body."],
    "tempo incline push-up":["Incline push-up","Use a stable elevated surface and lower for three seconds."],
    "tempo band-resisted push-up":["Band-resisted push-up","Secure the light band across the upper back under both palms; lower for three seconds."],
    "paused bodyweight squat":["Bodyweight squat","Pause for two seconds at comfortable depth before standing."],
    "paused dumbbell box squat":["Dumbbell box squat","Pause just above the stable box; do not rock backward."],
    "paused glute bridge":["Glute bridge","Hold the top position for three seconds with pelvis level."],
    "tempo inverted row":["Inverted row","Use a stable bar and lower for three seconds."],
    "paused dead bug":["Dead bug","Hold each extension for two seconds without arching."],
    "tempo dumbbell row":["One-arm dumbbell row","Lower the dumbbell for three seconds."],
    "paused chest-supported row":["Chest-supported dumbbell row","Pause at the top for two seconds."],
    "tempo dumbbell rdl":["Dumbbell Romanian deadlift","Lower for three seconds with soft knees and a neutral spine."],
    "paused split squat":["Dumbbell split squat","Pause for two seconds at a comfortable depth."],
    "paused goblet squat":["Goblet squat","Pause for two seconds at a comfortable depth."],
    "paused dumbbell overhead press":["Dumbbell overhead press","Pause briefly at shoulder height; keep the ribs down."]
  };
  add("Step-back push-up burpee","stand squatHands plank pushLow plank squatHands stand","Stand|Hands down|Step back|Controlled push-up|Press up|Step forward|Stand","Squat and place hands on the floor, stepping one foot at a time into plank.|Perform a controlled push-up, keeping the body aligned.|Step forward and stand without jumping; stop at the day's effort cap.");
  // Additional movement labels from related program aliases.
 const h=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function gearFor(name,gear){if(gear)return gear;const n=name.toLowerCase();return n.includes("dumbbell")||n.includes(" db ")?"db":n.includes("goblet")?"goblet":n.includes("kettlebell")?"kb":n.includes("medicine-ball")||n.includes("med-ball")?"medball":n.includes("cable")?"cable":n.includes("supported")?"support":""}
 function draw(name,profile,index){
 const pose=P[profile.poses[index]], gear=gearFor(name,profile.gear),[sx,sy,hx,hy,ex,ey,wx,wy,kx,ky,ax,ay,ex2,ey2,wx2,wy2,kx2,ky2,ax2,ay2]=pose;
 const poseName=profile.poses[index], overheadProne=poseName.startsWith("proneTop");
 const len=Math.hypot(sx-hx,sy-hy)||1,ux=(sx-hx)/len,uy=(sy-hy)/len,nx=-uy,ny=ux;
 const headX=sx+ux*14,headY=sy+uy*14;
 const poly=(pts,color,w=5)=>`<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
 const pt=(x,y)=>`${x},${y}`,dark="#6c8193",light="#dce7ef",accent="#70d8b3";
 const line=(x1,y1,x2,y2,color,w=2)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
 const bell=(x,y)=>`<g transform="translate(${x} ${y})"><path d="M-8 0H8" stroke="#f5b55c" stroke-width="3"/><rect x="-10" y="-5" width="5" height="10" rx="1" fill="#f5b55c"/><rect x="5" y="-5" width="5" height="10" rx="1" fill="#f5b55c"/></g>`;
 let equipment="",weights="";
 if(gear==="boxSeat")equipment='<rect x="27" y="108" width="48" height="25" rx="2" fill="#536f81"/><path d="M27 108H75" stroke="#dce7ef" stroke-width="2"/>';
 if(gear==="assistedBand"){equipment='<path d="M18 132V10H142V132" stroke="#6c8193" stroke-width="3" fill="none"/>';weights='<path d="M92 10L'+(ax+4)+' '+ay+'Q'+ax+' '+(ay+5)+' '+(ax-4)+' '+ay+'L87 10" stroke="#f5b55c" stroke-width="2.5" fill="none"/>';}
 if(gear==="pushBand")weights='<path d="M'+wx+' '+wy+' Q'+(sx-12)+' '+(sy-5)+' '+sx+' '+(sy-7)+' Q'+(sx+8)+' '+(sy-5)+' '+wx2+' '+wy2+'" fill="none" stroke="#f5b55c" stroke-width="3"/>';
 if(["crunchBand","faceBand","throughBand","downBand"].includes(gear)){
   const [anchorX,anchorY]=gear==="throughBand"?[17,129]:gear==="faceBand"?[145,43]:[145,12];
   equipment='<path d="M'+anchorX+' 10V133" stroke="#8295a1" stroke-width="4"/><circle cx="'+anchorX+'" cy="'+anchorY+'" r="4" fill="#dce7ef"/>';
   weights=line(anchorX,anchorY,wx,wy,"#f5b55c",2.5)+line(anchorX,anchorY,wx2,wy2,"#f5b55c",2.5);
 }
 if(gear==="blockBar"){
   equipment='<rect x="65" y="121" width="27" height="12" rx="1" fill="#536f81"/><rect x="113" y="121" width="27" height="12" rx="1" fill="#536f81"/>';
   weights=line(wx-26,wy,wx+26,wy,"#f5b55c",3)+'<rect x="'+(wx-31)+'" y="'+(wy-12)+'" width="8" height="24" rx="2" fill="#f5b55c"/><rect x="'+(wx+23)+'" y="'+(wy-12)+'" width="8" height="24" rx="2" fill="#f5b55c"/>';
 }

 if(gear==="lowStepDb"||gear==="lowStepSupport")equipment='<rect x="100" y="115" width="46" height="18" rx="2" fill="#526879"/>';
 if(gear==="lowStepSupport")equipment+='<path d="M137 43V133" stroke="#8295a1" stroke-width="4"/>';
 if(gear==="supportedDb")equipment='<path d="M137 31V133" stroke="#8295a1" stroke-width="4"/>';
 if(gear==="counterSupport"||gear==="highPressSupport"){
  const surface=gear==="counterSupport"?95:76;
  equipment=`<path d="M4 ${surface}H47M12 ${surface}V132M43 ${surface}V132" stroke="#8295a1" stroke-width="5" fill="none"/>`;
 }
 if(gear==="neutralBenchDb")equipment='<path d="M34 87H105M49 88V132M98 88V132" stroke="#8295a1" stroke-width="6" fill="none"/>';
 if(gear==="benchOneDb")equipment='<path d="M61 101L109 63M77 90V132M101 71V132" stroke="#8295a1" stroke-width="6" fill="none"/>';
 if(gear==="stationaryBike"){
  equipment='<path d="M42 133H146M48 132L63 83L97 109L132 65L141 133M53 81H72M124 62H139" stroke="#8295a1" stroke-width="4" fill="none" stroke-linejoin="round"/><circle cx="97" cy="109" r="15" fill="#435a6b" stroke="#8295a1" stroke-width="2"/>';
  equipment+=line(ax,ay+2,ax2,ay2+2,"#dce7ef",2)+line(ax-4,ay+2,ax+9,ay+2,"#dce7ef",2)+line(ax2-4,ay2+2,ax2+9,ay2+2,"#dce7ef",2);
 }
 if(gear==="slidingRower"){
  equipment='<path d="M15 120H146M25 121L18 133M132 121L141 133" stroke="#8295a1" stroke-width="4" fill="none"/><path d="M115 117L130 101" stroke="#dce7ef" stroke-width="5"/><circle cx="150" cy="92" r="11" fill="#536f81"/>';
  equipment+=`<rect x="${hx-10}" y="109" width="23" height="7" rx="3" fill="#8295a1"/>`;
  weights=line(150,86,wx,wy,"#f5b55c",2);
 }
 if(gear==="dipbars")equipment='<path d="M48 91H115M48 91V132M115 91V132M40 86H107" fill="none" stroke="#6c8193" stroke-width="5"/>';
 if(gear==="loopband")weights=line(kx,ky,kx2,ky2,"#f5b55c",4);
 if(gear==="bike")equipment='<path d="M30 132H145M53 132L66 82L111 120L84 120L66 82M111 120L130 66M59 80H78M121 66H137" fill="none" stroke="#6c8193" stroke-width="5" stroke-linejoin="round"/><circle cx="111" cy="120" r="12" fill="none" stroke="#6c8193" stroke-width="3"/>';
 if(gear==="rower")equipment='<path d="M24 120H140M32 120L25 132M132 120L140 132M132 120V72" fill="none" stroke="#6c8193" stroke-width="5"/><circle cx="132" cy="83" r="13" fill="#526879"/>';
 if(gear==="treadmill")equipment='<path d="M22 137H143L150 132H29Z" fill="#6c8193"/><path d="M139 132L145 52H116" fill="none" stroke="#6c8193" stroke-width="4"/>';
 if(gear==="rower")weights=line(132,72,wx,wy,"#f5b55c",2);
 if(gear==="step")equipment='<rect x="104" y="96" width="43" height="36" rx="3" fill="#526879"/>';
 if(gear==="seat"||gear==="oneDbSeat"||gear==="medballSeat"||gear==="highCable")equipment='<path d="M61 83H104M67 84V132M98 84V132" stroke="#6c8193" stroke-width="5" fill="none"/>';
 if(gear==="benchDb"||gear==="bench"){if(profile.poses[index].startsWith("benchPress"))equipment='<path d="M36 88H110M52 90V132M99 90V132" stroke="#6c8193" stroke-width="7" fill="none"/>';else if(profile.poses[index].startsWith("benchRow"))equipment='<path d="M54 102L112 58M77 87V132" stroke="#6c8193" stroke-width="7" fill="none"/>';else equipment='<path d="M26 106H64M31 106V132M58 106V132" stroke="#6c8193" stroke-width="6" fill="none"/>';}
 if(name.toLowerCase().includes("stability-ball dumbbell"))equipment='<circle cx="57" cy="106" r="27" fill="#4f7180" stroke="#8295a1" stroke-width="2"/>';
 if(gear==="rollball")equipment=`<circle cx="${Math.min(wx,140)}" cy="110" r="23" fill="#4f7180"/>`;
 if(gear==="ball")equipment='<circle cx="75" cy="84" r="19" fill="#4f7180"/>';
 if(gear==="wall"||gear==="support")equipment='<path d="M137 20V132" stroke="#6c8193" stroke-width="5"/>';
 if(gear==="pullup")equipment='<path d="M18 132V10H142V132" stroke="#6c8193" stroke-width="3" fill="none"/>';
 if(gear==="pins"||gear==="ssb")equipment='<path d="M22 132V22M138 132V22M22 105H47M113 105H138" stroke="#6c8193" stroke-width="4"/>';
 if(/Cable|Band|^cable$|^band$/.test(gear)){const high=gear.startsWith("high"),low=gear.startsWith("low"),a=high?12:low?129:55;equipment+=`<path d="M145 12V132" stroke="#6c8193" stroke-width="3"/><circle cx="145" cy="${a}" r="4" fill="#f5b55c"/>`;weights=line(145,a,gear==="lowCable"?ax2:gear==="lowBand"?ax:wx,gear==="lowCable"?ay2:gear==="lowBand"?ay:wy,"#f5b55c",2)}
 if(["db","benchDb","lowStepDb","neutralBenchDb"].includes(gear))weights=bell(wx,wy)+bell(wx2,wy2);
 if(["oneDb","oneDbSeat","supportedDb","benchOneDb"].includes(gear))weights=bell(wx,wy);
 if(gear==="kb"||gear==="goblet")weights=`<path d="M${wx-5} ${wy-1}q5 -9 10 0" fill="none" stroke="#f5b55c" stroke-width="3"/><circle cx="${wx}" cy="${wy+7}" r="8" fill="#f5b55c"/>`;
 if(gear.startsWith("medball"))weights=`<circle cx="${wx}" cy="${wy}" r="8" fill="#f5b55c"/>`;
 if(gear==="bag")weights=`<rect x="${sx+5}" y="${sy+2}" width="28" height="29" rx="7" fill="#f5b55c"/>`;
 if(["ssb","pins","bar"].includes(gear)){const y=gear==="bar"?wy:sy;weights=line(sx-29,y,sx+29,y,"#f5b55c",4)+`<rect x="${sx-34}" y="${y-8}" width="7" height="16" rx="2" fill="#f5b55c"/><rect x="${sx+27}" y="${y-8}" width="7" height="16" rx="2" fill="#f5b55c"/>`;if(gear==="ssb")weights+=`<path d="M${sx-12} ${sy}q12 -9 24 0l8 15m-32 -15l-8 15" stroke="#f5b55c" stroke-width="5" fill="none"/>`}
 // Anatomical silhouette: separate upper/lower limbs, tapered torso, hands,
 // shoes and clothing. Far-side limbs are subdued, not omitted. The
 // supporting forearm is drawn on the floor for side-plank positions.
 const ink="#14212c",skin="#d9a885",skinShade="#a87358",shirt="#527385",shorts="#34495a",shoe="#dce5e9";
 const fmt=n=>Number(n.toFixed(2));
 const segment=(x1,y1,x2,y2,a,b,fill,outline=ink)=>{
  const d=Math.hypot(x2-x1,y2-y1)||1,px=-(y2-y1)/d,py=(x2-x1)/d;
  return `<path d="M${fmt(x1+px*a)} ${fmt(y1+py*a)} L${fmt(x2+px*b)} ${fmt(y2+py*b)} Q${fmt(x2+(x2-x1)/d*b)} ${fmt(y2+(y2-y1)/d*b)} ${fmt(x2-px*b)} ${fmt(y2-py*b)} L${fmt(x1-px*a)} ${fmt(y1-py*a)} Q${fmt(x1-(x2-x1)/d*a)} ${fmt(y1-(y2-y1)/d*a)} ${fmt(x1+px*a)} ${fmt(y1+py*a)}Z" fill="${fill}" stroke="${outline}" stroke-width="0.9" stroke-linejoin="round"/>`;
 };
 const arm=(eX,eY,wX,wY,far=false)=>{
  const shade=far?skinShade:skin, sleeve=far?"#35515f":shirt;
  const shoulderX=overheadProne?sx+(far?-8:8):sx;
  const midX=shoulderX+(eX-shoulderX)*.42,midY=sy+(eY-sy)*.42;
  return segment(midX,midY,eX,eY,3.8,3,shade)+segment(eX,eY,wX,wY,3,2.3,shade)+segment(shoulderX,sy,midX,midY,5,4,sleeve)+`<ellipse cx="${wX}" cy="${wY}" rx="3.3" ry="2.5" fill="${shade}" stroke="${ink}" stroke-width=".8"/>`;
 };
 const leg=(kX,kY,aX,aY,far=false)=>{
  const shade=far?skinShade:skin, pants=far?"#253845":shorts;
  const midX=hx+(kX-hx)*.58,midY=hy+(kY-hy)*.58;
  const rearToe=far&&/^(kick|split|supportedSplit)/i.test(poseName);
  const heelY=rearToe?aY-5:aY-1;
  const tipY=/^(toeUp|seatedToe)$/.test(poseName)?aY-6:aY;
  return segment(midX,midY,kX,kY,5,4,shade)+segment(kX,kY,aX,aY,4,2.6,shade)+segment(hx,hy,midX,midY,7,5.5,pants)+segment(aX-2,heelY,aX+7,tipY-1,3.4,2.4,far?"#7a8f9c":shoe)+line(aX-2,heelY+2,aX+7,tipY+1,"#405563",1.4);
 };
 const torso=`<path d="M${fmt(sx+nx*8)} ${fmt(sy+ny*8)} Q${fmt(sx-ux*17+nx*8)} ${fmt(sy-uy*17+ny*8)} ${fmt(hx+nx*6)} ${fmt(hy+ny*6)} Q${hx} ${hy} ${fmt(hx-nx*6)} ${fmt(hy-ny*6)} Q${fmt(sx-ux*17-nx*8)} ${fmt(sy-uy*17-ny*8)} ${fmt(sx-nx*8)} ${fmt(sy-ny*8)} Q${fmt(sx+ux*5)} ${fmt(sy+uy*5)} ${fmt(sx+nx*8)} ${fmt(sy+ny*8)}Z" fill="${shirt}" stroke="${ink}" stroke-width="1.1"/>`;
 const neck=segment(sx,sy,sx+ux*9,sy+uy*9,3.7,3,skin);
 const head=`<g transform="translate(${fmt(headX)} ${fmt(headY)}) rotate(${fmt(Math.atan2(uy,ux)*180/Math.PI+90)})"><ellipse cx="0" cy="0" rx="6.5" ry="8" fill="${skin}" stroke="${ink}" stroke-width="1"/><path d="M-6 0Q-9 -9 0 -9Q7 -9 6 -2L3 -4Q-2 -6 -6 0Z" fill="#302d2a"/><path d="M4 0l2 2-2 1M2 4h2" fill="none" stroke="#875a49" stroke-width=".75" stroke-linecap="round"/></g>`;
 const backOfHead=`<ellipse cx="${headX}" cy="${headY}" rx="7" ry="9" fill="#302d2a" stroke="#14212c"/>`;
 const body=leg(kx2,ky2,ax2,ay2,true)+arm(ex2,ey2,wx2,wy2,true)+leg(kx,ky,ax,ay)+neck+torso+arm(ex,ey,wx,wy)+(overheadProne?backOfHead:head);
 const alignment=poseName==="sidePlank"||poseName==="sideStaggered"?poly([pt(sx,sy),pt(hx,hy),pt(kx,ky),pt(ax,ay)],"#8ee4ca",1.2):"";
 const liftMarker=(x,y)=>`<circle cx="${x}" cy="${y}" r="7" fill="none" stroke="#8ee4ca" stroke-width="2"/><circle cx="${x}" cy="${y}" r="2" fill="#8ee4ca"/>`;
 const liftGuide=overheadProne&&index===1?liftMarker(wx,wy)+(poseName==="proneTopSingleW"?"":liftMarker(wx2,wy2)):"";
 const mat=overheadProne?'<rect x="32" y="-9" width="96" height="151" rx="5" fill="#314958"/>':/^(side|supine|deadbug|heelTap|bridge|prone|plank|push|quad|bird|bear)/.test(poseName)?'<rect x="15" y="131" width="135" height="3" rx="1.5" fill="#627784"/>':"";
 const floor=overheadProne?"":'<path d="M0 134H160" stroke="#4d6474" stroke-width="1"/><ellipse cx="80" cy="135" rx="65" ry="3" fill="#0b141c" opacity=".65"/>';
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -19 176 165" role="img" aria-label="${h(name)} — ${h(profile.labels[index])}"><defs><linearGradient id="cga-bg" x2="0" y2="1"><stop stop-color="#273946"/><stop offset="1" stop-color="#101b24"/></linearGradient></defs><rect x="-8" y="-19" width="176" height="165" rx="7" fill="url(#cga-bg)"/>${floor}${mat}${equipment}${body}${weights}${alignment}${liftGuide}${poly([pt(6,138),pt(154,138)],"#526879",.6)}</svg>`;
 return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
 }
 const preferredIllustrations=new Set(["bodyweight box squat","sit-to-stand","bodyweight reverse lunge","dumbbell push press","band push-up","band-resisted push-up","band crunch","band face pull","band pull-through","band pushdown","barbell block pull","supported step-up"]);
 function prefersIllustration(name){return preferredIllustrations.has(String(name).toLowerCase());}
 function get(name){const key=String(name).toLowerCase();const alias=challengePhotoAliases[key];if(alias){
   if(prefersIllustration(alias[0])){const base=get(alias[0]);return {...base,desc:[alias[1],...base.desc]};}
   const base=typeof exerciseMedia!=="undefined"?exerciseMedia[alias[0]]:null;
   if(base)return {type:"image",images:base.images,labels:base.labels||["Start","Finish"],desc:[alias[1],...(base.desc||base.steps||[])],credit:"Free Exercise DB · base movement photos with CGA variation cues"};
   if(key==="paused split squat"){const split=catalog["dumbbell split squat"];return {type:"image",images:split.poses.map((_,i)=>draw(name,split,i)),labels:split.labels,desc:[alias[1],...split.cues],credit:"CGA Athletics · instructional illustration"};}
  }const p=catalog[key];if(!p)return null;return {type:"image",images:p.poses.map((_,i)=>draw(name,p,i)),labels:p.labels,desc:p.cues,credit:"CGA Athletics · instructional illustration"}}
 return {get,catalog,prefersIllustration};
})();
