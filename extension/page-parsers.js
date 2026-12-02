// Gauge — readers for the company Page a user administers (counts only).
import { numberAfter, numberBefore, toNumber } from './parsers.js';

// EN, FR, DE, ES, IT (0.6.0)
const UNIQUE = ['unique visitors', 'visiteurs uniques', 'eindeutige besucher', 'einzelne besucher', 'visitantes únicos', 'visitantes unicos', 'visitatori unici', 'tekil ziyaretçiler', '순 방문자'];
const PAGE_VISITORS = ['page visitors', 'visiteurs de la page', 'seitenbesucher', 'visitantes de la página', 'visitatori della pagina', 'sayfa ziyaretçileri', '페이지 방문자'];

// Company Page admin: linkedin.com/company/<id>/admin/analytics/visitors/ (and the Premium Page
// "Page visitors" panel). Only the number of visitors over the last 30 days is kept; the names and
// job titles of visitors are never read or returned.
export function parsePageVisitors(text) {
  const t = String(text || '');
  const v =
    numberAfter(t, UNIQUE, 30) ??
    numberBefore(t, UNIQUE, 30) ??
    numberBefore(t, PAGE_VISITORS, 20);
  return v == null ? null : { visitors30d: v };
}

// The numeric id of the first company Page the user administers, from links like
// "/company/12345678/admin/". Only the id is used, to open that Page's own analytics.
export function adminPageId(hrefs) {
  for (const h of hrefs || []) {
    const m = String(h).match(/\/company\/(\d+)\/admin\b/);
    if (m) return m[1];
  }
  return null;
}

// Saved leads/accounts total. Sales Navigator shows it as "All saved leads (7441)" or, on the
// account lists page, "Search in saved accounts (10000)". Only the number is kept.
export function savedTotal(text) {
  const m = String(text || '').match(
    /(?:(?:all|search in)\s+saved\s+(?:leads|accounts)|(?:tous les|rechercher dans les)\s+(?:leads|comptes)\s+enregistrés|(?:alle|in)\s+gespeicherten?\s+(?:leads|accounts|unternehmen)(?:\s+suchen)?|(?:todos los|buscar en)\s+(?:leads|cuentas|clientes)\s+guardad[oa]s|(?:tutti i|cerca negli?)\s+(?:lead|account)\s+salvati|kaydedilen tüm (?:potansiyel müşteriler|hesaplar)|저장된 모든 (?:리드|계정))\s*\((\d[\d,.\u00a0\u202f ]*)\)/i
  );
  return m ? toNumber(m[1].trim()) : null;
}
