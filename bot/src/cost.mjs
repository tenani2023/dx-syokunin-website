// OpenAI の使用量から費用を概算する
//   trackCost(fn) の中で行われた呼び出しだけを集計する(同時に動く別の人の候補選びとは混ざらない)
import { AsyncLocalStorage } from 'node:async_hooks';

// 単価: 100万トークンあたりのドル(Standard、2026-12-25 時点)
// https://developers.openai.com/api/docs/pricing  モデルを変えたらここにも足す
const PRICES = {
  'gpt-5.5': { input: 5, cached: 0.5, output: 30, long: { over: 272000, input: 10, cached: 1, output: 45 } },
  'gpt-image-2.5-sunburst': { input: 5, imageInput: 8, output: 30 },
};
const USD_JPY = Number(process.env.USD_JPY) || 150;

const als = new AsyncLocalStorage();
export const newCost = () => ({ text: 0, image: 0, images: 0, unknown: false });

/** fn の中で使った OpenAI の費用を cost に足していく */
export const trackCost = (cost, fn) => als.run(cost, fn);

/** kind は 'text' か 'image'。usage は API の応答そのまま */
export function recordUsage(kind, model, usage) {
  const cost = als.getStore();
  if (!cost) return;
  if (kind === 'image') cost.images += 1;
  let p = PRICES[model];
  if (!p || !usage) { cost.unknown = true; return; }
  const input = usage.input_tokens || 0;
  if (p.long && input > p.long.over) p = p.long;
  const d = usage.input_tokens_details || {};
  const cached = p.cached === undefined ? 0 : d.cached_tokens || 0;
  const imageIn = p.imageInput === undefined ? 0 : d.image_tokens || 0;
  cost[kind] += ((input - cached - imageIn) * p.input + cached * (p.cached || 0) + imageIn * (p.imageInput || 0) + (usage.output_tokens || 0) * p.output) / 1e6;
}

/** 投稿完了のメッセージに載せる文。plan は候補選びの費用(なければ省く) */
export function formatCost(cost, plan) {
  const yen = (usd) => `約${Math.round(usd * USD_JPY).toLocaleString('ja-JP')}円`;
  const total = cost.text + cost.image + (plan ? plan.text : 0);
  const parts = [`文章 ${yen(cost.text)}`, `画像${cost.images}枚 ${yen(cost.image)}`];
  if (plan?.text) parts.push(`候補選び ${yen(plan.text)}`);
  const lines = [`AIの使用料: ${yen(total)}($${total.toFixed(2)})`, `内訳: ${parts.join(' / ')}`, `※1ドル${USD_JPY}円で計算した目安です。`];
  if (cost.unknown || plan?.unknown) lines.push('※単価や使用量がわからない分は含まれていません。');
  return lines.join('\n');
}
