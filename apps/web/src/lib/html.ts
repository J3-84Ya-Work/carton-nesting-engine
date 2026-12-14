/** escape text going into an HTML document string — job, SKU and customer names are user input and
 * these documents are written into a same-origin window */
export const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** open a printable document ("Save as PDF" in the print dialog) */
export function printHtml(html: string) {
  const w = window.open('', '_blank');
  if (!w) {
    alert('Allow pop-ups for this site to print.');
    return;
  }
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 200);
}

/** one CSV cell: quoted, and defused so a name starting with = + - @ can't run as a spreadsheet formula */
export const csvCell = (v: unknown): string => {
  const s = String(v ?? '');
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
