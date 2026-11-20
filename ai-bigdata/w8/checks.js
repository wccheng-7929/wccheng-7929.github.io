// 規則檢查：對照《作業規範_2026.md》第六節的扣分項，加上報告各部分互相對照。
// 每一項輸出 { id, part, level, msg, rule }
//   level 'X' = 工具讀不到（找不到模板的標題／欄位名稱／表格；不是判沒交，請改回模板的樣子再丟一次）
//         'A' = 查得出來的事實　'B' = 只有線索，請學生自己確認　'N' = 提醒（不在扣分表）
import { TEMPLATE_TEXTS } from './template_texts.js';

const TPL = new Set(TEMPLATE_TEXTS);
export const norm = (s) => (s || '').replace(/[\s　]+/g, '');
const bare = (s) => norm(s).replace(/[，。、；：？！「」『』（）()\[\]【】［］,.;:?!"'“”‘’\-—–…·・/／%％]/g, '');
const len = (s) => norm(s).length;
const isTpl = (t) => TPL.has(norm(t));
const live = (t) => (isTpl(t) ? '' : (t || '').trim());           // 模板原文一律當成沒填
const short = (s, n = 18) => { const t = (s || '').trim().replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n) + '…' : t; };

function grams(s) { const b = bare(s); const g = new Set(); for (let i = 0; i < b.length - 1; i++) g.add(b.slice(i, i + 2)); return g; }
// 兩段文字「照順序都有」的字數（最長共同子序列）。用來算：刪掉的字有多少又原樣加回來
export function lcs(a, b) {
  const n = a.length, m = b.length;
  if (!n || !m) return 0;
  let prev = new Uint16Array(m + 1), cur = new Uint16Array(m + 1);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    [prev, cur] = [cur, prev];
  }
  return prev[m];
}
// a 的內容有多少比例出現在 b 裡（0~1）
export function cover(a, b) {
  const ga = grams(a); if (!ga.size) return 1;
  const gb = grams(b); let hit = 0;
  for (const g of ga) if (gb.has(g)) hit++;
  return hit / ga.size;
}

// ---------- 把整份文件切成各部分 ----------
// 只認標題的「文字」，不認樣式，也不要求照順序出現（順序不對另外提醒，內容照樣檢查）。
// 「確定是標題」＝套了標題樣式，或「第 N 部分」後面接的是模板原本的名稱；
// 只是一行以「第 N 部分」開頭的短句，要位置合理才算（免得把心得裡的一句話當成標題）。
const PART_NAME = { 1: '內容大綱', 2: 'AI生圖', 3: 'AI生大綱', 4: '大綱比較', 5: 'AI潤飾成文章', 6: '修訂與查核', 7: '心得' };
function splitParts(blocks) {
  const sure = {}, maybe = {};
  const idx = {};
  blocks.forEach((b, i) => {
    if (b.type !== 'p') return;
    const t = norm(b.text);
    const styled = /^(heading|標題|title)/i.test(b.style);
    if (!styled && t.length > 24) return;
    const m = /^第([1-7１-７一二三四五六七])部分[:：]?(.*)$/.exec(t);
    if (m) {
      const k = '1234567'.indexOf(m[1]) + 1 || '１２３４５６７'.indexOf(m[1]) + 1 || '一二三四五六七'.indexOf(m[1]) + 1;
      if (styled || m[2].startsWith(PART_NAME[k].slice(0, 2))) { if (!(k in sure)) sure[k] = i; }
      else (maybe[k] = maybe[k] || []).push(i);
    } else if (/^AI使用揭露表/.test(t) && !('D' in idx)) idx.D = i;
    else if (/^第8週自檢清單/.test(t) && !('S' in idx)) idx.S = i;
  });
  Object.assign(idx, sure);
  for (let k = 1; k <= 7; k++) {
    if (k in idx || !maybe[k]) continue;
    let lo = -1, hi = Infinity;
    for (let j = 1; j < k; j++) if (j in idx) lo = Math.max(lo, idx[j]);
    for (let j = k + 1; j <= 7; j++) if (j in idx) hi = Math.min(hi, idx[j]);
    const pos = maybe[k].find((i) => i > lo && i < hi);
    if (pos !== undefined) idx[k] = pos;
  }
  if ('D' in idx && !Object.keys(idx).some((k) => /^[1-7]$/.test(k))) delete idx.D;
  const order = Object.entries(idx).sort((a, b) => a[1] - b[1]);
  const parts = { cover: blocks.slice(0, order.length ? order[0][1] : blocks.length) };
  order.forEach(([k, i], n) => {
    parts[k] = { head: blocks[i], blocks: blocks.slice(i + 1, n + 1 < order.length ? order[n + 1][1] : blocks.length) };
  });
  parts.seq = order.map(([k]) => k);
  return parts;
}

// 依「欄位標籤」把一個部分再切開。標籤同一行後面的字算進該欄位。
function regions(blocks, markers) {
  const out = {}; let cur = null;
  for (const b of blocks) {
    if (b.type === 'p') {
      const raw = b.text.trim();
      const hit = markers.find(([key, re]) => !(key in out) && re.test(raw));
      if (hit) {
        const rest = raw.replace(hit[1], '').replace(/^[\s　:：]+/, '');
        cur = out[hit[0]] = { head: b, inline: isTpl(raw) ? '' : rest, blocks: [] };
        continue;
      }
    }
    if (cur) cur.blocks.push(b);
  }
  return out;
}
const paras = (r) => (r ? r.blocks.filter((b) => b.type === 'p') : []);
const lines = (r) => (r ? [r.inline, ...paras(r).map((p) => live(p.text))].filter((t) => t && t.trim()) : []);
const textOf = (r) => lines(r).join('\n');
const tables = (blocks) => blocks.filter((b) => b.type === 'tbl');
const allText = (blocks) => blocks.map((b) => (b.type === 'p' ? b.text : b.rows.map((r) => r.map((c) => c.text).join(' ')).join('\n'))).join('\n');

const SEG = [
  ['s1', /^(一|第一段)\s*[、.．:：]/],
  ['s2', /^(二|第二段)\s*[、.．:：]/],
  ['s3', /^(三|第三段)\s*[、.．:：]/],
];
function outline(blocks, extra = []) {
  const r = regions(blocks, [...SEG, ...extra]);
  const segs = ['s1', 's2', 's3'].map((k) => r[k] && {
    title: live(r[k].head.text),
    bullets: paras(r[k]).map((p) => live(p.text)).filter(Boolean),
  });
  return { segs, r };
}

// ---------- 連結 ----------
const URL_RE = /https?:\/\/[^\s<>"'，。）)」]+/g;
function linksIn(r) {
  if (!r) return [];
  const set = new Set();
  for (const p of [r.head, ...paras(r)]) {
    (p.links || []).forEach((u) => set.add(u));
    (p.text.match(URL_RE) || []).forEach((u) => set.add(u));
  }
  return [...set];
}
const SHARE = [/chatgpt\.com\/share\//, /chat\.openai\.com\/share\//, /claude\.ai\/share\//, /gemini\.google\.com\/share\//, /g\.co\/gemini\/share\//, /copilot\.microsoft\.com\/shares?\//];
const PRIVATE = [/chatgpt\.com\/(c|g)\//, /chat\.openai\.com\/c\//, /claude\.ai\/chat\//, /gemini\.google\.com\/app/, /gemini\.google\.com\/u\//];
function linkCheck(urls, part, add, id) {
  if (!urls.length) return;
  for (const u of urls) {
    if (SHARE.some((re) => re.test(u))) continue;
    if (PRIVATE.some((re) => re.test(u))) add(id + '-private', part, 'B', `對話連結是只有你自己登入才打得開的網址（${short(u, 40)}），不是「分享」產生的連結`, `第 ${part} 部分〈缺 prompt 原文或對話連結（連結無效同）〉`);
    else add(id + '-unknown', part, 'B', `對話連結（${short(u, 40)}）工具認不出是哪個 AI 的分享連結，請用無痕視窗確認打得開`, `第 ${part} 部分〈缺 prompt 原文或對話連結（連結無效同）〉`);
  }
}

const RESULT = (t) => {
  const s = norm(t);
  const ok = /[✓✔]|正確/.test(s), fix = /△|需修正|部分正確|不精確/.test(s), bad = /[✗✘×]|錯誤|不存在|編造/.test(s);
  if ((ok ? 1 : 0) + (fix ? 1 : 0) + (bad ? 1 : 0) !== 1) return ok || fix || bad ? '?' : '';
  return ok ? 'ok' : fix ? 'fix' : 'bad';
};
const LABEL = /(事實|邏輯|專業|加料)/;
const FILLER = /^(無|没有|沒有|同上|如上|略|none|n\/?a|x|-+|—+|。|\.)$/i;

// ---------- 主檢查 ----------
export function check(doc, fileName) {
  const items = [];
  const add = (id, part, level, msg, rule) => items.push({ id, part, level, msg, rule });
  const P = splitParts(doc.blocks);
  const NAMES = { 1: '內容大綱', 2: 'AI 生圖', 3: 'AI 生大綱', 4: '大綱比較', 5: 'AI 潤飾成文章', 6: '修訂與查核', 7: '心得' };

  // ===== 格式與繳交 =====
  if (fileName && !/^\d{6,10}_[^_\s].*\.docx$/i.test(fileName.trim())) {
    add('fmt-name', 0, 'A', `檔名是「${fileName}」，不是「學號_姓名.docx」`, '格式與繳交〈檔名不是 學號_姓名.docx〉');
  }
  // 'X' = 工具讀不到（找不到模板原本的標題、欄位名稱或表格）。這不是「沒交」，是請學生改回模板的樣子再丟一次。
  const RULEX = '格式與繳交〈標題與模板檔不一致〉';
  const missing = [1, 2, 3, 4, 5, 6, 7].filter((k) => !P[k]);
  if (missing.length) add('fmt-heading', 0, 'X', `找不到這幾個部分的標題：${missing.map((k) => `「第 ${k} 部分：${NAMES[k]}」`).join('、')}——標題被改掉或刪掉了，這幾個部分工具讀不到（不是判你沒交）`, RULEX);
  if (!P.D) add('fmt-heading-d', 0, 'X', '找不到「AI 使用揭露表」這個標題', RULEX);
  // 小標題或欄位名稱不見了：講明找不到，後面那一項就不查
  const lost = (r, key, part, label) => {
    if (r && r[key]) return false;
    add(`x-${part}-${key}`, part, 'X', `找不到「${label}」這一行——小標題或欄位名稱被改掉或刪掉了，這一項工具查不了`, RULEX);
    return true;
  };
  // 該是表格的地方沒有表格：底下有圖或有字，多半是改成截圖或文字了，工具讀不到
  const noTable = (blocks, id, part, label) => {
    const ps = blocks.filter((b) => b.type === 'p');
    const nImg = ps.reduce((n, p) => n + p.images.length, 0);
    const nTxt = ps.filter((p) => norm(live(p.text))).length;
    if (!nImg && !nTxt) return false;
    add(id, part, 'X', `「${label}」下面沒有 Word 表格（看到的是${nImg ? ` ${nImg} 張圖片` : ''}${nImg && nTxt ? '和' : ''}${nTxt ? ` ${nTxt} 行文字` : ''}）——表格如果改成截圖或文字，工具讀不到，請用模板原本的表格`, RULEX);
    return true;
  };
  const seq = P.seq.filter((k) => k !== 'S');
  const sorted = [...seq].sort((a, b) => (a === 'D' ? 8 : +a) - (b === 'D' ? 8 : +b));
  if (seq.join() !== sorted.join()) add('fmt-order', 0, 'N', `各部分的順序跟模板不一樣（現在是：${seq.map((k) => (k === 'D' ? '揭露表' : `第 ${k} 部分`)).join(' → ')}）——內容照樣檢查了，但模板第一頁寫了「順序不要動」`, '模板第一頁：每一部分的標題不要改、順序不要動');
  let run = 0, gaps = 0;
  for (const b of doc.blocks) {
    if (b.type === 'p' && !norm(b.text) && !b.images.length) { run++; if (run === 5) gaps++; } else run = 0;
  }
  if (gaps) add('fmt-blank', 0, 'B', `有 ${gaps} 處連續 5 行以上的空行`, '格式與繳交〈排版妨礙閱讀（空行過多、行距混亂）〉');

  // facts＝各部分抽出來的文字，給 AI 那一層讀意思用。刻意不放封面（姓名、學號）、檔名、圖片。
  const F = {};
  // ===== 第 1 部分 =====
  let o1 = null;
  if (P[1]) {
    o1 = outline(P[1].blocks, [['why', /^我為什麼這樣排/]]);
    const have = o1.segs.filter(Boolean).length;
    F.outline = o1.segs.map((s) => (s ? { title: s.title, bullets: s.bullets } : null));
    F.why = textOf(o1.r.why);
    if (have !== 3) add('p1-3seg', 1, 'A', `第 1 部分找到 ${have} 段（要有「一、」「二、」「三、」三段）`, '第 1 部分〈不是 3 段〉');
    o1.segs.forEach((s, i) => {
      if (!s) return;
      if (!s.title) add('p1-title-' + (i + 1), 1, 'N', `第 ${i + 1} 段的標題還是模板的字，沒有換成自己的標題`, '規範第三節：每段一個標題');
      if (s.bullets.length < 3) add('p1-bullets-' + (i + 1), 1, 'A', `第 ${i + 1} 段只有 ${s.bullets.length} 個要點（至少 3 個）`, '第 1 部分〈有段落的要點少於 3 個〉');
      const tiny = s.bullets.filter((b) => len(b) < 15);
      if (tiny.length) add('p1-keyword-' + (i + 1), 1, 'B', `第 ${i + 1} 段有 ${tiny.length} 個要點不到 15 個字：${tiny.map((b) => `「${short(b)}」（${len(b)} 字）`).join('、')}`, '第 1 部分〈要點只有關鍵字、不是句子〉');
    });
    const s3 = o1.segs[2];
    if (s3 && s3.bullets.length && !s3.bullets.some((b) => b.includes('我'))) add('p1-me', 1, 'A', '第 3 段的要點裡找不到「我」（我認為／我懷疑／我覺得…）', '第 1 部分〈第 3 段沒有第一人稱的判斷〉');
    if (!lost(o1.r, 'why', 1, '我為什麼這樣排') && len(textOf(o1.r.why)) < 10) add('p1-why', 1, 'A', '「我為什麼這樣排」沒有寫（或不到 10 個字）', '第 1 部分〈沒寫「我為什麼這樣排」〉');
    const t2 = o1.segs[1] && o1.segs[1].title;
    if (t2 && !/(因果|機制|正反|對比|特點)/.test(t2)) add('p1-mode', 1, 'N', '第 2 段的標題後面沒有標寫法（因果／機制／正反／對比／特點）', '規範第四節第 1 部分的判斷證據');
    else if (t2 && (t2.match(/因果|機制|正反|對比|特點/g) || []).length > 1) add('p1-mode', 1, 'N', '第 2 段的寫法還留著好幾個選項，沒有只留下一個', '規範第四節第 1 部分的判斷證據');
  }

  // ===== 第 2 部分 =====
  if (P[2]) {
    const r = regions(P[2].blocks, [['tool', /^使用的工具/], ['g1', /^圖\s*[1１一]/], ['g2', /^圖\s*[2２二]/], ['g3', /^圖\s*[3３三]/], ['pick', /^選用的是/], ['why', /^為什麼選這張[^:：]*/]]);
    const imgs = P[2].blocks.flatMap((b) => (b.type === 'p' ? b.images : b.rows.flatMap((row) => row.flatMap((c) => c.paras.flatMap((p) => p.images)))));
    if (imgs.length < 3) add('p2-img', 2, 'A', `第 2 部分只有 ${imgs.length} 張圖（要 3 張）`, '第 2 部分〈圖不足 3 張〉');
    else if (new Set(imgs).size < imgs.length) add('p2-dup', 2, 'A', `第 2 部分的 ${imgs.length} 張圖裡，有重複的同一個圖檔`, '第 2 部分〈圖不足 3 張〉');
    const noPrompt = [];
    ['g1', 'g2', 'g3'].forEach((g, i) => {
      if (lost(r, g, 2, `圖 ${i + 1}`)) return;
      const rr = regions(r[g].blocks, [['p', /^Prompt/i]]);
      const txt = rr.p ? textOf(rr.p) : lines(r[g]).filter((t) => !/^（?在這裡貼上圖片/.test(t)).join('');
      if (len(txt) < 3) noPrompt.push(i + 1);
    });
    if (noPrompt.length) add('p2-prompt', 2, 'A', `圖 ${noPrompt.join('、')} 沒有寫 prompt`, '第 2 部分〈缺 prompt〉');
    const pickTxt = r.pick ? norm(r.pick.head.text) + norm(textOf(r.pick)) : '';
    if (!lost(r, 'pick', 2, '選用的是第 ＿ 張') && !/第[1-3１-３一二三]張/.test(pickTxt)) add('p2-pick', 2, 'A', '沒有標選用的是第幾張（「選用的是第 ＿ 張」還沒填）', '第 2 部分〈沒標選用哪一張，或沒說為什麼選〉');
    if (!lost(r, 'why', 2, '為什麼選這張、不選另兩張') && len(textOf(r.why)) < 5) add('p2-why', 2, 'A', '沒有寫為什麼選這張、不選另兩張', '第 2 部分〈沒標選用哪一張，或沒說為什麼選〉');
  }

  // ===== 第 3 部分 =====
  let aiOutline = '';
  if (P[3]) {
    const r = regions(P[3].blocks, [['tool', /^使用的工具/], ['prompt', /^Prompt\s*原文/i], ['link', /^對話連結/], ['ai', /^AI\s*大綱原文[^:：\n]*/]]);
    aiOutline = textOf(r.ai);
    F.aiOutline = aiOutline;
    if (!lost(r, 'ai', 3, 'AI 大綱原文') && len(aiOutline) < 30) add('p3-ai', 3, 'A', '「AI 大綱原文」是空的（或不到 30 個字）', '第 3 部分〈缺 AI 大綱原文〉');
    const prompt = textOf(r.prompt);
    if (!lost(r, 'prompt', 3, 'Prompt 原文：') && len(prompt) < 3) add('p3-prompt', 3, 'A', '沒有貼 prompt 原文', '第 3 部分〈缺 prompt 原文或對話連結〉');
    const urls = linksIn(r.link).length ? linksIn(r.link) : linksIn({ head: P[3].head, blocks: P[3].blocks.filter((b) => b.type === 'p' && !(r.ai && r.ai.blocks.includes(b))) });
    if (!urls.length) add('p3-link', 3, 'A', '沒有對話連結', '第 3 部分〈缺 prompt 原文或對話連結〉');
    linkCheck(urls, 3, add, 'p3-link');
    if (o1 && len(prompt) >= 3) {
      const mine = o1.segs.filter(Boolean).flatMap((s) => s.bullets).filter((b) => len(b) >= 10);
      const copied = mine.filter((b) => cover(b, prompt) >= 0.8);
      if (copied.length) add('p3-leak', 3, 'B', `prompt 裡出現了你第 1 部分的 ${copied.length} 個要點（例：「${short(copied[0])}」）——這一步只能給題目`, '第 3 部分〈prompt 不是只給題目〉');
      else if (len(prompt) > 120) add('p3-long', 3, 'B', `prompt 有 ${len(prompt)} 個字。這一步只給題目，通常一兩句話就夠`, '第 3 部分〈prompt 不是只給題目〉');
    }
  }

  // ===== 第 4 部分 =====
  let revised = null;
  if (P[4]) {
    const tb = tables(P[4].blocks)[0];
    const rows = tb ? tb.rows.slice(1).map((r) => ({
      item: live(r[0]?.text).replace(/^(AI\s*有、我沒有的|我有、AI\s*沒有的)\s*[:：]?/, '').trim(),
      kind: /^AI\s*有/.test((r[0]?.text || '').trim()) ? 'ai' : /^我有/.test((r[0]?.text || '').trim()) ? 'me' : '',
      verdict: live(r[1]?.text), why: live(r[2]?.text).replace(/^因為/, '').trim(),
    })).filter((r) => r.item || r.verdict || r.why) : [];
    F.compare = rows.map((r) => ({ item: r.item, verdict: r.verdict, why: r.why }));
    const rv = regions(P[4].blocks, [['cmp', /^比較表$/], ['rev', /^修訂後的大綱/]]);
    if (!tb) {
      // 「比較表」小標題到「修訂後的大綱」之間（小標題不見了就看整個部分在「修訂後的大綱」之前的東西）
      const zone = rv.cmp ? rv.cmp.blocks : P[4].blocks.slice(0, rv.rev ? P[4].blocks.indexOf(rv.rev.head) : P[4].blocks.length);
      if (!noTable(zone, 'x-4-table', 4, '比較表')) add('p4-table', 4, 'A', '第 4 部分沒有比較表', '第 4 部分〈缺比較表〉');
    } else if (!rows.length) add('p4-table', 4, 'A', '比較表是空的', '第 4 部分〈缺比較表〉');
    else {
      if (!rows.some((r) => norm(r.verdict).includes('不採用'))) add('p4-reject', 4, 'A', `比較表 ${rows.length} 列，沒有任何一列是「不採用」`, '第 4 部分〈比較表沒有任何「不採用」項〉');
      const noV = rows.filter((r) => !r.verdict).length;
      if (noV) add('p4-verdict', 4, 'A', `比較表有 ${noV} 列沒有填「採用／不採用／保留／刪除」`, '第 4 部分〈缺比較表〉');
      const weak = rows.filter((r) => len(r.why) < 6);
      if (weak.length) add('p4-why', 4, 'B', `比較表有 ${weak.length} 列的理由不到 6 個字：${weak.map((r) => `「${r.why || '（空白）'}」`).join('、')}`, '第 4 部分〈理由空泛（只寫「比較好」「不錯」）〉');
      if (len(aiOutline) >= 30) {
        const ghost = rows.filter((r) => r.kind === 'ai' && len(r.item) >= 4 && cover(r.item, aiOutline) < 0.34);
        if (ghost.length) add('p4-ghost', 4, 'B', `比較表寫「AI 有、我沒有」的 ${ghost.length} 項，在第 3 部分的 AI 大綱原文裡對不到：${ghost.map((r) => `「${short(r.item)}」`).join('、')}`, '第 4 部分〈缺比較表〉（項目要來自 AI 的大綱）');
      }
    }
    revised = rv.rev ? outline(rv.rev.blocks) : null;
    const rb = revised ? revised.segs.filter(Boolean).flatMap((s) => s.bullets) : [];
    F.revised = revised ? revised.segs.map((s) => (s ? { title: s.title, bullets: s.bullets } : null)) : null;
    if (lost(rv, 'rev', 4, '修訂後的大綱')) { /* 找不到小標題，不判有沒有寫 */ }
    else if (!rb.length) add('p4-revised', 4, 'A', '「修訂後的大綱」沒有寫', '第 4 部分〈缺融合後的大綱〉');
    else {
      const n = revised.segs.filter((s) => s && s.bullets.length).length;
      if (n !== 3) add('p4-rev3', 4, 'N', `修訂後的大綱有內容的只有 ${n} 段（還是要 3 段）`, '規範第四節第 4 部分：修訂後的大綱還是 3 段');
      const mine = o1 ? o1.segs.filter(Boolean).flatMap((s) => s.bullets) : [];
      if (mine.length && bare(mine.join('')) === bare(rb.join('')) && rows.some((r) => /^採用/.test(norm(r.verdict)))) {
        add('p4-same', 4, 'B', '比較表有「採用」的項目，但修訂後的大綱跟第 1 部分一字不差——採用的東西沒有加進去', '第 4 部分〈缺融合後的大綱〉');
      }
    }
  }

  // ===== 第 5 部分 =====
  let article = '';
  if (P[5]) {
    const r = regions(P[5].blocks, [['cond', /^完成條件[^:：\n]*/], ['tool', /^使用的工具/], ['prompt', /^Prompt\s*原文[^:：\n]*/i], ['link', /^對話連結[^:：\n]*/], ['art', /^AI\s*生成的文章原文[^:：\n]*/], ['opt', /^選做[^\n]*/]]);
    const FIX = (t) => /大綱沒有/.test(norm(t)) && /(不可|不要|不得|不能|不准|禁止)/.test(norm(t));
    const conds = r.cond ? [r.cond.inline, ...paras(r.cond).map((p) => (FIX(p.text) ? p.text.replace(/[\s　]*（這條固定，不要刪）/, '') : live(p.text)))].filter((t) => t && t.trim()) : [];
    if (lost(r, 'cond', 5, '完成條件')) { /* 找不到小標題，不判有沒有寫 */ }
    else if (!conds.length) add('p5-cond', 5, 'A', '沒有寫完成條件', '第 5 部分〈缺完成條件〉');
    else {
      if (!conds.some(FIX)) add('p5-fixed', 5, 'A', '完成條件裡沒有「不可加入我大綱沒有的論點」這一條', '第 5 部分〈完成條件沒有「不可加入我大綱沒有的論點」那條〉');
      if (conds.length < 3) add('p5-cond3', 5, 'N', `完成條件只有 ${conds.length} 條（規範寫 3-5 條）`, '規範第四節第 5 部分：完成條件 3-5 條');
    }
    const prompt = textOf(r.prompt);
    if (!lost(r, 'prompt', 5, 'Prompt 原文：') && len(prompt) < 3) add('p5-prompt', 5, 'A', '沒有貼 prompt 原文', '第 5 部分〈缺 prompt 原文或對話連結〉');
    // 連結：先看「對話連結」那一行；那一行不見了，就看這個部分裡文章以外的地方有沒有網址
    const urls = linksIn(r.link).length ? linksIn(r.link) : linksIn({ head: P[5].head, blocks: P[5].blocks.filter((b) => b.type === 'p' && !(r.art && r.art.blocks.includes(b)) && !(r.opt && r.opt.blocks.includes(b)) && !(r.prompt && (b === r.prompt.head || r.prompt.blocks.includes(b)))) });
    if (!urls.length) add('p5-link', 5, 'A', '沒有對話連結', '第 5 部分〈缺 prompt 原文或對話連結〉');
    linkCheck(urls, 5, add, 'p5-link');
    const rb = revised ? revised.segs.filter(Boolean).flatMap((s) => s.bullets) : [];
    if (len(prompt) >= 3 && rb.length && cover(rb.join(''), prompt) < 0.5) add('p5-nooutline', 5, 'B', 'prompt 裡找不到你第 4 部分修訂後的大綱——這一步要把大綱交給 AI', '第 5 部分〈缺 prompt 原文或對話連結〉（prompt 要含修訂後的大綱）');
    const ap = paras(r.art).filter((p) => norm(live(p.text)));
    article = ap.map((p) => p.text).join('\n');
    F.conds = conds; F.article = article;
    if (lost(r, 'art', 5, 'AI 生成的文章原文')) { /* 找不到小標題，不判文章 */ }
    else if (!ap.length) add('p5-art', 5, 'A', '「AI 生成的文章原文」是空的', '第 5 部分〈文章不是 3 段，或字數明顯不在 450-600 字〉');
    else {
      const n = len(article);
      if (ap.length !== 3 || n < 450 || n > 600) add('p5-size', 5, 'A', `文章是 ${ap.length} 段、${n} 字（規範：3 段、450-600 字）`, '第 5 部分〈文章不是 3 段，或字數明顯不在 450-600 字〉');
      if (ap.some((p) => p.revs.length)) add('p5-edited', 5, 'B', '第 5 部分的文章裡有追蹤修訂——這裡要貼 AI 原文，修改放第 6 部分', '第 5 部分〈貼的不是 AI 原文（已經改過）〉');
    }
  }

  // ===== 第 6 部分 =====
  if (P[6]) {
    const r = regions(P[6].blocks, [['art', /^修訂後的文章[^:：\n]*/], ['chk', /^查核紀錄[^:：\n]*/]]);
    const ap = (r.art ? paras(r.art) : P[6].blocks.filter((b) => b.type === 'p')).filter((p) => norm(p.text) || norm(p.orig));
    const body = ap.filter((p) => !isTpl(p.text) || p.revs.length);
    const revs = body.flatMap((p) => p.revs);
    const finalTxt = body.map((p) => p.text).join('\n'), origTxt = body.map((p) => p.orig).join('\n');
    const RULE4 = '第 6 部分〈沒開追蹤修訂，或整段重貼看不出改了哪裡〉';
    if (!len(finalTxt) && !len(origTxt)) add('p6-art', 6, 'A', '「修訂後的文章」是空的', RULE4);
    else if (!revs.length) {
      const same = article && bare(article) === bare(finalTxt);
      add('p6-track', 6, 'A', same ? '第 6 部分的文章沒有任何追蹤修訂，而且跟第 5 部分一字不差' : (article ? '第 6 部分的文章沒有任何追蹤修訂，文字卻跟第 5 部分不一樣——看不出改了哪裡（沒開追蹤修訂、按了「全部接受」，或是在別的檔改好才複製貼過來）' : '第 6 部分的文章沒有任何追蹤修訂'), RULE4);
    } else {
      // 修訂前後到底差多少。不能只看「標了刪幾個字」：實測（2026-11-20）Word 把「改四個字」記成
      // 「刪掉整個子句、再把整個子句加回來」，所以先算出刪掉又原樣加回來的字數（same），扣掉才是真的改掉的。
      const delAll = norm(revs.map((v) => v.del).join('')), insAll = norm(revs.map((v) => v.ins).join(''));
      const delN = delAll.length, insN = insAll.length, origN = len(origTxt) || 1;
      const same = lcs(delAll, insAll);
      const realDel = delN - same;
      // 整段重貼：某一段的原文有六成以上被同一處修訂刪掉，而且刪掉的字有一半以上又原樣加回來
      const whole = body.filter((p) => len(p.orig) >= 40 && p.revs.some((v) => len(v.del) >= 0.6 * len(p.orig)));
      if (whole.length && insN && same / delN >= 0.5) {
        add('p6-bulk', 6, 'B', `有 ${whole.length} 段是整段刪掉再貼上：追蹤修訂標了刪 ${delN} 字、加 ${insN} 字，其中 ${same} 字是刪掉又原樣加回來的——整段重貼，看不出真正改了哪裡`, RULE4);
      } else if (realDel / origN >= 0.5) {
        add('p6-rewrite', 6, 'B', `原文 ${origN} 字裡有 ${realDel} 字（${Math.round((realDel / origN) * 100)}%）被刪掉、換成別的內容——大部分都是修訂，請確認這還是在修訂第 5 部分那一篇`, RULE4);
      }
      if (article && cover(origTxt, article) < 0.5) add('p6-other', 6, 'B', '第 6 部分修訂前的文字，跟第 5 部分的 AI 原文對不起來——要修訂的是第 5 部分那一篇', RULE4);
      // 沒有真的改到字：刪掉的和加回來的，去掉標點空格之後一模一樣
      const trivial = revs.filter((v) => bare(v.ins) === bare(v.del)).length;
      if (trivial === revs.length) add('p6-trivial', 6, 'B', `${revs.length} 處修訂全部只改了標點或空格（或刪掉又原樣加回去），沒有改到字`, RULE4);
      else if (trivial && trivial >= revs.length / 2) add('p6-trivial', 6, 'B', `${revs.length} 處修訂裡，有 ${trivial} 處只改了標點或空格（或刪掉又原樣加回去）`, RULE4);
    }
    // 給 AI：每一段「看得出修訂」的文字，加上這一段每個註解寫了什麼、標在哪些字上
    F.revisions = body.filter((p) => p.revs.length || p.comments.length).map((p) => ({
      marked: p.marked,
      comments: p.comments.map((id) => ({ text: doc.comments[id] || '', on: (p.anchors[id] || '').trim() })).filter((c) => c.text),
    }));
    F.finalArticle = finalTxt;
    const cids = [...new Set(body.flatMap((p) => p.comments))];
    const ctexts = cids.map((id) => doc.comments[id] || '');
    const labeled = ctexts.filter((t) => LABEL.test(t));
    if (revs.length && !labeled.length) {
      const inText = (finalTxt.match(/[\[［【]\s*(事實|邏輯|專業|加料)/g) || []).length;
      add('p6-label', 6, 'A', `追蹤修訂 ${revs.length} 處，0 處標類別` + (inText ? `（內文裡有 ${inText} 個類別標籤，但要標在 Word 註解裡）` : (ctexts.length ? `（有 ${ctexts.length} 個註解，但沒有寫［事實］［邏輯］［專業］［加料］）` : '')), '第 6 部分〈修訂未標類別〉');
    } else if (revs.length > labeled.length) {
      add('p6-label-some', 6, 'B', `追蹤修訂 ${revs.length} 處，有標類別的註解 ${labeled.length} 個——請確認每一處都標了`, '第 6 部分〈修訂未標類別〉');
    }
    const bareTag = labeled.filter((t) => /加料/.test(t) && len(bare(t).replace(/加料|接受|刪除|保留/g, '')) < 4);
    if (bareTag.length) add('p6-extra', 6, 'A', `有 ${bareTag.length} 處［加料］的註解只有標籤、沒有寫理由：${bareTag.map((t) => `「${short(t)}」`).join('、')}`, '第 6 部分〈有 [加料] 但未說明接受或刪除的理由〉');
    // 查核紀錄
    const tb = tables(r.chk ? r.chk.blocks : P[6].blocks)[0];
    const RULEC = '第 6 部分〈查核紀錄不足 3 筆；3 筆全標「正確」視為 1 筆無效〉';
    const rows = tb ? tb.rows.slice(1).map((c) => ({ said: live(c[0]?.text), src: live(c[1]?.text), res: isTpl(c[2]?.text) ? '' : RESULT(c[2]?.text), act: live(c[3]?.text) })).filter((x) => x.said) : [];
    F.checks = rows.map((x) => ({ said: x.said, src: x.src, res: x.res, act: x.act }));
    if (!tb) {
      // 沒有表格：「查核紀錄」小標題底下有圖或有字，就是改成截圖或文字了；小標題也不見了，就講找不到
      if (lost(r, 'chk', 6, '查核紀錄')) { /* 已講明找不到 */ }
      else if (!noTable(r.chk.blocks, 'x-6-table', 6, '查核紀錄')) add('p6-check', 6, 'A', '第 6 部分沒有查核紀錄的表格', RULEC);
    } else if (rows.length < 3) add('p6-check', 6, 'A', `查核紀錄只有 ${rows.length} 筆（至少 3 筆）`, RULEC);
    if (rows.length) {
      const noRes = rows.filter((x) => !x.res || x.res === '?').length;
      if (noRes) add('p6-check-res', 6, 'A', `查核紀錄有 ${noRes} 筆的「查核結果」沒有填，或沒有只留下一個（✓ 正確／△ 需修正／✗ 錯誤）`, RULEC);
      else if (rows.length >= 3 && rows.every((x) => x.res === 'ok')) add('p6-check-allok', 6, 'A', `查核紀錄 ${rows.length} 筆全為「正確」`, RULEC);
      const noSrc = rows.filter((x) => len(x.src) < 2).length;
      if (noSrc) add('p6-check-src', 6, 'A', `查核紀錄有 ${noSrc} 筆沒有寫「我用什麼查」`, RULEC);
      const ref = article + '\n' + origTxt;
      const ghost = len(ref) > 50 ? rows.filter((x) => len(x.said) >= 6 && cover(x.said, ref) < 0.5) : [];
      if (ghost.length) add('p6-check-ghost', 6, 'B', `查核紀錄有 ${ghost.length} 筆「AI 寫的內容」在你的文章裡對不到：${ghost.map((x) => `「${short(x.said)}」`).join('、')}`, RULEC);
    }
  }

  // ===== 第 7 部分 =====
  if (P[7]) {
    const r = regions(P[7].blocks, [['q1', /^.{0,4}哪一步你最不同意[^\n]*/], ['q2', /^.{0,4}哪一步你其實全收[^\n]*/], ['q3', /^.{0,4}如果沒有\s*AI[^\n]*/], ['q4', /^.{0,4}這\s*7\s*步[^\n]*/]]);
    const ans = ['q1', 'q2', 'q3', 'q4'].map((q) => (r[q] ? paras(r[q]).map((p) => live(p.text)).filter(Boolean).join('\n') : null));
    F.answers = ans;
    // 題目那一行不見了：工具分不出哪一段是哪一題的回答，講明找不到，不判成沒答
    const noQ = ans.map((a, i) => (a === null ? i + 1 : 0)).filter(Boolean);
    if (noQ.length) add('x-7-q', 7, 'X', `找不到心得第 ${noQ.join('、')} 題的題目那一行——題目被改掉或刪掉了，工具分不出哪一段是哪一題的回答，這${noQ.length > 1 ? '幾' : '一'}題查不了`, RULEX);
    const empty = ans.map((a, i) => (a !== null && len(a) < 5 ? i + 1 : 0)).filter(Boolean);
    if (empty.length) add('p7-empty', 7, 'A', `心得第 ${empty.join('、')} 題未回答`, '第 7 部分〈心得 4 題有沒回答的，每題 -1〉');
    const dup = [];
    ans.forEach((a, i) => ans.forEach((b, j) => { if (i < j && a && b && len(a) >= 10 && cover(a, b) > 0.9 && cover(b, a) > 0.9) dup.push(`${i + 1} 和 ${j + 1}`); }));
    if (dup.length) add('p7-dup', 7, 'B', `心得第 ${dup.join('、')} 題的回答幾乎一模一樣`, '第 7 部分〈心得 4 題有沒回答的，每題 -1〉');
  }

  // ===== 揭露表 =====
  const dBlocks = P.D ? P.D.blocks : (P[7] ? P[7].blocks : []);
  const dt = tables(dBlocks).find((t) => t.rows[0] && /我判斷了什麼/.test(t.rows[0].map((c) => c.text).join('')));
  const RULED = '第 7 部分〈揭露表：缺表 -4；「我判斷了什麼」有空白，每格 -1〉';
  if (!dt) {
    // 有「AI 使用揭露表」的標題、底下有圖或有字但沒有表格 → 改成截圖或文字了，工具讀不到
    if (!(P.D && noTable(P.D.blocks, 'x-d-table', 7, 'AI 使用揭露表'))) add('d-table', 7, 'A', '找不到 AI 使用揭露表', RULED);
  } else {
    const rows = dt.rows.slice(1);
    const blank = rows.filter((c) => !len(live(c[3]?.text))).map((c) => norm(c[0]?.text) || '?');
    if (rows.length < 7) add('d-rows', 7, 'A', `揭露表只有 ${rows.length} 列（要有步驟 1-7）`, RULED);
    if (blank.length) add('d-blank', 7, 'A', `揭露表步驟 ${blank.join('、')} 的「我判斷了什麼」是空白`, RULED);
    const filler = rows.filter((c) => FILLER.test(norm(c[3]?.text))).map((c) => norm(c[0]?.text));
    if (filler.length) add('d-filler', 7, 'B', `揭露表步驟 ${filler.join('、')} 的「我判斷了什麼」只填了「無」「同上」這類的字`, RULED);
    const r1 = rows[0];
    if (r1 && len(live(r1[2]?.text)) > 1 && !FILLER.test(norm(r1[2].text))) add('d-step1', 7, 'N', `揭露表步驟 1 的「AI 做了什麼」寫了「${short(r1[2].text)}」——第 1 部分應該是自己寫、這格應為空`, '規範第五節：步驟 1「AI 做了什麼」應為空');
  }

  // ===== 封面 =====
  const cv = allText(P.cover || []);
  const g = (re) => { const m = re.exec(cv); return m ? norm(m[1]) : ''; };
  const miss = [];
  if (!g(/題目[:：]([^\n]*)/)) miss.push('題目');
  if (!g(/學號[:：]([^\n姓]*)/)) miss.push('學號');
  if (!g(/姓名[:：]([^\n]*)/)) miss.push('姓名');
  if (miss.length) add('cover', 0, 'N', `第一頁的${miss.join('、')}沒有填`, '模板第一頁');

  return { items, found: P.seq, facts: F };
}
