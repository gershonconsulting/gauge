document.getElementById('print-report')?.addEventListener('click', () => window.print());
const month = document.querySelector('input[name="month"]')?.value;
if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(month || '')) {
  const download = document.createElement('a');
  download.href = '/monthly-report.pdf?month=' + month;
  download.download = 'Gauge-usage-' + month + '.pdf';
  download.textContent = 'Download PDF';
  document.getElementById('print-report')?.before(download);
}
for (const link of document.querySelectorAll('.controls a')) link.style.color = '#444444';
