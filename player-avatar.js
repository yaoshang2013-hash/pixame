(function (root, factory) {
  function waterPose(surfaceY, feetY, eyeY, grounded) {
    if (!Number.isFinite(surfaceY) || !Number.isFinite(feetY) || feetY >= surfaceY) return 'none';
    if (eyeY < surfaceY) return 'swimming';
    return grounded ? 'none' : 'floating';
  }
  factory.waterPose = waterPose;
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else {
    root.createPlayerAvatarFactory = factory;
    root.playerWaterPose = waterPose;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPlayerAvatarFactory(THREE, model, texture, customAnimations = null) {
  const animationApi = customAnimations
    ? (typeof module === 'object' && module.exports ? require('./pixanim.js') : globalThis.PixameAnimation)
    : null;
  const required = ['head', 'headwear', 'body', 'jacket', 'right_arm', 'right_sleeve',
    'left_arm', 'left_sleeve', 'right_leg', 'right_pants', 'left_leg', 'left_pants'];
  if (!model || !Array.isArray(model.models) || !Array.isArray(model.textureSize) ||
      model.textureSize.length !== 2 || !texture.image ||
      texture.image.width !== model.textureSize[0] || texture.image.height !== model.textureSize[1]) {
    throw new Error('Player model and skin dimensions do not match.');
  }
  const parts = new Map(model.models.map(part => [part.part, part]));
  const [textureWidth, textureHeight] = model.textureSize;
  texture.encoding = THREE.sRGBEncoding;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial({ map: texture, transparent: true, alphaTest: 0.5 });
  const shadowOnlyMaterial = material.clone();
  shadowOnlyMaterial.colorWrite = false;
  shadowOnlyMaterial.depthWrite = false;
  const geometries = new Map();
  const transitionChannels = [
    'pitch', 'roll', 'bob', 'squash', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg',
    'rightArmSplay', 'leftArmSplay', 'rightLegSplay', 'leftLegSplay'
  ];
  const standToWalk = {
    name: 'stand-to-walk',
    duration: 0.3,
    keyframes: [
      { time: 0 },
      { time: 0.42, pitch: 0.1, rightArm: -0.18, leftArm: 0.18, rightLeg: 0.24, leftLeg: -0.2, bob: 0.024 },
      { time: 1 }
    ]
  };
  const walkToStand = {
    name: 'walk-to-stand',
    duration: 0.3,
    keyframes: [
      { time: 0 },
      { time: 0.45, pitch: -0.08, rightArm: 0.16, leftArm: -0.16, rightLeg: -0.2, leftLeg: 0.22, bob: -0.026 },
      { time: 1 }
    ]
  };
  const walkToSprint = {
    name: 'walk-to-sprint',
    duration: 0.3,
    keyframes: [
      { time: 0 },
      { time: 0.38, pitch: 0.17, rightArm: -0.27, leftArm: 0.27, rightLeg: 0.3, leftLeg: -0.3, bob: 0.032 },
      { time: 1 }
    ]
  };
  const sprintToWalk = {
    name: 'sprint-to-walk',
    duration: 0.38,
    keyframes: [
      { time: 0 },
      { time: 0.4, pitch: -0.1, rightArm: 0.14, leftArm: -0.14, rightLeg: -0.18, leftLeg: 0.18, bob: -0.018 },
      { time: 1 }
    ]
  };
  const sprintBrake = {
    name: 'sprint-brake',
    duration: 0.36,
    keyframes: [
      { time: 0 },
      { time: 0.25, pitch: 0.3, squash: -0.1, rightArm: -0.48, leftArm: -0.34, rightLeg: 0.38, leftLeg: -0.32, bob: -0.045 },
      { time: 0.6, pitch: 0.12, squash: -0.04, rightArm: -0.2, leftArm: -0.12, rightLeg: 0.2, leftLeg: -0.16, bob: -0.015 },
      { time: 1 }
    ]
  };
  const jumpTakeoff = {
    name: 'jump-takeoff',
    duration: 0.28,
    keyframes: [
      { time: 0 },
      { time: 0.22, pitch: -0.1, squash: -0.1, rightArm: -0.2, leftArm: -0.16, rightLeg: 0.23, leftLeg: 0.19, rightArmSplay: -0.12, leftArmSplay: -0.12, rightLegSplay: -0.05, leftLegSplay: -0.05, bob: -0.045 },
      { time: 0.52, pitch: 0.22, squash: 0.08, rightArm: 0.25, leftArm: 0.27, rightLeg: -0.16, leftLeg: -0.12, rightArmSplay: 0.2, leftArmSplay: 0.2, rightLegSplay: 0.12, leftLegSplay: 0.12, bob: 0.05 },
      { time: 0.78, pitch: 0.04, squash: 0, rightArm: 0.04, leftArm: 0.04, rightLeg: -0.04, leftLeg: -0.04, rightArmSplay: 0.08, leftArmSplay: 0.08, rightLegSplay: 0.04, leftLegSplay: 0.04, bob: 0.01 },
      { time: 1 }
    ]
  };
  const landing = {
    name: 'fall-to-land',
    duration: 0.48,
    keyframes: [
      { time: 0 },
      { time: 0.2, pitch: 0.18, squash: -0.17, rightArm: -0.23, leftArm: -0.23, rightLeg: 0.34, leftLeg: 0.34, rightArmSplay: -0.32, leftArmSplay: -0.32, rightLegSplay: -0.18, leftLegSplay: -0.18, bob: -0.1 },
      { time: 0.55, pitch: -0.08, squash: 0.05, rightArm: 0.12, leftArm: 0.12, rightLeg: -0.1, leftLeg: -0.1, rightArmSplay: -0.14, leftArmSplay: -0.14, rightLegSplay: -0.08, leftLegSplay: -0.08, bob: 0.04 },
      { time: 0.78, pitch: 0.025, squash: -0.015, rightArm: -0.025, leftArm: -0.025, rightLeg: 0.035, leftLeg: 0.035, rightArmSplay: -0.04, leftArmSplay: -0.04, rightLegSplay: -0.025, leftLegSplay: -0.025, bob: -0.012 },
      { time: 1 }
    ]
  };
  const enteringWater = {
    name: 'enter-water',
    duration: 0.42,
    keyframes: [
      { time: 0 },
      { time: 0.38, pitch: -0.14, roll: 0.08, rightArm: -0.2, leftArm: -0.2, bob: -0.025 },
      { time: 1 }
    ]
  };
  const leavingWater = {
    name: 'leave-water',
    duration: 0.36,
    keyframes: [
      { time: 0 },
      { time: 0.4, pitch: 0.12, roll: -0.06, rightArm: 0.12, leftArm: 0.12, bob: 0.02 },
      { time: 1 }
    ]
  };
  const transitions = {
    'idle>walk': standToWalk,
    'walk>idle': walkToStand,
    'walk>sprint': walkToSprint,
    'sprint>walk': sprintToWalk,
    'sprint>brake': sprintBrake,
    'walk>brake': sprintBrake,
    'idle>brake': sprintBrake,
    'idle>jump': jumpTakeoff,
    'walk>jump': jumpTakeoff,
    'sprint>jump': jumpTakeoff,
    'brake>jump': jumpTakeoff,
    'jump>fall': {
      name: 'jump-to-fall',
      duration: 0.24,
      keyframes: [
        { time: 0 },
        { time: 0.5, pitch: -0.08, rightArm: -0.12, leftArm: -0.12, rightLeg: 0.12, leftLeg: 0.12, rightArmSplay: 0.08, leftArmSplay: 0.08, rightLegSplay: 0.04, leftLegSplay: 0.04 },
        { time: 1 }
      ]
    },
    'fall>idle': landing,
    'fall>walk': landing,
    'fall>sprint': landing,
    'air>idle': landing,
    'air>walk': landing,
    'air>sprint': landing,
    'jump>idle': landing,
    'jump>walk': landing,
    'jump>sprint': landing,
    'idle>swim': enteringWater,
    'walk>swim': enteringWater,
    'sprint>swim': enteringWater,
    'jump>swim': enteringWater,
    'fall>swim': enteringWater,
    'air>swim': enteringWater,
    'idle>float': enteringWater,
    'walk>float': enteringWater,
    'sprint>float': enteringWater,
    'jump>float': enteringWater,
    'fall>float': enteringWater,
    'air>float': enteringWater,
    'float>swim': enteringWater,
    'swim>float': leavingWater,
    'swim>idle': leavingWater,
    'swim>walk': leavingWater,
    'swim>sprint': leavingWater,
    'float>idle': leavingWater,
    'float>walk': leavingWater,
    'float>sprint': leavingWater
  };

  function sampleTransition(clip, progress) {
    const time = Math.max(0, Math.min(1, progress));
    let start = clip.keyframes[0];
    let end = clip.keyframes[clip.keyframes.length - 1];
    for (let index = 0; index < clip.keyframes.length - 1; index++) {
      if (time <= clip.keyframes[index + 1].time) {
        start = clip.keyframes[index];
        end = clip.keyframes[index + 1];
        break;
      }
    }
    const segment = (time - start.time) / Math.max(end.time - start.time, 0.0001);
    const eased = segment * segment * (3 - 2 * segment);
    return Object.fromEntries(transitionChannels.map(channel => [
      channel,
      (start[channel] || 0) + ((end[channel] || 0) - (start[channel] || 0)) * eased
    ]));
  }

  for (const name of required) {
    const part = parts.get(name);
    const box = part && Array.isArray(part.boxes) && part.boxes[0];
    if (!box || !Array.isArray(box.coordinates) || box.coordinates.length !== 6 ||
        !Array.isArray(box.textureOffset) || box.textureOffset.length !== 2 ||
        !box.coordinates.every(Number.isFinite) || !box.textureOffset.every(Number.isFinite)) {
      throw new Error(`Invalid player model part: ${name}`);
    }
    const [x, y, z, width, height, depth] = box.coordinates;
    if (width <= 0 || height <= 0 || depth <= 0 || (box.sizeAdd !== undefined && !Number.isFinite(box.sizeAdd))) {
      throw new Error(`Invalid player model dimensions: ${name}`);
    }
    const inflate = box.sizeAdd || 0;
    const geometry = new THREE.BoxGeometry(width + 2 * inflate, height + 2 * inflate, depth + 2 * inflate);
    const [u, v] = box.textureOffset;
    const faces = [
      [u + depth + width, v + depth, depth, height],
      [u, v + depth, depth, height],
      [u + depth, v, width, depth],
      [u + depth + width, v, width, depth],
      [u + depth + width + depth, v + depth, width, height],
      [u + depth, v + depth, width, height]
    ];
    const uv = geometry.attributes.uv;
    faces.forEach(([left, top, faceWidth, faceHeight], face) => {
      const u0 = left / textureWidth;
      const u1 = (left + faceWidth) / textureWidth;
      const v0 = 1 - top / textureHeight;
      const v1 = 1 - (top + faceHeight) / textureHeight;
      uv.setXY(face * 4, u0, v0);
      uv.setXY(face * 4 + 1, u1, v0);
      uv.setXY(face * 4 + 2, u0, v1);
      uv.setXY(face * 4 + 3, u1, v1);
    });
    geometries.set(name, { geometry, center: [x + width / 2, y + height / 2, z + depth / 2], top: y + height });
  }

  function createLimb(base, overlay, parent) {
    const data = geometries.get(base);
    const pivot = new THREE.Group();
    const pivotY = base.endsWith('_arm') ? data.top - 2
      : base.endsWith('_leg') ? data.top : base === 'head' ? data.center[1] - 4 : data.center[1];
    pivot.position.set(data.center[0] / 16, (pivotY - 16) / 16, data.center[2] / 16);
    if (parent) parent.add(pivot);
    for (const name of [base, overlay]) {
      const part = geometries.get(name);
      const mesh = new THREE.Mesh(part.geometry, material);
      mesh.position.set(
        (part.center[0] - data.center[0]) / 16,
        (part.center[1] - pivotY) / 16,
        (part.center[2] - data.center[2]) / 16
      );
      mesh.scale.setScalar(1 / 16);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    return pivot;
  }

  function createFirstPersonArm(hand = 'right') {
    const arm = createLimb(hand === 'left' ? 'left_arm' : 'right_arm',
      hand === 'left' ? 'left_sleeve' : 'right_sleeve');
    arm.position.set(0, 0, 0);
    return arm;
  }

  function applyCustomClip(avatar, clip, time, blend, hasAimDirection) {
    const apply = (name, frames, additive) => {
      if (name === 'head' && hasAimDirection) return;
      const target = name === 'root' ? avatar.animationRoot
        : name === 'waist' ? avatar.animationWaist : avatar.limbs[name];
      if (!target) return;
      const angles = animationApi.sample(frames, time);
      for (let axis = 0; axis < 3; axis++) {
        const key = ['x', 'y', 'z'][axis];
        const value = angles[axis] * Math.PI / 180;
        if (additive) target.rotation[key] += value * blend;
        else target.rotation[key] += (value - target.rotation[key]) * blend;
      }
    };
    for (const [name, frames] of Object.entries(clip.channels)) {
      if (name !== 'waist') apply(name, frames, false);
    }
    if (clip.channels.waist) apply('waist', clip.channels.waist, false);
    for (const [channel, tracks] of [['position', clip.positions], ['scale', clip.scales]]) {
      for (const [name, frames] of Object.entries(tracks || {})) {
        const target = name === 'root' ? avatar.animationRoot
          : name === 'waist' ? avatar.animationWaist : avatar.limbs[name];
        if (!target) continue;
        const value = animationApi.sample(frames, time);
        const rest = avatar.animationRest[name][channel];
        for (let axis = 0; axis < 3; axis++) {
          const key = ['x', 'y', 'z'][axis];
          const targetValue = channel === 'position' ? rest[axis] + value[axis] / 16 : rest[axis] * value[axis];
          target[channel][key] += (targetValue - target[channel][key]) * blend;
        }
      }
    }
    return !!clip.channels.right_arm;
  }

  function create() {
    const root = new THREE.Group();
    const pose = new THREE.Group();
    pose.position.y = 1;
    root.add(pose);
    const limbs = {};
    for (const [base, overlay] of [
      ['head', 'headwear'], ['body', 'jacket'], ['right_arm', 'right_sleeve'],
      ['left_arm', 'left_sleeve'], ['right_leg', 'right_pants'], ['left_leg', 'left_pants']
    ]) {
      limbs[base] = createLimb(base, overlay, pose);
    }
    const animationRoot = new THREE.Group();
    const animationWaist = new THREE.Group();
    animationRoot.position.y = -1;
    animationWaist.position.y = 12 / 16;
    if (customAnimations) {
      pose.add(animationRoot);
      animationRoot.add(animationWaist);
      pose.updateWorldMatrix(true, true);
      for (const name of ['right_leg', 'left_leg']) animationRoot.attach(limbs[name]);
      animationWaist.attach(limbs.body);
      for (const name of ['head', 'right_arm', 'left_arm']) limbs.body.attach(limbs[name]);
    }
    const animationRest = {};
    for (const [name, object] of Object.entries({root: animationRoot, waist: animationWaist, ...limbs})) {
      animationRest[name] = {position: object.position.toArray(), scale: object.scale.toArray()};
    }
    return {
      root, pose, limbs, animationRoot, animationWaist, animationRest,
      armRestX: [limbs.right_arm.position.x, limbs.left_arm.position.x],
      armTargetX: [limbs.right_arm.position.x, limbs.left_arm.position.x],
      phase: 0, cycleRate: 1.1, airPhase: 0, miningPhase: 0, wasAirborne: false, wasFalling: false,
      fallStartGroundDistance: Infinity, mode: 'idle', activeTransition: null,
      customAnimationMode: null, customAnimationTime: 0, customAnimationBlend: 0,
      customAnimationAction: null, customAnimationActionTime: 0, customAnimationActionBlend: 0,
      customAnimationRightArm: false, customAnimationLeftArm: false,
      pendingCustomAction: null, pendingCustomActionTime: 0,
      lastFacingYaw: null, turnAnimationName: null, turnAnimationTime: 0,
      customAirborneFromJump: false,
      transitionElapsed: 0, transitionName: null, transitionPose: {},
      wasHeadHit: false, headImpactTime: 0,
      walkStrength: 0, sprintStrength: 0,
      jumpStrength: 0, fallStrength: 0, airStrength: 0, flightStrength: 0,
      miningStrength: 0, swimStrength: 0, floatStrength: 0, crouchStrength: 0
    };
  }

  function update(avatar, state, dt) {
    const delta = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
    const moving = !!state.moving;
    const rawForwardMove = Number.isFinite(state.forwardMove) ? state.forwardMove : (moving ? 1 : 0);
    const rawStrafeMove = Number.isFinite(state.strafeMove) ? state.strafeMove : 0;
    const inputLength = Math.hypot(rawForwardMove, rawStrafeMove);
    const inputScale = inputLength > 1 ? 1 / inputLength : 1;
    const forwardMove = rawForwardMove * inputScale;
    const strafeMove = rawStrafeMove * inputScale;
    const swimming = !!state.swimming;
    const floating = !!state.floating && !swimming;
    const flying = !!state.flying && !swimming;
    const airborne = state.grounded === false && !swimming && !floating && !flying;
    const previouslyAirborne = avatar.wasAirborne;
    const previouslyFalling = avatar.wasFalling;
    const crouching = !!state.crouching && !swimming && !floating && !flying && !airborne;
    const verticalSpeed = Number.isFinite(state.verticalSpeed) ? state.verticalSpeed : 0;
    if (state.headHit && !avatar.wasHeadHit) avatar.headImpactTime = 0.35;
    avatar.wasHeadHit = !!state.headHit;
    avatar.headImpactTime = Math.max(0, avatar.headImpactTime - delta);
    const headImpact = Math.sin(Math.PI * avatar.headImpactTime / 0.35);
    const groundDistance = Number.isFinite(state.groundDistance) ? Math.max(0, state.groundDistance) : Infinity;
    const braking = !!state.braking && !swimming && !floating && !airborne && !flying;
    const sprinting = moving && !!state.sprinting && !crouching && !braking && !swimming && !floating && !airborne;
    const walking = moving && !sprinting && !braking && !swimming && !floating && !airborne;
    const jumping = airborne && verticalSpeed > 0.35;
    const falling = airborne && verticalSpeed < -0.35;
    if (!airborne) avatar.customAirborneFromJump = false;
    else if (!previouslyAirborne) avatar.customAirborneFromJump = jumping;
    else if (jumping) avatar.customAirborneFromJump = true;
    const fallSeverity = Math.max(0, Math.min(1, (-verticalSpeed - 0.35) / 8));
    if (falling && !avatar.wasFalling) avatar.fallStartGroundDistance = groundDistance;
    if (!falling) avatar.fallStartGroundDistance = Infinity;
    avatar.wasFalling = falling;
    const fallHeightScale = Number.isFinite(avatar.fallStartGroundDistance)
      ? Math.max(0, Math.min(1, (avatar.fallStartGroundDistance - 2) / 6))
      : 1;
    const weightless = airborne && !jumping && !falling;
    const landingReach = Math.max(0.6, Math.max(0, -verticalSpeed) * 0.16);
    const landingT = Math.max(0, Math.min(1, groundDistance / landingReach));
    const landingAnticipation = falling ? 1 - landingT * landingT * (3 - 2 * landingT) : 0;
    if (airborne && !avatar.wasAirborne) avatar.airPhase = avatar.phase;
    if (airborne) {
      const fallCycleRate = 4.4 + fallSeverity * 4.2;
      const jumpCycleRate = 5.2 + Math.min(Math.abs(verticalSpeed), 8) * 0.25;
      avatar.airPhase += delta * (falling ? fallCycleRate : jumpCycleRate);
    }
    avatar.wasAirborne = airborne;
    const requestedAction = typeof state.animationAction === 'string' && customAnimations &&
      customAnimations[state.animationAction] ? state.animationAction : null;
    const interruptLanding = !!state.mining || crouching || !!state.headHit;
    if (previouslyAirborne && state.grounded !== false && !swimming && !floating && !flying &&
        !interruptLanding) {
      const landingAction = customAnimations && customAnimations['jump-landing'] ? 'jump-landing'
        : previouslyFalling ? 'fall_on_ground' : null;
      if (customAnimations && customAnimations[landingAction]) {
        avatar.pendingCustomAction = landingAction;
        avatar.pendingCustomActionTime = 0;
      }
    }
    if (interruptLanding && avatar.pendingCustomAction) {
      avatar.pendingCustomAction = null;
      avatar.pendingCustomActionTime = 0;
    }
    const mode = swimming ? 'swim' : floating ? 'float' : flying ? 'flight'
      : jumping ? 'jump' : falling ? 'fall' : airborne ? 'air'
        : braking ? 'brake' : sprinting ? 'sprint' : walking ? 'walk' : 'idle';
    if (mode !== avatar.mode) {
      avatar.activeTransition = transitions[`${avatar.mode}>${mode}`] || null;
      avatar.transitionElapsed = 0;
      avatar.transitionName = avatar.activeTransition ? avatar.activeTransition.name : null;
      avatar.mode = mode;
    }
    let transitionPose = {};
    if (avatar.activeTransition) {
      avatar.transitionElapsed += delta;
      transitionPose = sampleTransition(
        avatar.activeTransition,
        avatar.transitionElapsed / avatar.activeTransition.duration
      );
      if (avatar.transitionElapsed >= avatar.activeTransition.duration) {
        avatar.activeTransition = null;
        avatar.transitionName = null;
      }
    }
    avatar.transitionPose = transitionPose;
    const transition = 1 - Math.exp(-14 * delta);
    avatar.walkStrength += ((walking ? 1 : 0) - avatar.walkStrength) * transition;
    avatar.sprintStrength += ((sprinting ? 1 : 0) - avatar.sprintStrength) * transition;
    avatar.jumpStrength += ((jumping ? 1 : 0) - avatar.jumpStrength) * transition;
    avatar.fallStrength += ((falling ? 1 : 0) - avatar.fallStrength) * transition;
    avatar.airStrength += ((weightless ? 1 : 0) - avatar.airStrength) * transition;
    avatar.flightStrength += ((flying ? 1 : 0) - avatar.flightStrength) * transition;
    avatar.miningStrength += ((state.mining && !swimming && !floating ? 1 : 0) - avatar.miningStrength) * transition;
    avatar.swimStrength += ((swimming ? 1 : 0) - avatar.swimStrength) * transition;
    avatar.floatStrength += ((floating ? 1 : 0) - avatar.floatStrength) * transition;
    avatar.crouchStrength += ((crouching ? 1 : 0) - avatar.crouchStrength) * transition;
    const walk = avatar.walkStrength;
    const run = avatar.sprintStrength;
    const onGround = state.grounded !== false;
    const jump = onGround ? 0 : avatar.jumpStrength;
    const fall = onGround ? 0 : avatar.fallStrength;
    const air = onGround ? 0 : avatar.airStrength;
    const flight = avatar.flightStrength;
    const swim = avatar.swimStrength;
    const float = avatar.floatStrength;
    const crouch = avatar.crouchStrength;
    const mining = avatar.miningStrength;
    if (state.mining && !swimming && !floating) avatar.miningPhase += delta * Math.PI * 2 / 0.32;
    else avatar.miningPhase = 0;
    const idle = 1 - Math.max(walk, run, jump, fall, air, flight, swim, float, crouch, mining);
    const horizontalSpeed = Number.isFinite(state.horizontalSpeed)
      ? Math.max(0, Math.min(12, state.horizontalSpeed)) : null;
    const targetCycleRate = swimming ? 6.5 : floating ? (moving ? 4.5 : 1.4)
      : sprinting ? (horizontalSpeed === null ? 18 : horizontalSpeed * Math.PI * 2 / 2.2)
        : walking ? (horizontalSpeed === null ? 9.5 - 4.5 * crouch : horizontalSpeed * Math.PI * 2 / 2.6)
          : flying ? 3 : 1.1;
    avatar.cycleRate += (targetCycleRate - avatar.cycleRate) * (1 - Math.exp(-10 * delta));
    avatar.phase += delta * avatar.cycleRate;
    const cycle = Math.sin(avatar.phase);
    const swimCycle = Math.sin(avatar.phase + Math.sin(avatar.phase * 2) * 0.28);
    const breath = Math.sin(avatar.phase * 0.45);

    const targetPitch = -Math.PI / 2 * swim - 0.1 * float - 0.12 * run - 0.28 * crouch + 0.16 * jump + 0.08 * air - 0.1 * fall + 0.08 * flight +
      0.12 * landingAnticipation +
      Math.max(0, -forwardMove) * 0.08 * walk +
      -0.18 * headImpact +
      (transitionPose.pitch || 0);
    avatar.pose.rotation.x += (targetPitch - avatar.pose.rotation.x) * transition;
    const targetYaw = cycle * 0.04 * (run + float) + Math.sin(avatar.phase * 0.35) * 0.025 * walk +
      strafeMove * 0.07 * (walk + run);
    avatar.pose.rotation.y += (targetYaw - avatar.pose.rotation.y) * transition;
    const targetRoll = cycle * (0.055 * run + 0.035 * walk) + Math.sin(avatar.phase * 0.5) * 0.055 * float -
      strafeMove * 0.1 * (walk + run) +
      (transitionPose.roll || 0);
    avatar.pose.rotation.z += (targetRoll - avatar.pose.rotation.z) * transition;
    const bob = Math.abs(cycle) * (0.022 * walk + 0.042 * run) +
      swim * (0.012 + Math.abs(swimCycle) * (moving ? 0.025 : 0.01)) +
      float * (0.025 + breath * 0.03) + idle * breath * 0.01 + flight * breath * 0.012 + jump * 0.025 + air * 0.016 - fall * 0.018 -
      landingAnticipation * 0.025 +
      (transitionPose.bob || 0);
    const targetScaleY = 1 + (transitionPose.squash || 0) - landingAnticipation * 0.09 - crouch * 0.08;
    avatar.pose.scale.y += (targetScaleY - avatar.pose.scale.y) * transition;
    avatar.pose.position.y += (targetScaleY + Math.max(0, bob) - crouch * 0.12 - avatar.pose.position.y) * transition;

    const armSwing = -cycle * (0.68 * walk * (1 - 0.55 * crouch) + 1.05 * run) * forwardMove;
    const sideArmSwing = cycle * (0.16 * walk + 0.2 * run) * strafeMove;
    const airCycle = Math.sin(avatar.airPhase);
    const armCounter = Math.cos(avatar.airPhase);
    const fallWobble = (0.01 + fallSeverity * 0.2) * fallHeightScale;
    const swimArm = Math.sin(avatar.phase + Math.sin(avatar.phase * 2) * 0.25);
    const floatStroke = moving ? Math.sin(avatar.phase * 0.7) * 0.2 : Math.sin(avatar.phase * 0.5) * 0.04;
    let rightArmX = armSwing * (1 - swim) + swim * (-0.65 + swimArm * 0.62) +
      float * (-0.12 + floatStroke) + mining * (-1.05 + Math.sin(avatar.miningPhase) * 0.4) +
      0.4 * jump + 0.18 * air - 0.45 * fall - 0.18 * flight - 0.2 * crouch -
      0.65 * headImpact +
      armCounter * (0.1 * jump + 0.08 * air + fallWobble * fall) + sideArmSwing + (transitionPose.rightArm || 0);
    let leftArmX = -armSwing * (1 - swim) + swim * (-0.65 - swimArm * 0.62) +
      float * (-0.12 - floatStroke) + 0.4 * jump + 0.18 * air - 0.45 * fall - 0.18 * flight - 0.2 * crouch -
      0.65 * headImpact -
      armCounter * (0.1 * jump + 0.08 * air + fallWobble * fall) - sideArmSwing +
      (transitionPose.leftArm || 0);
    const armSplay = 0.035 * walk + 0.07 * run + 0.06 * float + 0.32 * jump + 0.42 * air +
      (0.56 + 0.16 * fallSeverity) * fall + 0.48 * flight +
      (moving ? 0 : 0.04 * swim);
    const armFlutter = airCycle * fallWobble * 0.5 * fall;
    let rightArmZ = armSplay + sideArmSwing + armFlutter + (transitionPose.rightArmSplay || 0);
    let leftArmZ = -armSplay - sideArmSwing - armFlutter - (transitionPose.leftArmSplay || 0);
    const legKick = swim * (moving ? 0.48 : 0.19);
    const floatKick = float * (moving ? 0.28 : 0.1);
    const airLegKick = airCycle * (0.14 * jump + 0.12 * air + fallWobble * 1.4 * fall);
    const forwardRun = run * Math.max(0, forwardMove);
    const backwardRun = run * Math.min(0, forwardMove);
    const rightRunLeg = (0.12 + Math.min(0, cycle) * 1.35) * forwardRun + 0.95 * cycle * backwardRun;
    const leftRunLeg = (0.12 + Math.min(0, -cycle) * 1.35) * forwardRun - 0.95 * cycle * backwardRun;
    const rightLegX = cycle * 0.72 * walk * (1 - 0.5 * crouch) * forwardMove + 0.25 * crouch + rightRunLeg + Math.sin(avatar.phase + Math.PI) * legKick +
      Math.sin(avatar.phase * 0.6) * floatKick - 0.18 * jump + 0.04 * air + 0.22 * fall - 0.08 * flight +
      airLegKick + landingAnticipation * 0.42 +
      (transitionPose.rightLeg || 0);
    const leftLegX = -cycle * 0.72 * walk * (1 - 0.5 * crouch) * forwardMove + 0.25 * crouch + leftRunLeg + Math.sin(avatar.phase) * legKick +
      Math.sin(avatar.phase * 0.6 + Math.PI) * floatKick - 0.18 * jump + 0.04 * air + 0.22 * fall - 0.08 * flight -
      airLegKick + landingAnticipation * 0.42 +
      (transitionPose.leftLeg || 0);
    const sideLegSwing = cycle * (0.24 * walk + 0.3 * run) * strafeMove;
    const legSplay = 0.025 * walk + 0.05 * run + 0.17 * jump + 0.26 * air +
      (0.32 + 0.12 * fallSeverity) * fall + 0.05 * flight;
    const legFlutter = armCounter * fallWobble * 0.35 * fall;
    const headNod = idle * breath * 0.035 - run * 0.045 * Math.abs(cycle);
    let aimYaw = Number.isFinite(state.aimYaw) ? state.aimYaw : 0;
    let aimPitch = Number.isFinite(state.aimPitch) ? state.aimPitch : 0;
    const aimDirection = state.aimDirection;
    const hasAimDirection = aimDirection &&
      Number.isFinite(aimDirection.x) && Number.isFinite(aimDirection.y) &&
      Number.isFinite(aimDirection.z) &&
      Math.hypot(aimDirection.x, aimDirection.y, aimDirection.z) > 0.0001;
    if (hasAimDirection) {
      const parentRotation = avatar.root.quaternion.clone().multiply(avatar.pose.quaternion).invert();
      const localDirection = new THREE.Vector3(
        aimDirection.x, aimDirection.y, aimDirection.z
      ).normalize().applyQuaternion(parentRotation);
      aimYaw = Math.atan2(-localDirection.x, -localDirection.z);
      aimPitch = Math.atan2(localDirection.y, Math.hypot(localDirection.x, localDirection.z));
    }
    const limbTransition = 1 - Math.exp(-36 * delta);
    if (customAnimations) avatar.limbs.head.rotation.order = 'XYZ';
    for (const [name, x, y, z] of [
      ['right_arm', rightArmX, swim * Math.sin(avatar.phase + 0.5) * 0.12, rightArmZ],
      ['left_arm', leftArmX, -swim * Math.sin(avatar.phase + 0.5) * 0.12, leftArmZ],
      ['right_leg', rightLegX, 0, legSplay - sideLegSwing + legFlutter + (transitionPose.rightLegSplay || 0)],
      ['left_leg', leftLegX, 0, -legSplay + sideLegSwing - legFlutter - (transitionPose.leftLegSplay || 0)],
      ['head', (hasAimDirection ? aimPitch : headNod + aimPitch) - 0.35 * headImpact, aimYaw, 0]
    ]) {
      const limb = avatar.limbs[name];
      const blend = name === 'head' ? transition : limbTransition;
      limb.rotation.x += (x - limb.rotation.x) * blend;
      limb.rotation.y += (y - limb.rotation.y) * blend;
      limb.rotation.z += (z - limb.rotation.z) * blend;
    }
    if (customAnimations) {
      for (const [name, object] of Object.entries({
        root: avatar.animationRoot, waist: avatar.animationWaist, ...avatar.limbs
      })) {
        object.position.fromArray(avatar.animationRest[name].position);
        object.scale.fromArray(avatar.animationRest[name].scale);
      }
      avatar.animationRoot.rotation.set(0, 0, 0);
      avatar.animationWaist.rotation.set(0, 0, 0);
      avatar.limbs.body.rotation.set(0, 0, 0);
    }
    const facingYaw = Number.isFinite(state.facingYaw) ? state.facingYaw : null;
    const yawDelta = facingYaw !== null && avatar.lastFacingYaw !== null
      ? Math.atan2(Math.sin(facingYaw - avatar.lastFacingYaw), Math.cos(facingYaw - avatar.lastFacingYaw)) : 0;
    if (facingYaw !== null) avatar.lastFacingYaw = facingYaw;
    const turning = !moving && !airborne && !swimming && !floating && !flying &&
      !crouching && !state.mining && !state.headHit && Math.abs(yawDelta) > 0.0001;
    const turnName = turning ? (yawDelta < 0 ? 'step_right' : 'step_left') : null;
    if (moving || airborne || swimming || floating || flying || crouching || state.mining || state.headHit ||
        (turnName && avatar.turnAnimationName && turnName !== avatar.turnAnimationName)) {
      avatar.turnAnimationName = null;
      avatar.turnAnimationTime = 0;
    }
    if (avatar.turnAnimationName && avatar.turnAnimationTime >= customAnimations[avatar.turnAnimationName].length) {
      avatar.turnAnimationName = null;
      avatar.turnAnimationTime = 0;
      avatar.customAnimationMode = null;
    }
    if (!avatar.turnAnimationName && turnName && customAnimations && customAnimations[turnName]) {
      avatar.turnAnimationName = turnName;
      avatar.turnAnimationTime = 0;
    }
    let customMode = mode;
    if (airborne) customMode = avatar.customAirborneFromJump ? 'jump' : null;
    else if (moving && !swimming && !floating && !flying && !braking &&
        Math.abs(strafeMove) > Math.abs(forwardMove)) {
      const sideMode = strafeMove > 0 ? 'sidestep_right' : 'sidestep_left';
      if (customAnimations && customAnimations[sideMode]) customMode = sideMode;
    } else if (avatar.turnAnimationName) customMode = avatar.turnAnimationName;
    const baseClip = customAnimations && customAnimations[customMode];
    const actionName = avatar.pendingCustomAction || requestedAction;
    const actionClip = actionName && customAnimations && customAnimations[actionName];
    const miningAction = ['axe_chopping', 'pickaxe_mining', 'fist_mine',
      'axe_mining_right', 'axe_mining_left', 'mine_right', 'mine_left'].includes(actionName);
    const useBaseCustom = baseClip && !state.mining && !crouching && !state.headHit;
    const useActionCustom = actionClip && !state.headHit &&
      (!state.mining || miningAction) && (!crouching || actionName === 'sneaking');
    avatar.customAnimationRightArm = false;
    avatar.customAnimationLeftArm = false;
    if (useBaseCustom || useActionCustom) {
      avatar.pose.rotation.set(0, 0, 0);
      avatar.pose.position.set(0, 1, 0);
      avatar.pose.scale.set(1, 1, 1);
    }
    if (!useBaseCustom) {
      avatar.customAnimationMode = null;
      avatar.customAnimationTime = 0;
      avatar.customAnimationBlend = 0;
    } else {
      if (avatar.customAnimationMode !== customMode) {
        avatar.customAnimationMode = customMode;
        avatar.customAnimationTime = 0;
        avatar.customAnimationBlend = 0;
      }
      const time = baseClip.loop ? avatar.customAnimationTime % baseClip.length
        : Math.min(avatar.customAnimationTime, baseClip.length);
      avatar.customAnimationBlend = Math.min(1, avatar.customAnimationBlend + delta / 0.15);
      avatar.customAnimationRightArm = applyCustomClip(
        avatar, baseClip, time, avatar.customAnimationBlend, hasAimDirection
      ) || avatar.customAnimationRightArm;
      avatar.customAnimationLeftArm = !!baseClip.channels.left_arm;
      avatar.customAnimationTime += delta;
      if (customMode === avatar.turnAnimationName) avatar.turnAnimationTime += delta;
    }
    if (!useActionCustom) {
      avatar.customAnimationAction = null;
      avatar.customAnimationActionTime = 0;
      avatar.customAnimationActionBlend = 0;
    } else {
      if (avatar.customAnimationAction !== actionName) {
        avatar.customAnimationAction = actionName;
        avatar.customAnimationActionTime = 0;
        avatar.customAnimationActionBlend = 0;
      }
      const time = actionClip.loop ? avatar.customAnimationActionTime % actionClip.length
        : Math.min(avatar.customAnimationActionTime, actionClip.length);
      avatar.customAnimationActionBlend = Math.min(1, avatar.customAnimationActionBlend + delta / 0.15);
      avatar.customAnimationRightArm = applyCustomClip(
        avatar, actionClip, time, avatar.customAnimationActionBlend, hasAimDirection
      ) || avatar.customAnimationRightArm;
      avatar.customAnimationLeftArm = !!actionClip.channels.left_arm || avatar.customAnimationLeftArm;
      avatar.customAnimationActionTime += delta;
      if (actionName === avatar.pendingCustomAction) {
        avatar.pendingCustomActionTime += delta;
        if (avatar.pendingCustomActionTime >= actionClip.length) {
          avatar.pendingCustomAction = null;
          avatar.pendingCustomActionTime = 0;
        }
      }
    }
    if (customAnimations) {
      avatar.armTargetX = [avatar.limbs.right_arm.position.x, avatar.limbs.left_arm.position.x];
      if (hasAimDirection) {
        const parent = avatar.limbs.head.parent;
        parent.updateWorldMatrix(true, false);
        const localDirection = new THREE.Vector3(aimDirection.x, aimDirection.y, aimDirection.z)
          .normalize().applyQuaternion(parent.getWorldQuaternion(new THREE.Quaternion()).invert());
        avatar.limbs.head.rotation.order = 'YXZ';
        avatar.limbs.head.rotation.x = Math.atan2(localDirection.y, Math.hypot(localDirection.x, localDirection.z));
        avatar.limbs.head.rotation.y = Math.atan2(-localDirection.x, -localDirection.z);
        avatar.limbs.head.rotation.z = 0;
      }
    }
  }

  function setFacingYaw(avatar, yaw) {
    avatar.root.rotation.set(0, Number.isFinite(yaw) ? yaw : 0, 0);
  }

  function constrainArms(avatar, isSolidBlockAt, dt) {
    const arms = [avatar.limbs.right_arm, avatar.limbs.left_arm];
    const bounds = new THREE.Box3();
    const solids = new Map();
    const intersectsSolid = arm => {
      avatar.root.updateWorldMatrix(true, true);
      bounds.setFromObject(arm);
      for (let x = Math.floor(bounds.min.x); x < Math.ceil(bounds.max.x); x++) {
        for (let y = Math.floor(bounds.min.y); y < Math.ceil(bounds.max.y); y++) {
          for (let z = Math.floor(bounds.min.z); z < Math.ceil(bounds.max.z); z++) {
            const key = `${x},${y},${z}`;
            if (!solids.has(key)) solids.set(key, isSolidBlockAt(x, y, z));
            if (solids.get(key)) return true;
          }
        }
      }
      return false;
    };
    const blend = 1 - Math.exp(-14 * Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1)));
    arms.forEach((arm, index) => {
      arm.position.x += (avatar.armTargetX[index] - arm.position.x) * blend;
    });
    if (arms.some(intersectsSolid)) {
      // Find a clear relaxed pose first, then restore as much animation as fits.
      const rotations = arms.map(arm => arm.rotation.clone());
      for (const arm of arms) arm.rotation.set(0, 0, 0);
      if (arms.some(intersectsSolid)) {
        const positions = arms.map(arm => arm.position.x);
        const innerPositions = arms.map((arm, index) => {
          const rest = avatar.armTargetX[index];
          return rest - Math.sign(rest) * Math.min(0.06, Math.abs(rest));
        });
        arms.forEach((arm, index) => {
          if (intersectsSolid(arm)) arm.position.x = innerPositions[index];
        });
        if (arms.some(intersectsSolid)) {
          const pitch = avatar.pose.rotation.x, roll = avatar.pose.rotation.z;
          avatar.pose.rotation.x = 0;
          avatar.pose.rotation.z = 0;
          if (!arms.some(intersectsSolid)) {
            let low = 0, high = 1;
            for (let i = 0; i < 8; i++) {
              const middle = (low + high) / 2;
              avatar.pose.rotation.x = pitch * middle;
              avatar.pose.rotation.z = roll * middle;
              if (arms.some(intersectsSolid)) high = middle;
              else low = middle;
            }
            avatar.pose.rotation.x = pitch * low;
            avatar.pose.rotation.z = roll * low;
          }
        }
        arms.forEach((arm, index) => {
          if (arm.position.x !== innerPositions[index] || intersectsSolid(arm)) return;
          let low = 0, high = 1;
          for (let i = 0; i < 8; i++) {
            const middle = (low + high) / 2;
            arm.position.x = innerPositions[index] + (positions[index] - innerPositions[index]) * middle;
            if (intersectsSolid(arm)) high = middle;
            else low = middle;
          }
          arm.position.x = innerPositions[index] + (positions[index] - innerPositions[index]) * low;
        });
      }

      arms.forEach((arm, index) => {
        if (intersectsSolid(arm)) return;
        let low = 0, high = 1;
        const target = rotations[index];
        for (let i = 0; i < 8; i++) {
          const middle = (low + high) / 2;
          arm.rotation.set(target.x * middle, target.y * middle, target.z * middle);
          if (intersectsSolid(arm)) high = middle;
          else low = middle;
        }
        arm.rotation.set(target.x * low, target.y * low, target.z * low);
      });
    }

  }

  function setShadowOnly(avatar, shadowOnly) {
    if (avatar.shadowOnly === shadowOnly) return;
    avatar.root.traverse(object => {
      if (object.isMesh) object.material = shadowOnly ? shadowOnlyMaterial : material;
    });
    avatar.shadowOnly = shadowOnly;
  }

  return { create, createFirstPersonArm, setFacingYaw, setShadowOnly, constrainArms, update, waterPose: createPlayerAvatarFactory.waterPose };
});
