// === 恐怖體驗擴充：3D 聲音、感官 AI、新玩法 ===
const Horror = (() => {
  const $ = (id) => document.getElementById(id);
  const hardPlus = () => difficulty === 'hard' || difficulty === 'nightmare';
  const pick = (easy, normal, hard, nightmare) => ({ easy, normal, hard, nightmare })[difficulty];
  const rand = (a, b) => a + Math.random() * (b - a);
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const forward = () => ({ x: -Math.sin(player.yaw), z: -Math.cos(player.yaw) });
  const CAMP = { x: 0, z: -44 };
  const NOTE_SPOTS = [[3, 19], [-14, 7], [15, -6], [-4, -30]];
  const NOTE_TEXT = [
    '牠聽得見奔跑聲。走路，不要跑。',
    '哭聲如果連續三次一模一樣——別過去。',
    '燈照著牠，牠就不敢動。一直照著就安全了。',
    '牠離開樹洞以後，先默數到五。'
  ];
  let S = null, notes = [], campMesh = null, extraTrees = [], logMesh = null, removedHollow = null;
  const held = { crank: false, breath: false, soothe: false };

  // ---------- 聲音 ----------
  let amb = null;
  const ready = () => audioEnabled && audioCtx && audioCtx.state === 'running';
  const out = () => audioFilter || audioCtx.destination;

  function blocked(a, b) { // 兩點之間是否隔著樹
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz || 1;
    return trees.some((t) => {
      const k = ((t.x - a.x) * dx + (t.z - a.z) * dz) / len2;
      return k > 0.08 && k < 0.92 && Math.hypot(a.x + dx * k - t.x, a.z + dz * k - t.z) < t.trunkR;
    });
  }

  function spatial(pos, height = 1.5) { // 回傳一個位於世界座標的聲音輸入點
    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = blocked(player.pos, pos) ? 750 : 14000;
    const p = audioCtx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 4; p.rolloffFactor = 1.1; p.maxDistance = 70;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = height; p.positionZ.value = pos.z; }
    else p.setPosition(pos.x, height, pos.z);
    lp.connect(p); p.connect(out());
    return lp;
  }

  function syncListener() {
    if (!audioCtx) return;
    const l = audioCtx.listener, f = forward();
    if (l.positionX) {
      l.positionX.value = player.pos.x; l.positionY.value = 1.6; l.positionZ.value = player.pos.z;
      l.forwardX.value = f.x; l.forwardY.value = 0; l.forwardZ.value = f.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(player.pos.x, 1.6, player.pos.z);
      l.setOrientation(f.x, 0, f.z, 0, 1, 0);
    }
  }

  function noiseBuf(dur, decay = true) {
    const n = Math.floor(audioCtx.sampleRate * dur);
    const b = audioCtx.createBuffer(1, n, audioCtx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (decay ? 1 - i / n : 1);
    return b;
  }

  function burst(dest, type, freq, dur, vol, delay = 0, swell = false) {
    const t = audioCtx.currentTime + delay;
    const src = audioCtx.createBufferSource(); src.buffer = noiseBuf(dur, !swell);
    const f = audioCtx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = audioCtx.createGain();
    if (swell) {
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + dur * 0.45);
      g.gain.linearRampToValueAtTime(0.001, t + dur);
    } else g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(dest); src.start(t);
  }

  function step(pos, vol, freq = 130, delay = 0) {
    if (!ready()) return;
    const dest = spatial(pos, 0.2);
    burst(dest, 'lowpass', freq, 0.16, vol, delay);
    burst(dest, 'bandpass', 1900, 0.07, vol * 0.18, delay + 0.02);
  }

  // 奶龍哭聲。mimic=true 時三聲完全相同，尾音下墜
  function cry(pos, mimic) {
    if (!ready()) return;
    const dest = spatial(pos, 1);
    const base = mimic ? 700 : rand(660, 780);
    let t = audioCtx.currentTime;
    for (let i = 0; i < 3; i++) {
      const dur = mimic ? 0.36 : rand(0.22, 0.45);
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(base * (mimic ? 1 : rand(0.93, 1.08)), t);
      o.frequency.linearRampToValueAtTime(base * 1.18, t + dur * 0.35);
      o.frequency.linearRampToValueAtTime(base * (mimic ? 0.55 : rand(0.85, 1)), t + dur);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.3, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
      t += mimic ? 0.55 : rand(0.45, 0.85);
    }
  }

  function startAmbience() {
    if (amb || !ready()) return;
    const src = audioCtx.createBufferSource(); src.buffer = noiseBuf(3, false); src.loop = true;
    const f = audioCtx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    const g = audioCtx.createGain(); g.gain.value = 0;
    const lfo = audioCtx.createOscillator(), lg = audioCtx.createGain();
    lfo.frequency.value = 0.09; lg.gain.value = 140;
    lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    src.connect(f); f.connect(g); g.connect(out()); src.start();
    amb = { g };
  }
  function setAmbience(v, speed) {
    if (amb) amb.g.gain.setTargetAtTime(v, audioCtx.currentTime, speed);
  }
  function chirp() {
    const a = rand(0, Math.PI * 2);
    const dest = spatial({ x: player.pos.x + Math.cos(a) * 7, z: player.pos.z + Math.sin(a) * 7 }, 0.3);
    const f = rand(3900, 4700);
    for (let i = 0; i < 3; i++) {
      const t = audioCtx.currentTime + i * 0.07;
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.05);
    }
  }

  // ---------- 奶蛙感官 AI ----------
  const brain = { state: 'patrol', t: 0, lost: 0, goal: new THREE.Vector3() };
  function setState(s, t = 0) { brain.state = s; brain.t = t; }

  function canSee(dist) {
    const base = hardPlus() ? 21 : pick(15, 18);
    let range = base * (player.lightOn ? 1.42 : 0.6) * (player.crouching ? 0.7 : 1);
    if (dist > range) return false;
    const dx = (player.pos.x - naiwaState.pos.x) / (dist || 1), dz = (player.pos.z - naiwaState.pos.z) / (dist || 1);
    const facing = dx * Math.sin(naiwaState.yaw) + dz * Math.cos(naiwaState.yaw);
    if (dist > 4.5 && facing < pick(0.5, 0.35, 0.2, 0.05)) return false;
    return !blocked(naiwaState.pos, player.pos);
  }

  function investigate(point, error = 0) {
    brain.goal.set(point.x + rand(-error, error), 0, point.z + rand(-error, error));
    setState('search', pick(4, 6, 10, 14));
    naiwaState.target.copy(brain.goal);
  }

  // 回傳本幀的移動速度
  function think(dt, dist, activeLure, speed) {
    const external = naiwaState.mode === 'chase' && brain.state !== 'chase';
    const threshold = hardPlus() ? 45 : 68;
    if (activeLure && !(brain.state === 'chase' && dist < 5)) {
      setState('lure'); naiwaState.mode = 'lure'; naiwaState.target.copy(activeLure.pos);
      return speed;
    }
    if (rookieProtectionActive || player.hidingIn) {
      // 躲藏中交給樹洞巡邏邏輯決定目的地
      if (brain.state !== 'patrol') { setState('patrol'); }
      naiwaState.mode = 'patrol';
    } else if (brain.state === 'mimic') {
      naiwaState.mode = 'patrol';
      naiwaState.target.copy(naiwaState.pos);
      if (dist < 9) brain.t += dt;
      if (brain.t > 2 || dist < 4) { S.mimic = null; investigate(player.pos); }
      return speed;
    } else {
      const sees = canSee(dist);
      const hears = player.noise > threshold || (held.crank && dist < 22);
      // 紙條的謊言：一直照著牠只會激怒牠
      const f = forward();
      const lit = player.lightOn && dist < 13 && !blocked(player.pos, naiwaState.pos) &&
        ((naiwaState.pos.x - player.pos.x) * f.x + (naiwaState.pos.z - player.pos.z) * f.z) / (dist || 1) > 0.9;
      S.litTime = lit ? S.litTime + dt : 0;
      if (brain.state === 'chase') {
        brain.lost = sees || hears ? 0 : brain.lost + dt;
        if (brain.lost > pick(1, 2, 3.5, 5.5)) investigate(naiwaState.target);
        else if (sees || hears) naiwaState.target.copy(player.pos);
      } else if (S.litTime > 2 || (sees && dist < 6)) {
        setState('chase'); brain.lost = 0;
      } else if (sees) {
        if (brain.state !== 'suspect') setState('suspect', pick(1.8, 1.2, 0.8, 0.5));
        brain.t -= dt;
        naiwaState.yaw = Math.atan2(player.pos.x - naiwaState.pos.x, player.pos.z - naiwaState.pos.z);
        naiwaState.target.copy(naiwaState.pos);
        if (brain.t <= 0) { setState('chase'); brain.lost = 0; }
      } else if (external) {
        investigate(naiwaState.target);
      } else if (hears) {
        investigate(player.pos, pick(6, 5, 3, 1.5));
      } else if (brain.state === 'suspect') {
        investigate(player.pos, 3);
      }
      if (brain.state === 'chase') {
        naiwaState.mode = 'chase';
        if (brain.lost === 0) naiwaState.target.copy(player.pos);
        return speed + pick(0.9, 1.2, 1.0, 1.0);
      }
      naiwaState.mode = 'patrol';
      if (brain.state === 'search') {
        brain.t -= dt;
        if (flat(naiwaState.pos, naiwaState.target) < 2.2) {
          naiwaState.target.set(brain.goal.x + rand(-8, 8), 0, brain.goal.z + rand(-8, 8));
        }
        if (brain.t <= 0) setState('patrol');
        return speed + 0.3;
      }
      if (brain.state === 'lure') setState('patrol');
    }
    if (flat(naiwaState.target, naiwaState.pos) < 2.2) {
      const a = rand(0, Math.PI * 2), r = rand(8, WORLD_RADIUS - 8);
      // 開場兩分鐘多半在遠處遊蕩
      const near = survivalTime > 120 || Math.random() < 0.2;
      naiwaState.target.set(Math.cos(a) * (near ? r : WORLD_RADIUS - 10), 0, Math.sin(a) * (near ? r : WORLD_RADIUS - 10));
    }
    return speed;
  }

  // ---------- 場景物件 ----------
  function initScene3D() {
    notes = NOTE_SPOTS.map(([x, z], i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.7), new THREE.MeshBasicMaterial({ color: 0xd9c69f, side: THREE.DoubleSide }));
      m.position.set(x, 0.55, z); scene.add(m);
      return { i, x, z, mesh: m, read: false };
    });
    campMesh = new THREE.Mesh(new THREE.RingGeometry(1.8, 2.2, 32), new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }));
    campMesh.rotation.x = -Math.PI / 2; campMesh.position.set(CAMP.x, 0.06, CAMP.z);
    campMesh.visible = false; scene.add(campMesh);
  }
  const reserved = (x, z) => NOTE_SPOTS.concat([[CAMP.x, CAMP.z], [-16, 18], [18, 12], [-22, -16], [20, -22],
    [0, 12], [-24, 10], [22, 6], [-18, -28], [16, -30], [-30, -6], [28, -14], [-10, -34], [12, 24], [-28, 22],
    [32, 16], [-14, 12], [8, -18], [-22, -10], [24, -26], [0, -24]]).some(([a, b]) => Math.hypot(x - a, z - b) < 3.2);

  function restoreForest() {
    if (logMesh) { scene.remove(logMesh); logMesh = null; }
    extraTrees.forEach((t) => { const i = trees.indexOf(t); if (i >= 0) trees.splice(i, 1); });
    extraTrees = [];
    if (removedHollow) { hollows.push(removedHollow); removedHollow.mesh.visible = true; removedHollow = null; }
  }
  const unseen = (p) => {
    const f = forward(), d = flat(p, player.pos);
    return d > 26 || (d > 10 && ((p.x - player.pos.x) * f.x + (p.z - player.pos.z) * f.z) < 0);
  };
  function crack(pos) {
    if (!ready()) return;
    const dest = spatial(pos, 1);
    burst(dest, 'bandpass', 700, 0.18, 0.9); burst(dest, 'lowpass', 180, 0.7, 1, 0.16);
  }
  function changeForest() {
    S.fog = 1 + Math.min(4, rescuedCount) * 0.06;
    if (rescuedCount >= 3 && !logMesh && unseen({ x: 0, z: 2 })) {
      logMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 11, 12), new THREE.MeshStandardMaterial({ color: 0x2a1b10, roughness: 1 }));
      logMesh.rotation.z = Math.PI / 2; logMesh.position.set(0, 0.6, 2); scene.add(logMesh);
      for (let x = -5; x <= 5; x += 1.25) {
        const t = { x, z: 2, trunkR: 0.75, mesh: logMesh };
        trees.push(t); extraTrees.push(t);
      }
      crack({ x: 0, z: 2 });
    }
    if (rescuedCount >= 4 && !removedHollow) {
      const i = hollows.findIndex((h) => h !== player.hidingIn && unseen(h.pos));
      if (i >= 0) {
        removedHollow = hollows.splice(i, 1)[0];
        removedHollow.mesh.visible = false;
        crack(removedHollow.pos);
      }
    }
  }

  // ---------- 紙條 ----------
  const nearNote = () => notes.find((n) => !n.read && flat(n, player.pos) < 3.2);
  function readNote(n) {
    n.read = true; n.mesh.visible = false;
    $('note-text').textContent = NOTE_TEXT[n.i];
    // 最後一筆字跡不同：假紙條
    $('note-text').style.fontStyle = n.i === 2 ? 'italic' : 'normal';
    $('note-card').classList.remove('hidden');
    S.noteTimer = 6;
  }

  // ---------- 抱奶龍（困難、惡夢） ----------
  function pickUp(n) {
    n.rescued = true; n.mesh.position.y = -100;
    S.carrying = n; S.unease = rand(18, 30); S.shiver = 0;
    campMesh.visible = true;
    showSubtitle('抱起來了。把牠送到北門前的光圈。', 3000, false);
  }
  function putDown() {
    const n = S.carrying; if (!n) return;
    S.carrying = null; S.shiver = 0;
    n.rescued = false;
    n.pos.set(player.pos.x, 0, player.pos.z); n.mesh.position.copy(n.pos);
    cry(n.pos, false);
    naiwaState.mode = 'chase'; naiwaState.target.copy(n.pos);
  }
  function carryUpdate(dt) {
    if (!S.carrying) return;
    if (flat(player.pos, CAMP) < 2.6) {
      const n = S.carrying; S.carrying = null; S.shiver = 0;
      completeRescue(n);
      return;
    }
    if (S.shiver > 0) {
      S.shiver -= dt * (held.soothe ? -1.5 : 1);
      if (held.soothe && S.shiver >= 3) { S.shiver = 0; S.unease = rand(20, 34); showSubtitle('牠安靜下來了。', 1500, false); }
      else if (S.shiver <= 0) {
        S.shiver = 0; S.unease = rand(16, 28);
        cry(player.pos, false);
        naiwaState.mode = 'chase'; naiwaState.target.copy(player.pos);
      }
    } else {
      S.unease -= dt;
      if (S.unease <= 0) {
        S.shiver = 3;
        showSubtitle('牠在發抖……按住「安撫」。', 2500, true);
        if (navigator.vibrate) navigator.vibrate([60, 60, 60]);
      }
    }
  }

  // ---------- 模仿求救 ----------
  function mimicUpdate(dt, dist) {
    if (S.mimic) {
      S.mimic.t -= dt; S.mimic.next -= dt;
      if (S.mimic.next <= 0) { S.mimic.next = 6; cry(naiwaState.pos, true); }
      if (S.mimic.t <= 0 || brain.state !== 'mimic') { S.mimic = null; if (brain.state === 'mimic') setState('patrol'); }
      return;
    }
    if (S.mimicLeft <= 0) return;
    S.mimicTimer -= dt;
    if (S.mimicTimer > 0 || brain.state !== 'patrol' || player.hidingIn || dist < 20 || !unseen(naiwaState.pos)) return;
    const f = forward();
    const x = player.pos.x - f.x * 22, z = player.pos.z - f.z * 22;
    if (Math.hypot(x, z) > WORLD_RADIUS - 6 || trees.some((t) => Math.hypot(x - t.x, z - t.z) < t.trunkR + 1)) return;
    naiwaState.pos.set(x, 0, z);
    naiwaState.yaw = Math.atan2(x - player.pos.x, z - player.pos.z); // 背對玩家
    naiwaState.target.copy(naiwaState.pos);
    setState('mimic');
    S.mimic = { t: 45, next: 0.5 };
    S.mimicLeft--; S.mimicTimer = rand(70, 120);
  }

  // ---------- 第二組腳步聲 ----------
  function echoUpdate(dt, moving) {
    if (S.echo === 'done') return;
    if (S.echo === null) {
      if (rescuedCount >= 3) S.echoWait -= dt;
      if (S.echoWait <= 0) { S.echo = 25; S.echoStep = 0; S.still = 0; S.wasMoving = false; }
      return;
    }
    S.echo -= dt;
    const f = forward();
    const behind = { x: player.pos.x - f.x * 3, z: player.pos.z - f.z * 3 };
    if (moving) {
      S.still = 0; S.echoStep -= dt;
      if (S.echoStep <= 0) { S.echoStep = 0.44; step(behind, 0.55, 190, 0.22); }
    } else {
      if (S.wasMoving) step(behind, 0.6, 190, 0.55); // 慢半拍才停
      S.still += dt;
      if (difficulty === 'nightmare' && S.still > 4) {
        S.still = 0; naiwaState.mode = 'chase'; naiwaState.target.copy(player.pos);
      }
    }
    S.wasMoving = moving;
    if (S.echo <= 0) S.echo = 'done';
  }

  // ---------- 憋氣與充電 ----------
  function breathUpdate(dt, dist) {
    S.peekTime = isNaiwaPeeking ? S.peekTime + dt : 0;
    if (!isNaiwaPeeking) S.gasped = false;
    const holding = held.breath && player.hidingIn && S.gasp <= 0;
    if (S.gasp > 0) S.gasp -= dt;
    if (holding) {
      S.breath = Math.max(0, S.breath - 16 * dt);
      if (S.breath === 0) {
        S.gasp = 2.5; S.gasped = true;
        playNoiseBurst(600, 0.6, 0.18);
        if (hollowPatrolCount > 0) hollowPatrolCount--;
      }
    } else S.breath = Math.min(100, S.breath + 25 * dt);
    if (player.hidingIn && !holding) {
      S.ownBreath -= dt;
      if (S.ownBreath <= 0) { S.ownBreath = dist < 10 ? 1.4 : 2.8; if (ready()) burst(out(), 'bandpass', 900, 0.7, dist < 10 ? 0.09 : 0.05, 0, true); }
    }
    $('breath-wrap').classList.toggle('hidden', !player.hidingIn);
    $('breath-bar').style.width = `${S.breath}%`;
  }
  // 查洞時沒憋住氣就會被發現（僅困難、惡夢）
  function breathBetrayed() {
    if (!S) return false;
    const holding = held.breath && S.gasp <= 0;
    return S.peekTime > 1.2 && (!holding || S.gasped);
  }
  function crankUpdate(dt) {
    if (!held.crank || player.hidingIn || player.battery >= 100) return;
    player.battery = Math.min(100, player.battery + (difficulty === 'nightmare' ? 7 : 10) * dt);
    pickedBatteryThisRun = true; lowBatWarned = player.battery < 18;
    player.noise = Math.max(player.noise, 60);
    S.tick -= dt;
    if (S.tick <= 0) { S.tick = 0.17; playNoiseBurst(1300, 0.04, 0.09); }
  }

  function updateButtons() {
    const show = (id, v) => $(id).classList.toggle('hidden', !v);
    show('btn-crank', !player.hidingIn);
    show('btn-breath', Boolean(player.hidingIn));
    show('btn-soothe', Boolean(S.carrying));
    show('btn-drop', Boolean(S.carrying) && !player.hidingIn);
  }

  // ---------- 生命週期 ----------
  function reset() {
    restoreForest();
    Object.keys(held).forEach((k) => { held[k] = false; });
    setState('patrol'); brain.lost = 0;
    S = {
      fog: 1, litTime: 0, noteTimer: 0, carrying: null, unease: 0, shiver: 0,
      mimic: null, mimicLeft: pick(0, 0, 1, 2), mimicTimer: rand(45, 90),
      echo: null, echoWait: rand(6, 20), echoStep: 0, still: 0, wasMoving: false,
      breath: 100, gasp: 0, gasped: false, peekTime: 0, ownBreath: 0, tick: 0,
      walk: 0, breathe: 1, chirp: 1, cry: 4
    };
    notes.forEach((n) => { n.read = false; n.mesh.visible = true; });
    if (campMesh) campMesh.visible = false;
  }

  function update(dt, dist, moving) {
    if (!S) return;
    syncListener();
    startAmbience();
    const close = dist < 15;
    setAmbience(close ? 0 : 0.11 - rescuedCount * 0.012, close ? 0.08 : 1.5);
    if (ready()) {
      S.chirp -= dt;
      if (S.chirp <= 0) { S.chirp = rand(0.5, 1.6) + rescuedCount * 0.4; if (!close) chirp(); }
      const phase = Math.floor(naiwaState.walkPhase / Math.PI);
      if (phase !== S.walk) { S.walk = phase; if (dist < 40) step(naiwaState.pos, brain.state === 'chase' ? 1 : 0.7); }
      S.breathe -= dt;
      if (S.breathe <= 0) {
        S.breathe = brain.state === 'chase' ? 0.9 : 2.8;
        if (dist < 18 && !S.mimic) burst(spatial(naiwaState.pos, 3), 'bandpass', 420, brain.state === 'chase' ? 0.6 : 1.4, 0.8, 0, true);
      }
      S.cry -= dt;
      if (S.cry <= 0) {
        S.cry = rand(6, 11);
        const n = nailongs.find((m) => !m.rescued && flat(m.pos, player.pos) < 22);
        if (n) cry(n.pos, false);
      }
    }
    breathUpdate(dt, dist);
    crankUpdate(dt);
    carryUpdate(dt);
    mimicUpdate(dt, dist);
    echoUpdate(dt, moving);
    changeForest();
    if (S.noteTimer > 0 && (S.noteTimer -= dt) <= 0) $('note-card').classList.add('hidden');
    updateButtons();
  }

  function idle() { setAmbience(0, 0.05); }
  function stop() {
    idle();
    Object.keys(held).forEach((k) => { held[k] = false; });
    ['note-card', 'breath-wrap'].forEach((id) => $(id).classList.add('hidden'));
  }

  function muteSubtitle(text) {
    const stateLines = ['它發現你了', '它正在趕來', '聲音遠去了'];
    const more = ['它不會再放你走', '別呼吸', '它似乎暫時', '奶蛙繞了幾圈', '有心跳聲', '它正湊在洞口', '等等……它安靜'];
    if (difficulty === 'hard') return stateLines.some((s) => text.startsWith(s));
    if (difficulty === 'nightmare') return stateLines.concat(more).some((s) => text.startsWith(s));
    return false;
  }

  // ---------- 按住型按鈕與鍵盤 ----------
  function bindHold(id, key) {
    const el = $(id);
    const on = (e) => { e.preventDefault(); e.stopPropagation(); ensureAudio(); held[key] = true; };
    const off = () => { held[key] = false; };
    el.addEventListener('touchstart', on, { passive: false });
    el.addEventListener('mousedown', on);
    ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach((n) => el.addEventListener(n, off));
  }
  bindHold('btn-crank', 'crank'); bindHold('btn-breath', 'breath'); bindHold('btn-soothe', 'soothe');
  const KEYMAP = { KeyR: 'crank', Space: 'breath', KeyV: 'soothe' };
  window.addEventListener('keydown', (e) => {
    if (KEYMAP[e.code]) { e.preventDefault(); held[KEYMAP[e.code]] = true; }
    if (e.code === 'KeyG' && gameState === 'playing') putDown();
  });
  window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) held[KEYMAP[e.code]] = false; });
  window.addEventListener('blur', () => Object.keys(held).forEach((k) => { held[k] = false; }));
  const drop = $('btn-drop');
  drop.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); putDown(); }, { passive: false });
  drop.addEventListener('click', putDown);

  return {
    held, brain, think, update, idle, stop, reset, initScene3D, reserved, muteSubtitle, spatial, blocked,
    nearNote, readNote, pickUp, breathBetrayed, investigate,
    get state() { return S; },
    get carrying() { return S && S.carrying; },
    get fog() { return S ? S.fog : 1; },
    crouchOffset: () => (brain.state === 'mimic' ? -1.2 : 0)
  };
})();
