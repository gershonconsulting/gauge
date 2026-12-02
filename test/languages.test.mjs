// 0.6.0: LinkedIn shown in French, German, Spanish or Italian (Amphasys reads LinkedIn in German).
// Fixtures are shaped like the English live pages with LinkedIn's translated wording; still to be
// checked on a live account in each language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSsi, parseInvitations, parseDashboard, parseContent, parseLists, parseSalesNav, parseGroups, daysAgo, toNumber, SHOW_MORE } from '../extension/parsers.js';
import { parsePageVisitors, savedTotal } from '../extension/page-parsers.js';

const NOW = new Date(2026, 10, 14);

test('numbers: decimal comma and French thousand spaces', () => {
  assert.equal(toNumber('17,4'), 17.4);
  assert.equal(toNumber('14 615'), 14615);
  assert.equal(toNumber('14 615'), 14615);
  assert.equal(toNumber('14.615'), 14615);
  assert.equal(toNumber('14,615'), 14615);
});

test('SSI in FR / DE / ES / IT', () => {
  const fr = 'Votre Social Selling Index\n63\nsur 100\nÉtablir votre marque professionnelle\n17,4\nTrouver les bonnes personnes\n11,7\nÉchanger des informations\n8,5\nDévelopper des relations\n25\nClassement SSI du secteur\nTop 2 %\nClassement SSI du réseau\nTop 6 %';
  assert.deepEqual(parseSsi(fr), { total: 63, brand: 17.4, find: 11.7, engage: 8.5, relationships: 25, industryTop: 2, networkTop: 6 });
  const de = 'Ihr Social Selling Index\n63\nvon 100\nProfessionelle Marke aufbauen\n17,4\nDie richtigen Personen finden\n11,7\nMit Insights interagieren\n8,5\nBeziehungen aufbauen\n25\nSSI-Rang in Ihrer Branche\nTop 2 %\nSSI-Rang in Ihrem Netzwerk\nTop 6 %';
  assert.deepEqual(parseSsi(de), { total: 63, brand: 17.4, find: 11.7, engage: 8.5, relationships: 25, industryTop: 2, networkTop: 6 });
  const es = 'Tu Social Selling Index\n63\nde 100\nEstablecer tu marca profesional\n17,4\nEncontrar a las personas adecuadas\n11,7\nInteractuar ofreciendo información\n8,5\nEstablecer relaciones\n25';
  assert.equal(parseSsi(es).total, 63);
  assert.equal(parseSsi(es).engage, 8.5);
  const it = 'Il tuo Social Selling Index\n63\nsu 100\nCostruire il tuo brand professionale\n17,4\nTrovare le persone giuste\n11,7\nInteragire con approfondimenti\n8,5\nCostruire relazioni\n25';
  assert.equal(parseSsi(it).relationships, 25);
});

test('sent invitations in FR / DE / ES / IT', () => {
  const fr = 'Envoyées\nPersonnes (484)\nEnvoyée aujourd’hui\nEnvoyée il y a 3 jours\nEnvoyée il y a 1 semaine\nEnvoyée il y a 2 semaines\nEnvoyée il y a 1 mois';
  assert.deepEqual(parseInvitations(fr), { pending: 484, read: 5, under1w: 2, w1: 1, w2plus: 2 });
  const de = 'Gesendet\nPersonen 484\nGesendet heute\nGesendet vor 3 Tagen\nGesendet vor 1 Woche\nGesendet vor 2 Wochen\nGesendet vor 1 Monat';
  assert.deepEqual(parseInvitations(de), { pending: 484, read: 5, under1w: 2, w1: 1, w2plus: 2 });
  const es = 'Enviadas\nPersonas (484)\nEnviada hoy\nEnviada hace 3 días\nEnviada hace 1 semana\nEnviada hace 2 semanas\nEnviada hace 1 mes';
  assert.deepEqual(parseInvitations(es), { pending: 484, read: 5, under1w: 2, w1: 1, w2plus: 2 });
  const it = 'Inviati\nPersone 484\nInviato oggi\nInviato 3 giorni fa\nInviato 1 settimana fa\nInviato 2 settimane fa\nInviato 1 mese fa';
  assert.deepEqual(parseInvitations(it), { pending: 484, read: 5, under1w: 2, w1: 1, w2plus: 2 });
});

test('dashboard and content in FR / DE', () => {
  const fr = parseDashboard('Tableau de bord\n1 234\nImpressions des posts\n2 345\nAbonnés\n56\nVisiteurs du profil\n78\nApparitions dans les recherches');
  assert.deepEqual(fr, { impressions: 1234, followers: 2345, profileViewers: 56, searchAppearances: 78 });
  const de = parseDashboard('1.234\nBeitragsimpressionen\n2.345\nFollower\n56\nProfilbesucher');
  assert.equal(de.impressions, 1234);
  assert.equal(de.followers, 2345);
  assert.equal(de.profileViewers, 56);
  assert.deepEqual(parseContent('90 jours\nImpressions\n14 616\nInteractions\n38\nInteractions sociales'), { impressions: 14616, engagements: 38 });
  assert.deepEqual(parseContent('90 Tage\nImpressionen\n14.616\n38\nInteraktionen'), { impressions: 14616, engagements: 38 });
});

test('day-first and translated dates', () => {
  assert.equal(daysAgo('13/11/2026', NOW), 1);
  assert.equal(daysAgo('03/11/2026', NOW, true), 11);
  assert.equal(daysAgo('13.11.2026', NOW), 1);
  assert.equal(daysAgo('3 nov. 2026', NOW), 11);
  assert.equal(daysAgo('3. Okt. 2026', NOW), 42);
  assert.equal(daysAgo('3 de dic. de 2025', NOW) > 300, true);
  assert.equal(daysAgo('il y a 3 jours', NOW), 3);
  assert.equal(daysAgo('vor 2 Wochen', NOW), 14);
  assert.equal(daysAgo('aujourd’hui', NOW), 0);
  assert.equal(daysAgo('ieri', NOW), 1);
  // English unchanged
  assert.equal(daysAgo('11/3/2026', NOW), 11);
});

test('lists, saved totals, InMail, groups, Page visitors in FR / DE / ES / IT', () => {
  const lists = parseLists('Tous les leads enregistrés (7 441)\nNom\tLeads\tDernière mise à jour\nListe A\n120\n\t13/11/2026\t\nListe B\n30\n\t02/09/2026\t', NOW);
  assert.deepEqual(lists, { lists: 2, updated30d: 1, items: 150, savedTotal: 7441 });
  assert.equal(savedTotal('Alle gespeicherten Leads (7441)'), 7441);
  assert.equal(savedTotal('Buscar en cuentas guardadas (10000)'), 10000);
  assert.equal(savedTotal('Tutti i lead salvati (12)'), 12);
  assert.equal(parseSalesNav('Messages InMail\n5 disponibles').inmailLeft, 5);
  assert.equal(parseSalesNav('InMail-Nachrichten\n0 verfügbar').inmailLeft, 0);
  assert.equal(parseSalesNav('Mensajes de InMail\n12 disponibles').inmailLeft, 12);
  assert.equal(parseSalesNav('Messaggi InMail\n3 disponibili').inmailLeft, 3);
  assert.deepEqual(parseGroups('Vos groupes\nGroupe A\n481 559 membres\nGroupe B\n1 membre'), { joined: 2, loading: false });
  assert.deepEqual(parseGroups('Ihre Gruppen\nA\n12.345 Mitglieder\nB\n7 Mitglieder\nWeitere Ergebnisse werden geladen'), { joined: 2, loading: true });
  assert.deepEqual(parseGroups('Tus grupos\nA\n2 miembros'), { joined: 1, loading: false });
  assert.deepEqual(parseGroups('I tuoi gruppi\nA\n2 membri'), { joined: 1, loading: false });
  assert.equal(SHOW_MORE.test('Afficher plus de résultats'), true);
  assert.equal(SHOW_MORE.test('Weitere Ergebnisse anzeigen'), true);
  assert.equal(SHOW_MORE.test('Show more results'), true);
  assert.deepEqual(parsePageVisitors('Visiteurs uniques\n1 234'), { visitors30d: 1234 });
  assert.deepEqual(parsePageVisitors('Eindeutige Besucher\n87'), { visitors30d: 87 });
});

test('0.7.0: Turkish and Korean', () => {
  const tr = 'Social Selling Index\n100 üzerinden 63\nProfesyonel marka oluşturun\n17,4\nDoğru kişileri bulun\n11,7\nÖngörülerle etkileşim kurun\n8,5\nİlişkiler kurun\n25\nSektör SSI sıralaması\nİlk %2\nAğınızdaki SSI sıralaması\nİlk %6';
  assert.deepEqual(parseSsi(tr), { total: 63, brand: 17.4, find: 11.7, engage: 8.5, relationships: 25, industryTop: 2, networkTop: 6 });
  const ko = '소셜 셀링 지수\n63/100\n전문 브랜드 구축\n17.4\n적합한 사람 찾기\n11.7\n인사이트를 통한 소통\n8.5\n관계 구축\n25\n업계 SSI 순위\n상위 2%\n네트워크 SSI 순위\n상위 6%';
  assert.deepEqual(parseSsi(ko), { total: 63, brand: 17.4, find: 11.7, engage: 8.5, relationships: 25, industryTop: 2, networkTop: 6 });
  const trInv = 'Gönderilen\nKişiler (484)\nBugün gönderildi\n3 gün önce gönderildi\n1 hafta önce gönderildi\n2 hafta önce gönderildi\n1 ay önce gönderildi';
  assert.deepEqual(parseInvitations(trInv), { pending: 484, read: 5, under1w: 2, w1: 1, w2plus: 2 });
  const koInv = '보낸 초대\n사람 484\n오늘 보냄\n3일 전 보냄\n1주 전 보냄\n2주 전 보냄\n1개월 전 보냄';
  assert.deepEqual(parseInvitations(koInv), { pending: 484, read: 5, under1w: 2, w1: 1, w2plus: 2 });
  assert.equal(daysAgo('3 gün önce', NOW), 3);
  assert.equal(daysAgo('2주 전', NOW), 14);
  assert.equal(daysAgo('2026. 11. 13.', NOW), 1);
  assert.equal(daysAgo('2026-11-13', NOW), 1);
  assert.deepEqual(parseDashboard('1.234\nGönderi gösterimleri\n2.345\nTakipçiler\n56\nProfil görüntüleyenler'), { impressions: 1234, followers: 2345, profileViewers: 56, searchAppearances: null });
  assert.deepEqual(parseDashboard('1,234\n게시물 노출수\n2,345\n팔로워\n56\n프로필 조회자\n78\n검색 노출'), { impressions: 1234, followers: 2345, profileViewers: 56, searchAppearances: 78 });
  assert.deepEqual(parseContent('90 gün\nGösterimler\n14.616\n38\nSosyal etkileşimler'), { impressions: 14616, engagements: 38 });
  assert.deepEqual(parseContent('90일\n노출수\n14,616\n38\n소셜 참여'), { impressions: 14616, engagements: 38 });
  assert.equal(parseSalesNav('InMail mesajları\n5 kullanılabilir').inmailLeft, 5);
  assert.equal(parseSalesNav('InMail 메시지\n5개 사용 가능').inmailLeft, 5);
  assert.deepEqual(parseGroups('Gruplarınız\nA\n481.559 üye\nB\n1 üye'), { joined: 2, loading: false });
  assert.deepEqual(parseGroups('내 그룹\nA\n회원 481,559명\nB\n12명'), { joined: 2, loading: false });
  assert.equal(savedTotal('Kaydedilen tüm potansiyel müşteriler (7441)'), 7441);
  assert.equal(savedTotal('저장된 모든 리드 (7441)'), 7441);
  assert.deepEqual(parseLists('저장된 모든 리드 (12)\nA\n120\n\t2026. 11. 13.\t', NOW), { lists: 1, updated30d: 1, items: 120, savedTotal: 12 });
  assert.equal(SHOW_MORE.test('Daha fazla sonuç göster'), true);
  assert.equal(SHOW_MORE.test('결과 더보기'), true);
  assert.deepEqual(parsePageVisitors('Tekil ziyaretçiler\n87'), { visitors30d: 87 });
  assert.deepEqual(parsePageVisitors('순 방문자\n87'), { visitors30d: 87 });
});
