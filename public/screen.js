// 大螢幕觀戰頁：投影在教室前面，大家看得到整個校園的戰況。不用登入
//
// 大概的流程：
// 1. 打開頁面 → boot()：拿隊伍、校園外框、建築形狀、這一局的畫布、角色清單、這局的任務，畫出來
// 2. 接上即時連線（觀戰模式，不用登入）：有人噴漆（canvas:painted）就更新地圖、分數、動態；
//    有人解鎖成就、完成任務、打倒大魔王也會放進動態
// 3. 一局結束（round:ended）：先把剛結束的那局快轉播一次（縮時回放，20 秒），再跳出結算，20 秒後自己收起來
//
// 右下角的 QR code：掃了會打開遊戲頁（有 3D 版就是 /play/，沒有就是 2D 的 /）
// 用這台電腦自己的網址（localhost）開的話，別人掃了連不到，要用終端機印的 Wi-Fi 網址或手機版網址開這頁
// 想指定 QR code 的網址也可以：screen.html?join=https://…
// 想重播以前的某一局（例如 demo 前先練習）：screen.html?replay=3
"use strict";

const RESULT_SHOW_MS = 20_000; // 結算畫面停多久
const REPLAY_MS = 20_000; // 縮時回放播多久（不管那局多長，都快轉成這麼久）
const FEED_MAX = 8; // 動態最多留幾條
const BOSS_BANNER_MS = 6000; // 打倒大魔王的大字停多久
const SPLAT_RADIUS = { SINGLE: 4, BOMB: 10, TRAIL: 3 }; // 水花在地圖上畫多大（像素）

const $ = (id) => document.getElementById(id);

const state = {
  teams: new Map(), // 隊伍 id → { name, color, joinable }
  emoji: new Map(), // 角色 id → emoji
  bonus: new Map(), // 建築 id → 塗滿加幾分（回放的時候算分數用）
  modePoints: { SINGLE: 1, BOMB: 3, TRAIL: 1 }, // 每種噴法的水花算幾分（拿到畫布的規則之後會換成後端的）
  buildings: new Map(), // 建築 id → 現在的狀態 { ownerTeamId, hp, maxHp, name }
  shapes: new Map(), // 建築 id → 地圖上那塊多邊形
  splats: [], // 地圖上的水花（舊的在前面）
  maxSplats: 600,
  round: null,
  missions: null, // 這局的任務 { roundId, missions: [{ id, text, completedBy }] }
  bosses: [], // 這局的大魔王 [{ buildingId, name, lat, lng, maxHp, bonusScore }]（播回放的時候換成那一局的）
  clockOffset: 0, // 伺服器的時鐘比這台電腦快幾毫秒
  resultTimer: null,
  bossBannerTimer: null,
  replaying: false, // 正在播縮時回放：這段時間地圖是舊的那局，新的一局的噴漆先不畫
  replayToken: 0, // 每開始播一次就 +1，播到一半又要播別的，舊的那個看到號碼變了就自己停
};

// ---- 地圖 ----

const map = L.map("map", { preferCanvas: true, zoomControl: false, zoomSnap: 0.25 });
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
}).addTo(map);
const splatLayer = L.layerGroup().addTo(map);
const bossLayer = L.layerGroup().addTo(map); // 大魔王的牌子

// 建築的樣子：白的是還沒人塗；有人塗就是那隊的顏色，塗越多層越濃；塗滿的外框加粗
// 大魔王的外框是虛線（還沒人塗是紫色的）。dashArray 一定要給，不然換局之後虛線會留著
function buildingStyle(s, id) {
  const color = s?.ownerTeamId ? teamColor(s.ownerTeamId) : null;
  const style = color
    ? { color, weight: s.hp >= s.maxHp ? 3 : 1.5, fillColor: color, fillOpacity: 0.25 + 0.65 * (s.hp / s.maxHp), dashArray: null }
    : { color: "#64748b", weight: 1, fillColor: "#e2e8f0", fillOpacity: 0.35, dashArray: null };
  if (bossOf(id)) return { ...style, color: color ?? "#a855f7", weight: 4, dashArray: "8 5" };
  return style;
}

function restyle(id) {
  state.shapes.get(id)?.setStyle(buildingStyle(state.buildings.get(id), id));
}

// 塗滿的那一下閃一下
function flash(id) {
  const shape = state.shapes.get(id);
  if (!shape) return;
  shape.setStyle({ weight: 8, color: "#ffffff" });
  setTimeout(() => restyle(id), 900);
}

function addSplat(s) {
  const marker = L.circleMarker([s.lat, s.lng], {
    radius: SPLAT_RADIUS[s.mode] ?? 4,
    stroke: false,
    fillColor: teamColor(s.teamId),
    fillOpacity: 0.85,
    interactive: false,
  }).addTo(splatLayer);
  state.splats.push(marker);
  // 太多會變慢，最舊的拿掉（跟遊戲裡一樣只留最新的那些）
  while (state.splats.length > state.maxSplats) splatLayer.removeLayer(state.splats.shift());
}

// 整張地圖變回白的（換新的一局、開始回放的時候）
function clearCanvas() {
  const old = [...state.buildings.keys()];
  state.buildings.clear();
  for (const id of old) restyle(id);
  splatLayer.clearLayers();
  state.splats = [];
}

// ---- 小工具 ----

const teamName = (id) => state.teams.get(id)?.name ?? id;
const bossOf = (id) => state.bosses.find((b) => b.buildingId === id);
const teamColor = (id) => state.teams.get(id)?.color ?? "#94a3b8";
const who = (p) => `${state.emoji.get(p.avatar) ?? ""} ${p.nickname}`.trim();
const mmss = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

async function getJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} 回傳 ${res.status}`);
  return res.json();
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// ---- 右邊的面板 ----

// 各隊分數，分數最多的排上面，長條的長度是跟第一名比
function renderScore(score) {
  const teams = [...score.teams].sort((a, b) => b.points - a.points);
  const top = Math.max(1, ...teams.map((t) => t.points));
  $("teams").replaceChildren(
    ...teams.map((t) => {
      const li = el("li");
      li.style.setProperty("--team", teamColor(t.id));
      const row = el("div", undefined, "row");
      row.append(el("span", teamName(t.id)), el("span", `${t.points} 分`, "points"));
      const bar = el("div", undefined, "bar");
      const fill = el("div", undefined, "fill");
      fill.style.width = `${(t.points / top) * 100}%`;
      bar.append(fill);
      li.append(row, bar, el("span", `佔領 ${t.capturedBuildings} 棟・水花 ${t.splatters} 個`, "sub"));
      return li;
    }),
  );
}

// 這局的任務，右邊是幾個人完成了
function renderMissions() {
  const list = state.missions?.missions ?? [];
  $("missions").replaceChildren(
    ...(list.length
      ? list.map((m) => {
          const li = el("li");
          const done = m.completedBy > 0;
          li.append(el("span", m.text), el("span", `${m.completedBy} 人完成`, done ? "count some" : "count"));
          return li;
        })
      : [el("li", "這局沒有任務")]),
  );
}

async function loadMissions() {
  state.missions = await getJson("/missions");
  renderMissions();
}

// 本局大魔王：左下角的卡片（誰的、幾層）跟地圖上的牌子
function renderBosses() {
  const bosses = state.bosses;
  $("bosses-card").hidden = bosses.length === 0;
  const now = (b) => state.buildings.get(b.buildingId) ?? { ownerTeamId: null, hp: 0, maxHp: b.maxHp };
  $("bosses").replaceChildren(
    ...bosses.map((b) => {
      const s = now(b);
      const li = el("li");
      li.style.setProperty("--team", s.ownerTeamId ? teamColor(s.ownerTeamId) : "#a855f7");
      const row = el("div", undefined, "row");
      const who = s.ownerTeamId ? `${teamName(s.ownerTeamId)} ${s.hp}/${s.maxHp}${s.hp >= s.maxHp ? " 🏁" : ""}` : `還沒人打 0/${b.maxHp}`;
      row.append(el("span", `👹 ${b.name}（+${b.bonusScore} 分）`), el("span", who, "count"));
      const bar = el("div", undefined, "bar");
      const fill = el("div", undefined, "fill");
      fill.style.width = `${Math.round((s.hp / s.maxHp) * 100)}%`;
      bar.append(fill);
      li.append(row, bar);
      return li;
    }),
  );
  bossLayer.clearLayers();
  for (const b of bosses) {
    if (b.lat === null) continue;
    const s = now(b);
    const tag = el("span", `👹 ${b.name} ${s.hp}/${s.maxHp}`, "boss-tag");
    tag.style.setProperty("--team", s.ownerTeamId ? teamColor(s.ownerTeamId) : "#a855f7");
    L.marker([b.lat, b.lng], {
      icon: L.divIcon({ className: "boss-marker", html: tag.outerHTML, iconSize: null }),
      interactive: false,
      keyboard: false,
    }).addTo(bossLayer);
  }
}

// 換成另一組大魔王（換局、開始播回放、播完回來）：舊的外框變回來、新的變虛線
function setBosses(list) {
  const old = state.bosses.map((b) => b.buildingId);
  state.bosses = list ?? [];
  for (const id of old) restyle(id);
  for (const b of state.bosses) restyle(b.buildingId);
  renderBosses();
}

// 打倒大魔王：地圖上面跳大字（動態那邊同一時間常常有好幾條，會被擠下去）
function bossBanner(text, teamId) {
  const box = $("boss-banner");
  box.textContent = text;
  box.style.setProperty("--team", teamColor(teamId));
  box.hidden = true;
  void box.offsetWidth; // 讓動畫重播
  box.hidden = false;
  clearTimeout(state.bossBannerTimer);
  state.bossBannerTimer = setTimeout(() => (box.hidden = true), BOSS_BANNER_MS);
}

// 動態講一下這局是哪幾隻
function announceBosses(roundId) {
  if (state.bosses.length === 0) return;
  feed(`👹 第 ${roundId} 局的大魔王：${state.bosses.map((b) => `「${b.name}」`).join("、")}，塗滿一隻加 ${state.bosses[0].bonusScore} 分！`);
}

// 動態加一條（新的在最上面）
function feed(text, teamId) {
  const list = $("feed");
  list.querySelector(".empty")?.remove();
  const li = el("li");
  if (teamId) li.style.setProperty("--team", teamColor(teamId));
  const now = new Date();
  li.append(el("span", `${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`, "time"), document.createTextNode(text));
  list.prepend(li);
  while (list.children.length > FEED_MAX) list.lastChild.remove();
}

function feedEmpty() {
  $("feed").replaceChildren(el("li", "等大家開始塗…", "empty"));
}

// 上面的倒數
function tickRound() {
  const r = state.round;
  if (!r) {
    $("round").textContent = "";
    return;
  }
  if (!r.endsAt) {
    $("round").textContent = `第 ${r.id} 局`;
    return;
  }
  const left = Math.max(0, new Date(r.endsAt).getTime() - (Date.now() + state.clockOffset));
  $("round").textContent = left > 0 ? `第 ${r.id} 局・剩 ${mmss(left)}` : `第 ${r.id} 局・結算中…`;
  $("round").classList.toggle("ending", left > 0 && left < 60_000);
}

async function loadRounds() {
  const r = await getJson("/rounds");
  state.round = r.current;
  state.clockOffset = new Date(r.now).getTime() - Date.now();
  tickRound();
  // 換局了但漏掉通知的話，任務也要換
  if (r.current && state.missions && state.missions.roundId !== r.current.id) await loadMissions().catch(() => {});
}

// ---- 畫布 ----

// 整張畫布重新拿一次（剛打開、斷線重連、新的一局、回放播完）
async function loadCanvas() {
  const canvas = await getJson("/map/canvas");
  if (state.replaying) return; // 拿回來的時候剛好開始播回放了，播完會再拿一次
  state.maxSplats = canvas.rules?.maxActiveSplatters ?? state.maxSplats;
  for (const [mode, rule] of Object.entries(canvas.rules?.modes ?? {})) state.modePoints[mode] = rule.points;
  clearCanvas();
  for (const b of canvas.buildings) state.buildings.set(b.buildingId, b);
  for (const id of state.buildings.keys()) restyle(id);
  for (const s of canvas.splatters) addSplat(s);
  setBosses(canvas.bosses);
  renderScore(canvas.score);
}

// 有人噴了一發：畫水花、更新建築、分數，值得講的事情放進動態
function onPainted(p) {
  // 正在播回放：地圖上是剛結束的那局，新的一局先不畫（播完會整張重新拿）
  if (state.replaying) return;
  if (state.round && p.roundId < state.round.id) return; // 上一局的，晚到了
  if (state.round && p.roundId > state.round.id) {
    // 已經是新的一局了，可是這邊漏掉了結算的通知：整張重新拿
    loadRounds().then(loadCanvas).catch(() => {});
    return;
  }
  addSplat(p.splatter);
  if (p.splatter.mode === "BOMB") feed(`${who(p)}（${teamName(p.teamId)}）丟了一顆超大水彈！`, p.teamId);
  let bossTouched = false;
  for (const b of p.updatedBuildings) {
    const before = state.buildings.get(b.buildingId);
    state.buildings.set(b.buildingId, b);
    restyle(b.buildingId);
    const nowFull = b.ownerTeamId && b.hp >= b.maxHp;
    const wasFull = before?.ownerTeamId === b.ownerTeamId && before.hp >= before.maxHp;
    const boss = bossOf(b.buildingId);
    if (boss) {
      bossTouched = true;
      if (nowFull && !wasFull) {
        flash(b.buildingId);
        feed(`👹 ${who(p)}（${teamName(p.teamId)}）打倒了大魔王「${b.name}」！${teamName(p.teamId)} +${boss.bonusScore} 分`, p.teamId);
        bossBanner(`👹 ${teamName(p.teamId)}打倒了大魔王「${b.name}」！ +${boss.bonusScore} 分`, p.teamId);
      } else if (before && before.hp >= before.maxHp && b.hp < b.maxHp) {
        feed(`👹 ${who(p)}（${teamName(p.teamId)}）把大魔王「${b.name}」洗掉一層，${teamName(before.ownerTeamId)}的佔領沒了`, p.teamId);
      }
      continue;
    }
    if (nowFull && !wasFull) {
      flash(b.buildingId);
      feed(`${who(p)}（${teamName(p.teamId)}）塗滿了「${b.name}」！`, p.teamId);
    } else if (!b.ownerTeamId && before?.ownerTeamId) {
      feed(`${who(p)}（${teamName(p.teamId)}）把「${b.name}」洗回白的`, p.teamId);
    }
  }
  if (bossTouched) renderBosses();
  renderScore(p.score);
}

// ---- 成就、任務 ----

function onAchievement(p) {
  const a = p.achievement;
  // 做完新手教學的人特別歡迎一下（剛掃 QR code 進來的同學會看到自己上大螢幕）
  if (a.id === "graduate") feed(`🎓 歡迎新玩家 ${who(p)}（${teamName(p.teamId)}）！做完新手教學，正式加入戰局`, p.teamId);
  else if (a.id === "boss_slayer") return; // 「打倒了大魔王」那條已經講是誰了，不要再講一次
  else feed(`${who(p)}（${teamName(p.teamId)}）解鎖成就 ${a.emoji}「${a.name}」`, p.teamId);
}

function onMission(p) {
  feed(`${who(p)}（${teamName(p.teamId)}）完成任務「${p.mission.text}」`, p.teamId);
  const m = state.missions?.roundId === p.roundId && state.missions.missions.find((x) => x.id === p.mission.id);
  if (m) {
    m.completedBy++;
    renderMissions();
  }
}

// ---- 縮時回放 ----
//
// 後端的 GET /rounds/:id/replay 給一整局的水花跟建築被打中的每一下（格式寫在 src/domain/replay.ts）
// 這裡把整局快轉成 REPLAY_MS 這麼久：每一格畫面看「現在播到這局的第幾毫秒」，把那之前的東西都畫上去
// 右邊的分數也照播到的地方重新算，長條會一起長

// 播到一半的分數：水花照噴法算分、塗滿的建築加分（跟後端 domain/paint.ts 的 scoreTeams 一樣的算法）
// 那局的大魔王照那局存的分數加（data.bosses）
function replayScore(data, counts) {
  const captured = new Map();
  for (const [id, b] of state.buildings) {
    if (b.ownerTeamId && b.hp >= b.maxHp) {
      const c = captured.get(b.ownerTeamId) ?? { n: 0, bonus: 0 };
      c.n++;
      c.bonus += bossOf(id)?.bonusScore ?? state.bonus.get(id) ?? 5;
      captured.set(b.ownerTeamId, c);
    }
  }
  return {
    teams: data.teams
      .map((t) => {
        const c = counts.get(t.id) ?? { splatters: 0, points: 0 };
        const cap = captured.get(t.id) ?? { n: 0, bonus: 0 };
        return { id: t.id, splatters: c.splatters, capturedBuildings: cap.n, points: c.points + cap.bonus };
      })
      // 以前的隊伍（舊的紅隊、藍隊）有分數才列
      .filter((t) => state.teams.get(t.id)?.joinable !== false || t.points > 0),
  };
}

/**
 * 播第 roundId 局的縮時回放，播完回傳那局的資料（裡面有 result）
 * 播到一半被新的回放蓋掉的話回傳 null；那局什麼都沒有（沒人噴漆）就不播，直接回傳
 */
async function playReplay(roundId) {
  const token = ++state.replayToken;
  // 上一個回放還在播的話，它下一格畫面就會自己停；這裡先把畫面收回來，免得拿不到資料的時候卡在回放
  state.replaying = false;
  $("replay").hidden = true;
  const data = await getJson(`/rounds/${roundId}/replay`);
  if (token !== state.replayToken) return null;
  if (data.splatters.length === 0 && data.hits.length === 0) return data;
  for (const t of data.teams) if (!state.teams.has(t.id)) state.teams.set(t.id, t);

  state.replaying = true;
  clearCanvas();
  setBosses(data.bosses ?? []); // 地圖上換成那一局的大魔王（播完 loadCanvas 會換回現在的）
  const counts = new Map(); // 隊伍 id → { splatters, points }
  renderScore(replayScore(data, counts));
  $("replay-title").textContent = `第 ${data.roundId} 局縮時回放`;
  $("replay").hidden = false;

  let si = 0; // 水花播到第幾個
  let hi = 0; // 建築紀錄播到第幾個
  let bossChanged = false; // 這一格畫面有沒有大魔王被打到（有的話卡片跟牌子要更新）
  let lastScoreAt = 0;
  const started = performance.now();
  await new Promise((resolve) => {
    const frame = (now) => {
      if (token !== state.replayToken) return resolve();
      const progress = Math.min(1, Math.max(0, (now - started) / REPLAY_MS));
      const t = progress * data.durationMs;
      for (; si < data.splatters.length && data.splatters[si][0] <= t; si++) {
        const [, lat, lng, team, mode] = data.splatters[si];
        const teamId = data.teams[team].id;
        const modeName = data.modes[mode];
        addSplat({ lat, lng, teamId, mode: modeName });
        const c = counts.get(teamId) ?? { splatters: 0, points: 0 };
        c.splatters++;
        c.points += state.modePoints[modeName] ?? 1;
        counts.set(teamId, c);
      }
      for (; hi < data.hits.length && data.hits[hi][0] <= t; hi++) {
        const [, building, owner, hp, maxHp, captured] = data.hits[hi];
        const id = data.buildings[building];
        state.buildings.set(id, { ownerTeamId: owner === -1 ? null : data.teams[owner].id, hp, maxHp });
        restyle(id);
        if (captured) flash(id);
        if (bossOf(id)) bossChanged = true;
      }
      if (bossChanged) {
        bossChanged = false;
        renderBosses();
      }
      $("replay-fill").style.width = `${progress * 100}%`;
      $("replay-clock").textContent = `${mmss(t)} / ${mmss(data.durationMs)}`;
      if (now - lastScoreAt > 250 || progress === 1) {
        lastScoreAt = now;
        renderScore(replayScore(data, counts));
      }
      if (progress < 1) requestAnimationFrame(frame);
      else setTimeout(resolve, 1500); // 播完停在最後的樣子一下
    };
    requestAnimationFrame(frame);
  });
  if (token !== state.replayToken) return null;
  $("replay").hidden = true;
  state.replaying = false;
  return data;
}

// ---- 結算 ----

function showResult(roundId, result) {
  const byPoints = result.decidedBy === "points";
  $("result-round").textContent = `第 ${roundId} 局結束`;
  $("result-winner").textContent = result.winnerTeamId ? `${teamName(result.winnerTeamId)}贏了！` : "平手！";
  $("result-winner").style.color = result.winnerTeamId ? teamColor(result.winnerTeamId) : "";
  const teams = [...(result.teams ?? [])].sort((a, b) => (byPoints ? b.points - a.points : b.cells - a.cells));
  $("result-teams").replaceChildren(
    ...teams.map((t) => {
      const li = el("li");
      li.style.setProperty("--team", teamColor(t.id));
      li.append(el("span", teamName(t.id)), el("span", byPoints ? `${t.points ?? 0} 分` : `${t.cells ?? 0} 格`));
      return li;
    }),
  );
  const bosses = result.bosses ?? [];
  $("result-bosses").hidden = bosses.length === 0;
  $("result-bosses").textContent =
    "👹 " + bosses.map((b) => (b.captured ? `大魔王「${b.name}」被${teamName(b.ownerTeamId)}打倒了` : `大魔王「${b.name}」沒人打倒`)).join("・");
  const mvp = byPoints ? (result.canvasMvp ?? []) : (result.mvp ?? []);
  const medals = ["🥇", "🥈", "🥉"];
  $("result-mvp").replaceChildren(
    ...(mvp.length
      ? mvp.map((m, i) => el("li", `${medals[i] ?? ""} ${m.nickname}（${teamName(m.teamId)}）${byPoints ? `${m.points} 分` : `${m.cells} 格`}`))
      : [el("li", "這局沒有人塗色")]),
  );
  $("result").hidden = false;
  clearTimeout(state.resultTimer);
  state.resultTimer = setTimeout(() => ($("result").hidden = true), RESULT_SHOW_MS);
}

// 一局結束：先播剛結束那局的縮時回放，再跳結算，然後地圖換成新的一局（白的）
async function onRoundEnded(p) {
  const { round, next } = p;
  state.round = next;
  tickRound();
  feedEmpty();
  loadMissions().catch(() => {});

  let data;
  try {
    data = await playReplay(round.id);
  } catch {
    data = undefined; // 拿不到回放就直接跳結算
  }
  if (data === null) return; // 播到一半又有一局結束了（主持人連按），交給新的那個
  showResult(round.id, round.result ?? {});
  await loadCanvas().catch(() => {});
  announceBosses(next.id);
}

// 網址帶 ?replay=3 就重播第 3 局（demo 前練習用），播完跳那局的結算
async function replayFromUrl() {
  const id = Number(new URLSearchParams(location.search).get("replay"));
  if (!Number.isInteger(id) || id <= 0) return;
  const data = await playReplay(id).catch((err) => {
    feed(`第 ${id} 局的回放拿不到：${err.message}`);
    return null;
  });
  if (!data) return;
  if (data.result) showResult(id, data.result);
  await loadCanvas().catch(() => {});
}

// ---- 掃我加入 ----

async function setupJoin() {
  const given = new URLSearchParams(location.search).get("join");
  let url;
  if (given && /^https?:\/\/[\x21-\x7e]+$/.test(given)) {
    url = given;
  } else {
    // 有 3D 版（public/play/）就讓大家進 3D 版
    const hasPlay = await fetch("/play/index.html", { method: "HEAD" }).then((r) => r.ok).catch(() => false);
    url = new URL(hasPlay ? "/play/" : "/", location.origin).href;
  }
  $("join-url").textContent = url;
  $("qr").src = `/qr.svg?text=${encodeURIComponent(url)}`;
  $("qr").onerror = () => ($("qr").hidden = true); // 產生不了 QR code 就只顯示網址
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  if (local) {
    $("join-warn").hidden = false;
    $("join-warn").textContent = "這是這台電腦自己的網址，別人掃了連不到。請用終端機印的 Wi-Fi 網址或手機版網址打開這一頁";
  }
}

// ---- 開始 ----

async function boot() {
  const [grid, boundary, buildingData, avatars] = await Promise.all([
    getJson("/map/grid"),
    getJson("/map/boundary"),
    getJson("/map/buildings"),
    getJson("/avatars").catch(() => ({ avatars: [] })),
  ]);
  for (const t of grid.teams) state.teams.set(t.id, t);
  for (const a of avatars.avatars) state.emoji.set(a.id, a.emoji);
  for (const f of buildingData.features) state.bonus.set(f.properties.id, f.properties.bonusScore ?? 5);

  const outline = L.geoJSON(boundary, {
    style: { color: "#e2e8f0", weight: 2, dashArray: "6 4", fill: false },
    interactive: false,
  }).addTo(map);
  map.fitBounds(outline.getBounds(), { padding: [16, 16] });
  L.geoJSON(buildingData, {
    interactive: false,
    style: (f) => buildingStyle(state.buildings.get(f.properties.id), f.properties.id),
    onEachFeature: (f, layer) => state.shapes.set(f.properties.id, layer),
  }).addTo(map);

  feedEmpty();
  await Promise.all([loadCanvas(), loadRounds(), setupJoin(), loadMissions().catch(() => renderMissions())]);
  if (state.round) announceBosses(state.round.id);
  setInterval(tickRound, 250);
  // 每分鐘對一次時間跟現在第幾局（萬一漏掉了結算的通知）
  setInterval(() => loadRounds().catch(() => {}), 60_000);

  const socket = io({ auth: { spectator: true } });
  socket.on("canvas:painted", onPainted);
  socket.on("round:ended", onRoundEnded);
  socket.on("achievement:unlocked", onAchievement);
  socket.on("mission:completed", onMission);
  // 斷線重連之後整張重新拿，中間漏掉的就補回來了
  let connectedBefore = false;
  socket.on("connect", () => {
    if (connectedBefore) {
      loadCanvas().catch(() => {});
      loadMissions().catch(() => {});
    }
    connectedBefore = true;
  });

  void replayFromUrl();
}

$("result").addEventListener("click", () => ($("result").hidden = true));

boot().catch((err) => {
  $("round").textContent = `載入失敗：${err.message}，重新整理再試一次`;
});
