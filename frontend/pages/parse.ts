import type { Transaction } from '../src/types'

const dateStart = /^(\d{1,2})[.\s/-]+(\d{1,2}|[a-z]{3})[.\s/-]+(\d{4}|\d{2})\b\s*/i
const money = /(?:^|\s|₹)(-?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2})(?:\s*(Cr|Dr)\b)?/gi
const amount = (s: string) => Math.round(Number(s.replaceAll(',', '')) * 100)
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')

function isoDate(m: RegExpMatchArray) {
  const mon = Number(m[2]) || months.indexOf(m[2].toLowerCase()) + 1
  const y = m[3].length === 2 ? '20' + m[3] : m[3]
  const iso = [y, String(mon).padStart(2, '0'), m[1].padStart(2, '0')].join('-')
  const date = new Date(iso + 'T00:00:00Z')
  return Number.isFinite(+date) && date.toISOString().startsWith(iso) ? iso : ''
}

export async function readPDF(file: File, password?: string) {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({ data: await file.arrayBuffer(), password, isEvalSupported: false })
  const lines: { page: number; text: string }[] = []
  try {
    const doc = await task.promise
    for (let page = 1; page <= doc.numPages; page++) {
      const sheet = await doc.getPage(page)
      const { items } = await sheet.getTextContent()
      const parts = items.flatMap(i => 'str' in i && i.str.trim()
        ? [{ x: i.transform[4], y: i.transform[5], text: i.str.trim() }] : [])
      if (!parts.length) throw Error('Page ' + page + ' has no selectable text. Scans require the Python app.')
      const groups: (typeof parts)[] = []
      for (const part of parts.sort((a,b) => b.y - a.y)) {
        const row = groups.at(-1)
        if (row && row[0].y - part.y < 3) row.push(part)
        else groups.push([part])
      }
      for (const row of groups) lines.push({page, text: row.sort((a,b) => a.x - b.x).map(i => i.text).join(' ')})
      sheet.cleanup()
    }
    return { lines, pages: doc.numPages }
  } finally {
    await task.destroy()
  }
}

// Require explicit transaction amounts and running balances. Never infer a missing amount.
export function parseRows(lines: {page: number; text: string}[], id: string) {
  const header = lines.slice(0,40).map(l => l.text).join('\n')
  const bank = header.match(/state bank of india|\bSBI\b|HDFC Bank|ICICI Bank|Axis Bank|Kotak Mahindra Bank/i)?.[0]
  const account = header.match(/(?:account|a\/c)\s*(?:no\.?|number)?\s*[:\-]?\s*[\dx*]{4,}(\d{4})\b/i)?.[1]
  const opening = header.match(/(?:opening balance|balance b\/f)\s*[:₹\s]*(-?[\d,]+\.\d{2})/i)
  const candidates = []
  for (const {page,text} of lines) {
    const match = text.match(dateStart)
    if (!match || !isoDate(match)) continue
    const tail = text.slice(match[0].length).replace(dateStart, '')
    const values = [...tail.matchAll(money)]
    if (values.length < 2) continue
    const end = values.at(-1)!
    const both = values.length >= 3 && (amount(values.at(-3)![1]) === 0 || amount(values.at(-2)![1]) === 0)
    const left = values.at(both ? -3 : -2)!
    const right = values.at(-2)!
    const description = tail.slice(0,left.index).trim().replace(/\d{8,}/g, s => '••••' + s.slice(-4))
    const sum = Math.abs(amount(left[1]) || amount(right[1]))
    if (!description || !sum) continue
    const balance = amount(end[1]) * (end[2]?.toLowerCase() === 'dr' ? -1 : 1)
    candidates.push({page, date: isoDate(match), description, sum, balance,
      direction: both ? (amount(left[1]) ? 'dr' : 'cr') : right[2]?.toLowerCase()})
  }
  if (!candidates.length) throw Error('No readable transactions found. Choose a digital PDF with dates, amounts and running balances on the same line.')
  if (candidates[0].date > candidates.at(-1)!.date) candidates.reverse()
  let previous = opening ? amount(opening[1]) : undefined
  const rows: Transaction[] = []
  for (const { page, date, description, sum, balance, direction } of candidates) {
    const delta = previous == null ? undefined : balance - previous
    const flags: string[] = []
    let credit = direction === 'cr'
    if (delta != null && Math.abs(delta) === sum) {
      credit = delta > 0
      if (direction && credit !== (direction === 'cr')) flags.push('Check debit or credit')
    } else {
      if (delta != null) flags.push('Running balance mismatch')
      if (!direction) {
        credit = /\b(cr|credit|deposit|salary|refund|received)\b/i.test(description)
        flags.push('Confirm debit or credit')
      }
    }
    previous = balance
    const now = new Date().toISOString()
    rows.push({ id: crypto.randomUUID(), statement_id: id, date, description,
      source_page: page, balance: balance / 100, [credit ? 'credit' : 'debit']: sum / 100,
      validation_flags: flags, category: 'Uncategorized', classification_method: 'unclassified',
      review_status: 'review_required', created_at: now, updated_at: now })
  }
  return { rows, bank_name: bank, account_number_masked: account ? '•••• •••• ' + account : undefined,
    opening_balance: opening ? amount(opening[1])/100 : undefined, closing_balance: rows.at(-1)?.balance,
    statement_period_start: rows[0].date, statement_period_end: rows.at(-1)?.date }
}
