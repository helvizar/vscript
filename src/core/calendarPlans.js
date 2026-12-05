// VScript v1.9.0 - standalone calendar plans (Dashboard > Schedule). Pure helpers; storage lives in storageAdapter.js.
// A plan is a dated note that is not tied to an episode or live session: a TikTok idea, a reminder to upload, a collab.
//   { id, title, date 'YYYY-MM-DD', format 'youtube' | 'tiktok' | 'live', createdAt }

import { makeId } from './schema.js';

export const MAX_PLANS = 500;
const PLAN_FORMATS = ['youtube', 'tiktok', 'live'];
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00`).getTime());

export function normalizePlan(p) {
  const x = p && typeof p === 'object' ? p : {};
  return {
    id: str(x.id) || makeId('plan'),
    title: str(x.title).slice(0, 140),
    date: isDate(str(x.date)) ? str(x.date) : '',
    format: PLAN_FORMATS.includes(x.format) ? x.format : 'youtube',
    createdAt: str(x.createdAt) || new Date().toISOString(),
  };
}

/** Plans without a title or a date are dropped. */
export const normalizePlans = (list) => (Array.isArray(list) ? list.map(normalizePlan).filter((p) => p.title && p.date) : []).slice(0, MAX_PLANS);

export const addPlan = (list, input) => {
  const plan = normalizePlan(input);
  return plan.title && plan.date ? { list: [...list, plan], plan } : { list, plan: null };
};
export const updatePlan = (list, id, changes) => list.map((p) => (p.id === id ? normalizePlan({ ...p, ...changes, id: p.id, createdAt: p.createdAt }) : p));
export const removePlan = (list, id) => list.filter((p) => p.id !== id);
