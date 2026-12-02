// Gauge — text readers for the user's own LinkedIn pages.
// Pure functions: each takes the visible text of one page (document.body.innerText) and returns
// the figures Gauge needs, or null for what it could not find. They never see or return names of
// leads, contacts or message content — only counts, scores and dates.
//
// 0.6.0 (2026-12-02): LinkedIn shown in French, German, Spanish or Italian is read too. Every label
// is a list: English first (unchanged behaviour), then FR, DE, ES, IT, and (0.7.0) TR, KO. Decimal commas ("17,4"),
// French thousand spaces ("14 615", U+00A0 / U+202F) and day-first dates ("13/11/2026",
// "13.11.2026") are understood. Non-English wording is from LinkedIn's published translations and
// still has to be checked on a live account in each language.

const SP = '\\u00a0\\u202f ';
const NUM = '(\\d{1,3}(?:[,.' + SP + ']\\d{3})+(?![.,]?\\d)|\\d+(?:[.,]\\d{1,2})?)';
const THOUSANDS = new RegExp('^\\d{1,3}([,.' + SP + ']\\d{3})+$');
const SEPS = new RegExp('[,.' + SP + ']', 'g');

export function toNumber(s) {
  if (s == null) return null;
  const t = String(s).trim();
  // "14,615" / "14 615" / "14.615" as thousands; "17.4" / "17,4" as a decimal.
  if (THOUSANDS.test(t)) return Number(t.replace(SEPS, ''));
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// Labels may be one string or a list of translations: the first one found on the page is used.
function findLabel(text, labels) {
  // Turkish dotted capital İ lower-cases to two characters; map it to I first (same length, same indexes).
  const low = String(text || '').replace(/İ/g, 'I').toLowerCase();
  for (const l of Array.isArray(labels) ? labels : [labels]) {
    const i = low.indexOf(l.toLowerCase());
    if (i >= 0) return [i, l];
  }
  return [-1, ''];
}

// First number that appears within `span` characters after `label` (case-insensitive).
export function numberAfter(text, labels, span = 80) {
  const [i, label] = findLabel(text, labels);
  if (i < 0) return null;
  const m = text.slice(i + label.length, i + label.length + span).match(new RegExp(NUM));
  return m ? toNumber(m[1]) : null;
}

// Last number that appears within `span` characters before `label`.
export function numberBefore(text, labels, span = 40) {
  const [i] = findLabel(text, labels);
  if (i < 0) return null;
  const all = [...text.slice(Math.max(0, i - span), i).matchAll(new RegExp(NUM, 'g'))];
  return all.length ? toNumber(all[all.length - 1][1]) : null;
}

// ---------- labels (EN, FR, DE, ES, IT) ----------
export const L = {
  brand: ['professional brand', 'marque professionnelle', 'professionelle marke', 'marca profesional', 'brand professionale', 'profesyonel marka', '전문 브랜드'],
  find: ['find the right people', 'trouver les bonnes personnes', 'die richtigen personen finden', 'encontrar a las personas adecuadas', 'trovare le persone giuste', 'doğru kişileri bulun', 'doğru kişileri bulma', '적합한 사람 찾기', '적합한 인재 찾기'],
  engage: ['engage with insights', 'échanger des informations', 'echanger des informations', 'mit insights interagieren', 'interactuar ofreciendo información', 'interactuar ofreciendo informacion', 'interagire con approfondimenti', 'interagire con informazioni', 'öngörülerle etkileşim', 'içgörülerle etkileşim', '인사이트를 통한 소통', '인사이트로 소통'],
  relationships: ['build relationships', 'développer des relations', 'developper des relations', 'établir des relations', 'beziehungen aufbauen', 'establecer relaciones', 'crear relaciones', 'costruire relazioni', 'creare relazioni', 'ilişkiler kurun', 'ilişki kurma', '관계 구축'],
  outOf100: '(?:out of|sur|von|de|su)',
  industry: '(?:industry|secteur|branche|sector|settore|sektör|sektor|업계)',
  network: '(?:network|réseau|reseau|netzwerk|red|rete|ağınız|ağ|네트워크)',
  sent: '(?:sent|envoyée?s?|gesendet|enviadas?|inviat[oaie]|gönderildi|gönderilen|보냄|보낸 초대)',
  people: '(?:people|personnes|personen|personas|persone|kişiler|사람)',
  postImpressions: ['post impressions', 'impressions des posts', 'impressions de posts', 'beitragsimpressionen', 'impresiones de publicaciones', 'impressioni dei post', 'gönderi gösterimleri', '게시물 노출수', '게시물 노출'],
  impressions: ['impressions', 'impressionen', 'impresiones', 'impressioni', 'gösterimler', 'gösterim', '노출수'],
  followers: ['followers', 'abonnés', 'abonnes', 'follower', 'seguidores', 'takipçiler', 'takipçi', '팔로워'],
  profileViewers: ['profile viewers', 'profile views', 'visiteurs du profil', 'vues du profil', 'profilbesucher', 'profilaufrufe', 'visitas al perfil', 'visualizaciones del perfil', 'visualizzazioni del profilo', 'visitatori del profilo', 'profil görüntüleyenler', 'profil görüntülemeleri', '프로필 조회자', '프로필 조회'],
  searchAppearances: ['search appearances', 'apparitions dans les recherches', 'apparitions dans les résultats de recherche', 'in suchergebnissen', 'suchanfragen', 'apariciones en búsquedas', 'apariciones en busquedas', 'comparse nelle ricerche', 'apparizioni nelle ricerche', 'arama görünümleri', 'aramalarda görünme', '검색 노출'],
  engagements: ['social engagements', 'interactions sociales', 'interaktionen in sozialen medien', 'soziale interaktionen', 'interacciones sociales', 'interazioni social', 'sosyal etkileşimler', '소셜 참여', 'interaktionen', 'interacciones', 'interazioni', 'etkileşimler', '참여'],
  engagementsWord: ['engagements', 'interactions', 'interaktionen', 'interacciones', 'interazioni', 'etkileşimler', '참여'],
  impressionsRe: '(?:impressions|impressionen|impresiones|impressioni|gösterimler|노출수)',
  savedAll: '(?:all saved (?:leads|accounts)|tous les (?:leads|comptes) enregistrés|alle gespeicherten (?:leads|accounts|unternehmen)|todos los (?:leads|clientes|cuentas) guardad[oa]s|tutti i (?:lead|account) salvati|kaydedilen tüm (?:potansiyel müşteriler|hesaplar)|저장된 모든 (?:리드|계정))',
  leadsWord: '(?:leads?|accounts?|comptes?|unternehmen|cuentas?|clientes?|account|potansiyel müşteri|hesap|리드|계정)',
  inmail: '(?:inmail\\S*\\s+(?:messages|credits)|messages\\s+inmail\\S*|crédits\\s+inmail\\S*|inmail\\S*-nachrichten|mensajes\\s+(?:de\\s+)?inmail\\S*|messaggi\\s+inmail\\S*|inmail\\S*\\s+mesajları|inmail\\S*\\s*메시지)',
  available: '(?:available|disponibles?|verfügbar|disponibili|kullanılabilir|mevcut|개?\\s*사용\\s*가능)',
  inmailCredits: ['inmail credits', 'crédits inmail', 'inmail-guthaben', 'créditos de inmail', 'crediti inmail', 'inmail kredisi', 'inmail 크레딧'],
  savedLeads: ['saved leads', 'leads enregistrés', 'gespeicherte leads', 'leads guardados', 'lead salvati', 'kaydedilen potansiyel müşteriler', '저장된 리드'],
  savedAccounts: ['saved accounts', 'comptes enregistrés', 'gespeicherte accounts', 'gespeicherte unternehmen', 'cuentas guardadas', 'account salvati', 'kaydedilen hesaplar', '저장된 계정'],
  yourGroups: /your groups|groups listing|vos groupes|mes groupes|ihre gruppen|meine gruppen|tus grupos|mis grupos|i tuoi gruppi|i miei gruppi|gruplarınız|gruplarım|내 그룹/i,
  members: '(?:members?|membres?|mitglieder|mitglied|miembros?|membri|membro|üye|명의 회원|명)',
  loadingMore: /loading more results|chargement de résultats supplémentaires|weitere ergebnisse werden geladen|cargando más resultados|caricamento di altri risultati|daha fazla sonuç yükleniyor|결과 더 불러오는 중/i,
};

// Units of a relative age ("3 days ago", "il y a 3 jours", "vor 3 Tagen", "hace 3 días", "3 giorni fa").
const UNITS = [
  [/^(minute|minuten?|minutos?|minuti|minuto|dakika|분)/i, 0],
  [/^(hour|heures?|stunden?|horas?|ore|ora|saat|시간)/i, 0],
  [/^(day|jours?|tagen?|tag|días?|dias?|giorni|giorno|gün|일)/iu, 1],
  [/^(week|semaines?|wochen?|semanas?|settimane|settimana|hafta|주)/i, 7],
  [/^(month|mois|monaten?|monat|mes(es)?|mesi|mese|ay|개월|달)/i, 30],
  [/^(year|ans?|années?|annees?|jahren?|jahr|años?|anos?|anni|anno|yıl|sene|년)/i, 365],
];
const TODAY = /^(today|aujourd['’]hui|heute|hoy|oggi|just now|à l['’]instant|gerade eben|ahora|adesso|bugün|şimdi|오늘|방금)$/i;
const YESTERDAY = /^(yesterday|hier|gestern|ayer|ieri|dün|어제)$/i;

// Days for a relative age phrase, or null. Accepts every language above, with the unit after the number.
export function relativeDays(phrase) {
  const t = String(phrase || '').trim().toLowerCase();
  if (TODAY.test(t)) return 0;
  if (YESTERDAY.test(t)) return 1;
  const m = t.match(/(\d+)\s*(\p{L}+)/u);
  if (!m) return null;
  for (const [re, days] of UNITS) if (re.test(m[2])) return Number(m[1]) * days;
  return null;
}

const clampPart = (n) => (n != null && n >= 0 && n <= 25 ? n : null);

// linkedin.com/sales/ssi
export function parseSsi(text) {
  text = String(text || '').replace(/İ/g, 'I');
  const parts = {
    brand: clampPart(numberAfter(text, L.brand, 60)),
    find: clampPart(numberAfter(text, L.find, 60)),
    engage: clampPart(numberAfter(text, L.engage, 60)),
    relationships: clampPart(numberAfter(text, L.relationships, 60)),
  };
  const known = Object.values(parts).filter((v) => v != null);
  // Live page (2026-11-14): "…Remaining points 37 \n 63 \n out of 100". The heading is followed by "1 of 1",
  // so the total is read from the number just before "out of 100" ("sur 100", "von 100", "de 100", "su 100").
  const tm = text.match(new RegExp('(\\d{1,3}(?:[.,]\\d+)?)\\s*\\n?\\s*' + L.outOf100 + '\\s+100', 'i'));
  const tm2 = tm ? null : text.match(/(?:100\s*üzerinden|100\s*점\s*중)\s*(\d{1,3})/i) || text.match(/(\d{1,3})\s*점?\s*\/\s*100\b/);
  let total = tm || tm2 ? Math.round(Number((tm || tm2)[1].replace(',', '.'))) : null;
  if (total == null || total > 100) total = null;
  if (total == null && known.length === 4) total = Math.round(known.reduce((a, b) => a + b, 0));
  const industryTop = topPercent(text, L.industry);
  const networkTop = topPercent(text, L.network);
  if (total == null && known.length === 0) return null;
  return { total, ...parts, industryTop, networkTop };
}

// "Top 2%" closest after the word "industry" / "network" (e.g. "Industry SSI rank  Top 2%", "Top 2 %").
function topPercent(text, word) {
  // EN/FR/DE/ES/IT "Top 2%" / "Top 2 %"; TR "İlk %2" / "En iyi %2"; KO "상위 2%".
  const re = new RegExp(word + '[^%]{0,60}?top\\s+(\\d{1,2})[\\s' + SP + ']*%', 'i');
  const m = text.match(re) ||
    text.match(new RegExp(word + '[^%]{0,60}?(?:i̇lk|ilk|en iyi)\\s*%\\s*(\\d{1,2})', 'i')) ||
    text.match(new RegExp(word + '[^%]{0,60}?상위\\s*(\\d{1,2})\\s*%', 'i'));
  return m ? Number(m[1]) : null;
}

// linkedin.com/mynetwork/invitation-manager/sent/
// Ages come from lines like "Sent 3 days ago", "Envoyée il y a 3 jours", "Gesendet vor 3 Tagen",
// "Enviada hace 3 días", "Inviato 3 giorni fa", "Sent today".
export function parseInvitations(text) {
  const ages = { under1w: 0, w1: 0, w2plus: 0 };
  let read = 0;
  const sentRe = new RegExp('^\\s*' + L.sent + '(?=\\s|$)\\s*(.{0,40})$|^(.{0,40}?)\\s*' + L.sent + '\\s*$', 'i');
  for (const line of String(text || '').split('\n')) {
    const m = line.match(sentRe);
    if (!m) continue;
    const rest = (m[1] ?? m[2] ?? '').replace(/^(il y a|vor|hace)\s+/i, '').replace(/\s*(ago|fa|önce|전)\s*$/i, '').trim();
    const days = relativeDays(rest);
    if (days == null) continue;
    read++;
    if (days < 7) ages.under1w++;
    else if (days < 14) ages.w1++;
    else ages.w2plus++;
  }
  // Live page: "Sent \n People 484" (older layouts: "People (484)"; FR "Personnes (484)", DE "Personen").
  const pm =
    text.match(new RegExp('(?<![A-Za-zÀ-ÿ])' + L.people + '\\s*\\(?\\s*(\\d[\\d,.' + SP + ']*)\\s*\\)?', 'i')) ||
    text.match(new RegExp('\\b' + L.sent + '\\s*\\(\\s*(\\d[\\d,]*)\\s*\\)', 'i'));
  const pending = pm ? toNumber(pm[1].trim()) : null;
  if (!read && pending == null) return null;
  return { pending: pending ?? read, read, ...ages };
}

// linkedin.com/dashboard/  (the user's own private dashboard)
export function parseDashboard(text) {
  const out = {
    impressions: numberBefore(text, L.postImpressions) ?? numberBefore(text, L.impressions),
    followers: numberBefore(text, L.followers) ?? numberAfter(text, L.followers, 20),
    profileViewers: numberBefore(text, L.profileViewers),
    searchAppearances: numberBefore(text, L.searchAppearances),
  };
  return Object.values(out).some((v) => v != null) ? out : null;
}

// linkedin.com/analytics/creator/content/  — engagements over the period shown.
export function parseContent(text) {
  // Live page: "90 days | Impressions | 14,616 | Impressions | 279% … Engagement | 38 | Social engagements".
  const im = text.match(new RegExp(L.impressionsRe + '\\s*\\n?\\s*(\\d[\\d,.' + SP + ']*\\d|\\d)\\b', 'i'));
  // Most specific wording first: FR has both "Interactions" (heading) and "Interactions sociales".
  let em = null;
  for (const w of L.engagements) {
    em = text.match(new RegExp('(\\d[\\d,.' + SP + ']*\\d|\\d)\\s*\\n?\\s*' + w + '(?![a-zà-ÿ])', 'i'));
    if (em) break;
  }
  const impressions = im ? toNumber(im[1]) : null;
  const engagements = em ? toNumber(em[1]) : numberBefore(text, L.engagementsWord, 40);
  if (impressions == null && engagements == null) return null;
  return { impressions, engagements };
}

const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  // FR / DE / ES / IT short forms that differ from English
  janv: 0, févr: 1, fevr: 1, fév: 1, fev: 1, mars: 2, avr: 3, mai: 4, juin: 5, juil: 6, août: 7, aout: 7, sept: 8, déc: 11,
  jän: 0, mär: 2, mrz: 2, okt: 9, dez: 11,
  ene: 0, abr: 3, ago: 7, dic: 11,
  gen: 0, mag: 4, giu: 5, lug: 6, set: 8, ott: 9,
};
function monthIndex(word) {
  const w = String(word || '').toLowerCase().replace(/\./g, '');
  for (const k of [w, w.slice(0, 5), w.slice(0, 4), w.slice(0, 3)]) if (k in MONTHS) return MONTHS[k];
  return undefined;
}

// Numeric dates: US "11/3/2026" (month first) unless the first part cannot be a month or the
// date uses dots ("13.11.2026", European). `dayFirst` forces day-first (non-English pages).
function numericDate(a, b, y, sep, dayFirst) {
  a = Number(a); b = Number(b); y = Number(y);
  const df = dayFirst || sep === '.' || a > 12;
  return df ? new Date(y, b - 1, a) : new Date(y, a - 1, b);
}

// Days since a date written as "Nov 3, 2026", "3 Nov 2026", "3 nov. 2026", "11/3/2026", "13.11.2026",
// "Today", "3 days ago", "il y a 3 jours"…
export function daysAgo(s, now = new Date(), dayFirst = false) {
  const t = s.trim().toLowerCase();
  if (TODAY.test(t) || /just now|minute|hour/.test(t)) return 0;
  if (YESTERDAY.test(t)) return 1;
  let m = t.match(/^(\d+)\s*(d|w|mo|y)\b/);
  if (m) return Number(m[1]) * { d: 1, w: 7, mo: 30, y: 365 }[m[2]];
  const rel = t.replace(/^(il y a|vor|hace)\s+/, '').replace(/\s*(ago|fa|önce|전)$/, '');
  if (/^\d+\s*\p{L}+$/u.test(rel)) {
    const r = relativeDays(rel);
    if (r != null) return r;
  }
  let d = null;
  const W = '([a-zà-ÿ]{3,5})[a-zà-ÿ]*\\.?';
  if ((m = t.match(new RegExp(W + '\\s+(\\d{1,2}),?\\s+(\\d{4})'))) && monthIndex(m[1]) != null) d = new Date(Number(m[3]), monthIndex(m[1]), Number(m[2]));
  else if ((m = t.match(new RegExp('(\\d{1,2})\\.?\\s+(?:de\\s+)?' + W + '\\s+(?:de\\s+)?(\\d{4})'))) && monthIndex(m[2]) != null) d = new Date(Number(m[3]), monthIndex(m[2]), Number(m[1]));
  else if ((m = t.match(/(\d{4})[.\-\/]\s*(\d{1,2})[.\-\/]\s*(\d{1,2})\.?/))) d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  else if ((m = t.match(/(\d{1,2})([\/.])(\d{1,2})\2(\d{4})/))) d = numericDate(m[1], m[3], m[4], m[2], dayFirst);
  else if ((m = t.match(new RegExp(W + '\\s+(?:de\\s+)?(\\d{4})'))) && monthIndex(m[1]) != null) d = new Date(Number(m[2]), monthIndex(m[1]), 15);
  if (!d || Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.round((now - d) / 86400000));
}

const DATE_RE =
  /\b(today|yesterday|aujourd['’]hui|hier|heute|gestern|hoy|ayer|oggi|ieri|\d+\s*(?:days?|weeks?|months?|years?)\s+ago|[A-Z][a-z]{2}[a-z]*\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\.?\s+[A-Za-zÀ-ÿ]{3}[a-zà-ÿ]*\.?\s+\d{4}|\d{1,2}[\/.]\d{1,2}[\/.]\d{4}|[A-Z][a-z]{2}[a-z]*\.?\s+\d{4})\b/g;

const DATE_LINE = /^(\d{4}[.\-\/]\s*\d{1,2}[.\-\/]\s*\d{1,2}\.?|\d{1,2}[\/.]\d{1,2}[\/.]\d{4}|[A-Z][a-z]{2}[a-z]*\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\.?\s+[A-Za-zÀ-ÿ]{3}[a-zà-ÿ]*\.?\s+\d{4})$/;

// linkedin.com/sales/lists/people and /sales/lists/company
// Each custom list row shows a size ("123 leads"/"45 accounts") and a last-updated date.
// Only counts and dates are kept; list names are never returned.
export function parseLists(text, now = new Date()) {
  // Live layout (2026-11-14): a table "Name | Leads | Last updated"; each row's text is
  // "<name>\n <count>\n\t11/13/2026\t". One date-only line = one list.
  const saved = text.match(new RegExp(L.savedAll + '\\s*\\((\\d[\\d,.' + SP + ']*)\\)', 'i'));
  const savedTotal = saved ? toNumber(saved[1]) : null;
  const lines = text.split('\n');
  // Day-first when any numeric date on the page cannot be month-first (e.g. 13/11/2026), or uses dots.
  const dayFirst = /\b(1[3-9]|2\d|3[01])\/\d{1,2}\/\d{4}\b/.test(text) || /\b\d{1,2}\.\d{1,2}\.\d{4}\b/.test(text);
  const tableRows = [];
  for (let i = 0; i < lines.length; i++) {
    const d = lines[i].trim();
    if (!DATE_LINE.test(d)) continue;
    const prev = (lines[i - 1] || '').trim();
    tableRows.push({ size: /^\d[\d,.]*$/.test(prev) ? toNumber(prev) : null, updatedDaysAgo: daysAgo(d, now, dayFirst) });
  }
  if (tableRows.length) {
    return {
      lists: tableRows.length,
      updated30d: tableRows.filter((r) => r.updatedDaysAgo != null && r.updatedDaysAgo <= 30).length,
      items: tableRows.reduce((a, r) => a + (r.size || 0), 0),
      savedTotal,
    };
  }
  const rows = [];
  const re = new RegExp('(\\d[\\d,]*)\\s+' + L.leadsWord + '\\b', 'gi');
  const hits = [...text.matchAll(re)];
  for (let k = 0; k < hits.length; k++) {
    const start = hits[k].index;
    const end = k + 1 < hits.length ? hits[k + 1].index : Math.min(text.length, start + 300);
    const seg = text.slice(start, end);
    const dates = [...seg.matchAll(DATE_RE)].map((x) => daysAgo(x[1], now, dayFirst)).filter((x) => x != null);
    rows.push({ size: toNumber(hits[k][1]), updatedDaysAgo: dates.length ? Math.min(...dates) : null });
  }
  if (!rows.length) return savedTotal == null ? null : { lists: 0, updated30d: 0, items: 0, savedTotal };
  return {
    savedTotal,
    lists: rows.length,
    updated30d: rows.filter((r) => r.updatedDaysAgo != null && r.updatedDaysAgo <= 30).length,
    items: rows.reduce((a, r) => a + (r.size || 0), 0),
  };
}

// Sales Navigator settings: InMail credits left, saved leads/accounts totals.
export function parseSalesNav(text) {
  const out = {
    // Live: Sales Navigator settings shows "InMail™ messages \n 0 available." (FR "… 0 disponibles", DE "0 verfügbar").
    inmailLeft: (() => {
      const m = text.match(new RegExp(L.inmail + '\\s*\\n?\\s*(\\d[\\d,]*)\\s*' + L.available, 'i'));
      return m ? toNumber(m[1]) : numberBefore(text, L.inmailCredits, 30) ?? numberAfter(text, L.inmailCredits, 30);
    })(),
    savedLeads: numberBefore(text, L.savedLeads, 30) ?? numberAfter(text, L.savedLeads, 30),
    savedAccounts: numberBefore(text, L.savedAccounts, 30) ?? numberAfter(text, L.savedAccounts, 30),
  };
  return Object.values(out).some((v) => v != null) ? out : null;
}

// linkedin.com/groups/  ("Groups listing / Your groups / Requested / Create group").
// Each joined group shows a line such as "481,559 members" / "481 559 membres" / "1 member". Only the
// number of such lines is kept; group names are never returned. `loading` is true while LinkedIn
// still shows "Loading more results" (the list lazy-loads on scroll).
export function parseGroups(text) {
  const t = String(text || '');
  if (!L.yourGroups.test(t)) return null;
  const re = new RegExp('^\\s*\\d{1,3}(?:[,.' + SP + ']\\d{3})*\\s*' + L.members + '\\s*$', 'gim');
  // KO also writes "회원 481,559명" / "멤버 12명".
  const ko = /^\s*(?:회원|멤버)\s*\d{1,3}(?:,\d{3})*\s*명\s*$/gm;
  const joined = (t.match(re) || []).length + (t.match(ko) || []).length;
  return { joined, loading: L.loadingMore.test(t) };
}

// "Show more results" on the groups list, in every supported language (used by the service worker).
export const SHOW_MORE = /^\s*(show more results|afficher plus de résultats|voir plus de résultats|weitere ergebnisse anzeigen|mehr ergebnisse anzeigen|mostrar más resultados|ver más resultados|mostra altri risultati|visualizza altri risultati|daha fazla sonuç göster|결과 더보기|더보기)\s*$/i;
