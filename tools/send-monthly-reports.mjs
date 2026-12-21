// Fixed application endpoint. The server chooses the previous month, opted-in members'
// stored addresses, and the configured admin inbox; this runner cannot set recipients.
const url = 'https://gauge.gershon.ai/api/reports/monthly/send';
let sent = 0;
for (let batch = 0; batch < 1000; batch++) {
  let response, result;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(60000) });
      result = await response.json();
      if (response.ok || (response.status !== 429 && response.status < 500)) break;
    } catch (error) { if (attempt === 2) throw error; }
    await new Promise(resolve => setTimeout(resolve, 1500 * 2 ** attempt));
  }
  if (!response?.ok || result?.error) throw new Error(`Monthly delivery failed: ${result?.error || response?.status || 'network error'}`);
  if (result.skipped && result.skipped !== 'already_completed') throw new Error(`Monthly delivery skipped: ${result.skipped}`);
  sent += Number(result.sent) || 0;
  if (!result.pending) { console.log(`Monthly reports complete for ${result.month}: ${sent} personal PDF(s), admin summary ${result.adminSent ? 'sent' : 'already delivered'}.`); process.exit(0); }
}
throw new Error('Monthly delivery exceeded the bounded batch limit. Check the dispatch state before retrying.');
