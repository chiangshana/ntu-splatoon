/**
 * 新手教學：第一次玩的人，一步一步帶他把基本的玩法做一次
 *
 * 每一步都是「真的去做一次」才算，不是按「下一步」就過。做到了後端會馬上通知（tutorial:updated），
 * 全部做完解鎖成就「🎓 新手畢業」，大螢幕會說歡迎新玩家
 *
 * 這裡寫的是「要做什麼」，至於在畫面上「怎麼做」（按哪個按鈕）每個前端不一樣，前端自己寫
 * （2D demo 頁寫在 public/demo.js 的 tutorialHow）
 *
 * 想加新的一步：在 TUTORIAL_STEPS 加一個，再到 stepsDone 寫什麼時候算做到
 * （除了「標記」，其他的都是看這個人累計噴了什麼，所以以前就做過的人，噴下一發的時候會一起算做到）
 *
 * 這裡只做計算、不碰資料庫，測試在 test/tutorial.test.ts
 */

export const TUTORIAL_STEPS = [
  { id: "shoot", emoji: "🎯", title: "噴第一發", text: "對一棟建築噴一發漆彈，它就會從 1 樓開始變成你們隊的顏色", walking: false },
  { id: "switch", emoji: "🔁", title: "換一棟塗", text: "同一個人不能連打同一棟，換一棟塗。一棟要塗 5 層才算佔領，找隊友接力最快", walking: false },
  { id: "bomb", emoji: "💣", title: "丟超大水彈", text: "超大水彈比較貴，但落點周圍的建築會一次全部塗一層", walking: false },
  { id: "trail", emoji: "👟", title: "邊走邊噴", text: "開著 GPS 走路，地上會留下走路軌跡，也算分", walking: true },
  { id: "ping", emoji: "📍", title: "叫隊友過來", text: "在地圖上標一個地方給隊友看：來這裡、一起打這裡", walking: false },
] as const;

export type TutorialStepId = (typeof TUTORIAL_STEPS)[number]["id"];
export type TutorialStep = (typeof TUTORIAL_STEPS)[number];

/**
 * 現在要教哪幾步。walking 是「真的拿手機走路玩」（config 的 allowDemoFreePaint 是 false）
 * 在教室裡點地圖玩的時候不會走路，就不教「邊走邊噴」
 */
export function tutorialSteps(walking: boolean): TutorialStep[] {
  return TUTORIAL_STEPS.filter((s) => walking || !s.walking);
}

/** 這個人累計噴過的東西（每一局加起來） */
export interface ShotHistory {
  buildings: number; // 打中過幾棟不同的建築
  bombs: number; // 丟過幾顆超大水彈
  trails: number; // 留過幾個走路軌跡
}

/** 照累計的紀錄，哪幾步已經算做到了（「標記」不在這裡，標的時候直接算） */
export function stepsDone(h: ShotHistory): TutorialStepId[] {
  const done: TutorialStepId[] = [];
  if (h.buildings >= 1) done.push("shoot");
  if (h.buildings >= 2) done.push("switch");
  if (h.bombs >= 1) done.push("bomb");
  if (h.trails >= 1) done.push("trail");
  return done;
}

/** 是不是要教的每一步都做到了 */
export function allDone(done: Set<string>, walking: boolean): boolean {
  return tutorialSteps(walking).every((s) => done.has(s.id));
}
