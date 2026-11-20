// 讀 .docx：解壓縮 → 解析 XML → 整理成「段落／表格」清單。瀏覽器與 Node 共用，不依賴外部套件。

const dec = new TextDecoder('utf-8');

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// 回傳 { 路徑: Uint8Array }
export async function unzip(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('NOT_ZIP');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    const ln = dv.getUint16(off + 26, true), le = dv.getUint16(off + 28, true);
    const data = u8.subarray(off + 30 + ln + le, off + 30 + ln + le + csize);
    if (method === 0) files[name] = data;
    else if (method === 8) files[name] = await inflateRaw(data);
    p += 46 + nlen + elen + clen;
  }
  return files;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m));

// 極簡 XML 解析：{ tag, attrs, kids:[node|string] }
export function parseXml(s) {
  const root = { tag: '#root', attrs: {}, kids: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s>\/]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(s))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.kids.push(m[1]);
    else if (m[3]) {
      if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
      const attrs = {};
      const ar = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let a;
      while ((a = ar.exec(m[4]))) attrs[a[1]] = unesc(a[3] ?? a[4]);
      const node = { tag: m[3], attrs, kids: [] };
      top.kids.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) top.kids.push(unesc(m[6]));
  }
  return root;
}

const kidsOf = (n, tag) => n.kids.filter((k) => k.tag === tag);
const first = (n, tag) => n.kids.find((k) => k.tag === tag);
function find(n, tag, out = []) {
  for (const k of n.kids) if (k.tag) { if (k.tag === tag) out.push(k); find(k, tag, out); }
  return out;
}
const textOf = (n) => n.kids.map((k) => (typeof k === 'string' ? k : '')).join('');

function hash(u8) {
  let h = 0x811c9dc5;
  for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + ':' + u8.length;
}

function readParagraph(pn, ctx) {
  const P = { type: 'p', style: '', list: false, segs: [], images: [], links: [], comments: [], anchors: {} };
  const open = new Set();   // 目前「開著」的註解範圍
  const ppr = first(pn, 'w:pPr');
  if (ppr) {
    const st = first(ppr, 'w:pStyle');
    if (st) P.style = ctx.styleNames[st.attrs['w:val']] || st.attrs['w:val'] || '';
    if (first(ppr, 'w:numPr')) P.list = true;
  }
  const push = (k, t) => {
    if (!t) return;
    const last = P.segs[P.segs.length - 1];
    if (last && last.k === k) last.t += t; else P.segs.push({ k, t });
    for (const id of open) P.anchors[id] = (P.anchors[id] || '') + t;
  };
  const walk = (node, mode) => {
    for (const c of node.kids) {
      if (!c.tag) continue;
      switch (c.tag) {
        case 'w:pPr': case 'w:rPr': break;
        case 'w:ins': case 'w:moveTo': walk(c, mode === 'd' ? 'd' : 'i'); break;
        case 'w:del': case 'w:moveFrom': walk(c, 'd'); break;
        case 'w:t': push(mode, textOf(c)); break;
        case 'w:delText': push('d', textOf(c)); break;
        case 'w:tab': push(mode, ' '); break;
        case 'w:br': case 'w:cr': push(mode, '\n'); break;
        case 'w:commentRangeStart': case 'w:commentReference': {
          const id = c.attrs['w:id'];
          if (id !== undefined && !P.comments.includes(id)) P.comments.push(id);
          if (id !== undefined && c.tag === 'w:commentRangeStart') open.add(id);
          break;
        }
        case 'w:commentRangeEnd': open.delete(c.attrs['w:id']); break;
        case 'w:instrText': {
          const mm = /HYPERLINK\s+"([^"]+)"/.exec(textOf(c));
          if (mm) P.links.push(mm[1]);
          break;
        }
        case 'w:hyperlink': {
          const t = ctx.rels[c.attrs['r:id']];
          if (t) P.links.push(t);
          walk(c, mode);
          break;
        }
        case 'w:drawing': case 'w:pict': case 'w:object': {
          const blip = find(c, 'a:blip')[0] || find(c, 'v:imagedata')[0];
          const rid = blip && (blip.attrs['r:embed'] || blip.attrs['r:id'] || blip.attrs['r:link']);
          const target = rid ? ctx.rels[rid] : null;
          const data = target ? ctx.files['word/' + target.replace(/^\/?(word\/)?/, '')] : null;
          P.images.push(data ? hash(data) : 'img' + ctx.imgSeq++);
          break;
        }
        default: walk(c, mode);
      }
    }
  };
  walk(pn, 'n');
  P.text = P.segs.filter((s) => s.k !== 'd').map((s) => s.t).join('');   // 修訂後看到的文字
  P.orig = P.segs.filter((s) => s.k !== 'i').map((s) => s.t).join('');   // 修訂前的文字
  // 看得出修訂的寫法：[-刪掉的字-]{+加上的字+}（給 AI 讀修訂前後用）
  P.marked = P.segs.map((s) => (s.k === 'd' ? `[-${s.t}-]` : s.k === 'i' ? `{+${s.t}+}` : s.t)).join('');
  // 一「處」修訂 = 中間沒有隔著未修改文字的一串插入／刪除
  P.revs = [];
  let cur = null;
  for (const s of P.segs) {
    if (s.k === 'n') { cur = null; continue; }
    if (!cur) { cur = { ins: '', del: '' }; P.revs.push(cur); }
    if (s.k === 'i') cur.ins += s.t; else cur.del += s.t;
  }
  return P;
}

function readBlocks(container, ctx, out) {
  for (const c of container.kids) {
    if (!c.tag) continue;
    if (c.tag === 'w:p') out.push(readParagraph(c, ctx));
    else if (c.tag === 'w:tbl') {
      const rows = kidsOf(c, 'w:tr').map((tr) => kidsOf(tr, 'w:tc').map((tc) => {
        const ps = [];
        readBlocks(tc, ctx, ps);
        const paras = ps.filter((b) => b.type === 'p');
        return { text: paras.map((p) => p.text).join('\n').trim(), paras };
      }));
      out.push({ type: 'tbl', rows });
    } else if (['w:sdt', 'w:sdtContent', 'w:ins', 'w:del', 'w:customXml', 'w:smartTag'].includes(c.tag)) readBlocks(c, ctx, out);
  }
}

// 主入口：回傳 { blocks, comments:{id:text} }
export async function readDocx(buf) {
  const files = await unzip(buf);
  const docXml = files['word/document.xml'];
  if (!docXml) throw new Error('NOT_DOCX');
  const rels = {};
  const relXml = files['word/_rels/document.xml.rels'];
  if (relXml) for (const r of find(parseXml(dec.decode(relXml)), 'Relationship')) rels[r.attrs.Id] = r.attrs.Target;
  // 樣式代號 → 樣式名稱。實測（2026-11-20）：中文版 Word 存出來的檔，標題 1 的代號是 "1"、名稱是 "heading 1"；
  // Google 文件匯出的代號是 "Heading1"。所以一律查名稱，查不到才用代號。
  const styleNames = {};
  const sx = files['word/styles.xml'];
  if (sx) for (const s of find(parseXml(dec.decode(sx)), 'w:style')) {
    const nm = first(s, 'w:name');
    if (s.attrs['w:styleId'] && nm) styleNames[s.attrs['w:styleId']] = nm.attrs['w:val'] || '';
  }
  const ctx = { files, rels, imgSeq: 0, styleNames };
  const body = find(parseXml(dec.decode(docXml)), 'w:body')[0];
  if (!body) throw new Error('NOT_DOCX');
  const blocks = [];
  readBlocks(body, ctx, blocks);
  const comments = {};
  const cx = files['word/comments.xml'];
  if (cx) for (const c of find(parseXml(dec.decode(cx)), 'w:comment')) {
    comments[c.attrs['w:id']] = find(c, 'w:t').map(textOf).join('').trim();
  }
  return { blocks, comments };
}
