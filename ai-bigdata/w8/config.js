// AI 判讀的中間程式網址。留空＝不開 AI 那一層（網頁只做規則檢查）。
// 部署好 Cloudflare 的中間程式之後，把它的網址填在 PROD，例如：
//   const PROD = 'https://ai-bigdata-selfcheck.某某.workers.dev';
const PROD = 'https://ai-bigdata-selfcheck.ai-bigdata-selfcheck-worker.workers.dev';   // 2026-11-20 部署

// 開發用：網頁本身開在本機時，可以用網址參數 ?ai=http://localhost:8787 指到本機跑的中間程式。
// 放上分享頁之後這一段不會生效（只認本機的網頁、本機的中間程式）。
let dev = '';
try {
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    const q = new URLSearchParams(location.search).get('ai') || '';
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(q)) dev = q;
  }
} catch { /* 不在瀏覽器裡（測試） */ }

export const AI_ENDPOINT = dev || PROD;

// 第一頁「使用限制」先顯示的數字。真正的數字在中間程式的設定（worker/wrangler.toml），
// 網頁一打開會去問中間程式、問到就換成它回的；這裡只是問不到時先頂著用的，改設定時記得一起改。
export const AI_PER_HOUR = 10;
export const AI_UNTIL = '2026-12-31';
