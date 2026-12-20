// AI 判讀那一層：把報告的文字（checks.js 整理好的 facts，不含封面與圖片）送到中間程式，換回項目。
// 每一種判讀對應《作業規範》第六節的哪一條，寫在 MAP；中間程式只回「哪一種、在哪裡、引哪一句、看到什麼」。
import { AI_ENDPOINT, AI_PER_HOUR, AI_UNTIL } from './config.js';

export const AI_ON = !!AI_ENDPOINT;

const MAP = {
  outline_keyword: [1, 'B', '第 1 部分〈要點只有關鍵字、不是句子〉'],
  outline_no_judgment: [1, 'B', '第 1 部分〈第 3 段沒有第一人稱的判斷〉'],
  compare_vague: [4, 'B', '第 4 部分〈理由空泛（只寫「比較好」「不錯」）〉'],
  label_mismatch: [6, 'B', '第 6 部分〈修訂未標類別〉（類別要標對）'],
  revision_cosmetic: [6, 'B', '第 6 部分〈沒開追蹤修訂，或整段重貼看不出改了哪裡〉'],
  extra_no_reason: [6, 'B', '第 6 部分〈有 [加料] 但未說明接受或刪除的理由〉'],
  answer_off_topic: [7, 'B', '第 7 部分〈心得 4 題有沒回答的，每題 -1〉'],
  unmarked_extra: [6, 'N', '規範第四節第 6 部分：AI 寫了大綱沒有的東西要標 [加料]'],
};
const WHY = {
  origin: '這個網頁不在中間程式允許的來源裡（請告訴老師）',
  quota: '', // 用中間程式回的說明
  too_big: '報告的文字太長，送不出去（請告訴老師）',
  refused: 'AI 這次拒絕回答（題目可能碰到它的安全限制）。規則檢查的結果不受影響',
  truncated: 'AI 的回答被截斷了，請再試一次',
  unparsed: 'AI 的回答格式不對，請再試一次',
  key: '中間程式的金鑰有問題（請告訴老師）',
  busy: 'AI 服務現在太忙，請過一兩分鐘再試',
  credit: '讀意思的那一層（AI）現在不能用：老師那邊的帳號額度用完了，請告訴老師。規則檢查的結果不受影響',
  limit: '讀意思的那一層（AI）現在不能用：老師那邊的帳號到了支出上限，請告訴老師。規則檢查的結果不受影響',
  api: 'AI 服務出錯了，請過一兩分鐘再試；一直不行請告訴老師。規則檢查的結果不受影響',
  error: '中間程式出錯了，請過一兩分鐘再試',
};

// 現在的使用限制：{ perHour, until, ended }。問得到中間程式就用它回的，問不到用 config.js 的。
export async function aiInfo() {
  const fallback = { perHour: AI_PER_HOUR, until: AI_UNTIL, ended: Date.now() > Date.parse(`${AI_UNTIL}T23:59:59+08:00`) };
  try {
    const out = await (await fetch(AI_ENDPOINT, { method: 'GET' })).json();
    return out && out.ok ? { perHour: out.perHour, until: out.until, ended: !!out.ended } : fallback;
  } catch { return fallback; }
}

function clientId() {
  try {
    let id = localStorage.getItem('selfcheck-client');
    if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); localStorage.setItem('selfcheck-client', id); }
    return id;
  } catch { return 'no-storage-' + Math.random().toString(36).slice(2, 12); }
}

// 回傳 { ok:true, items:[{id,part,level,msg,rule,ai:true}] } 或 { ok:false, msg }
// clues＝規則層「只有線索」的項目，請 AI 一起複查；回來的 reviews 是 { 代號: {verdict, why} }
export async function aiCheck(facts, clues = []) {
  let res;
  try {
    res = await fetch(AI_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Client-Id': clientId() }, body: JSON.stringify({ facts, clues }) });
  } catch { return { ok: false, msg: '連不到中間程式（網路斷了，或這個網路擋掉了）' }; }
  let out;
  try { out = JSON.parse((await res.text()).trim()); } catch { return { ok: false, msg: '中間程式回的內容讀不懂，請再試一次' }; }
  if (!out.ok && out.reason === 'ended') return { ok: false, ended: true, msg: '' };
  if (!out.ok) return { ok: false, msg: (out.reason === 'quota' && out.msg) || WHY[out.reason] || '沒有成功，請再試一次' };
  const items = (out.items || []).filter((it) => MAP[it.check]).map((it, i) => {
    const [part, level, rule] = MAP[it.check];
    return { id: `ai-${it.check}-${i}`, part, level, rule, ai: true, msg: `${it.where}：「${it.quote}」——${it.why}` };
  });
  const reviews = {};
  for (const v of out.reviews || []) reviews[v.id] = { verdict: v.verdict, why: v.why };
  return { ok: true, items, reviews };
}
