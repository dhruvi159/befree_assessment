import type { Statement, Transaction, TransactionUpdate, AnalyticsData } from '../src/types'
import { parseRows, readPDF } from './parse'

declare const __CATEGORIES__: { name: string; priority: number; keywords: string[]; regex_patterns: string[] }[]
const categories = __CATEGORIES__.sort((a,b) => b.priority - a.priority).map(c => ({
  name: c.name, words: c.keywords.map(w => String(w).toLowerCase()),
  patterns: c.regex_patterns.map(p => new RegExp(p.replace('(?i)', ''), 'i')),
}))
export const categoryNames = categories.map(c => c.name)
export const overrides = new Map<string,string>()
const records = new Map<string,{ statement: Statement; rows: Transaction[] }>()
const rowsOf = (id: string) => records.get(id)!.rows

function classify(t: Transaction) {
  if (t.classification_method === 'manual') return
  const desc = (t.description || '').toLowerCase()
  const custom = [...overrides].find(([word]) => desc.includes(word))
  const match = custom?.[1] ?? categories.find(c =>
    c.words.some(word => desc.includes(word)) || c.patterns.some(pattern => pattern.test(desc)))?.name
  t.category = match || 'Uncategorized'
  const known = t.category !== 'Uncategorized'
  t.classification_method = known ? 'rule_based' : 'unclassified'
  t.review_status = known && !t.validation_flags.length ? 'pending' : 'review_required'
}

export async function uploadStatement(file: File, password?: string) {
  const id = crypto.randomUUID()
  const { lines, pages } = await readPDF(file, password)
  const { rows, ...details } = parseRows(lines, id)
  rows.forEach(classify)
  const statement: Statement = { id, ...details, original_filename: file.name, file_size: file.size,
    page_count: pages, pdf_type: 'text_based', status: 'completed', processing_progress: 100,
    processing_message: rows.length + ' rows extracted. Check dates, totals and debit or credit amounts against the PDF.',
    created_at: new Date().toISOString() }
  records.set(id, {statement, rows})
  return statement
}
export async function getStatements() {
  return [...records.values()].map(r => r.statement).reverse()
}
export async function getStatementStatus(id: string) { return records.get(id)!.statement }
export async function classifyStatement(id: string) { rowsOf(id).forEach(classify) }
export async function getTransactions(id: string, f: {
  page: number; page_size: number; search?: string; category?: string; review_status?: string
}) {
  const list = rowsOf(id).filter(t => (!f.search || t.description?.toLowerCase().includes(f.search.toLowerCase()))
    && (!f.category || t.category === f.category) && (!f.review_status || t.review_status === f.review_status))
  const from = (f.page-1)*f.page_size
  return { transactions: list.slice(from, from+f.page_size), total: list.length }
}
export async function updateTransaction(id: string, tid: string, update: TransactionUpdate) {
  const t = rowsOf(id).find(r => r.id === tid)!
  Object.assign(t, update, { updated_at: new Date().toISOString(), classification_method: 'manual',
    validation_flags: [], review_status: 'reviewed' })
}
export async function deleteTransaction(id: string, tid: string) {
  const entry = records.get(id)!
  entry.rows = entry.rows.filter(t => t.id !== tid)
}
export function clearSession() { records.clear(); overrides.clear() }

function summarize(rows: Transaction[]): AnalyticsData {
  const spending = new Map<string,{total:number; count:number}>()
  const months = new Map<string,{month:string; credits:number; debits:number}>()
  const merchants = new Map<string,number>()
  let credits = 0, debits = 0
  for (const t of rows) {
    const d = t.debit || 0, c = t.credit || 0
    credits += c
    debits += d
    const month = t.date?.slice(0,7) || 'Unknown'
    const m = months.get(month) || {month, credits: 0, debits: 0}
    m.credits += c
    m.debits += d
    months.set(month,m)
    if (d) {
      const s = spending.get(t.category) || {total: 0, count: 0}
      spending.set(t.category,{total: s.total+d, count: s.count+1})
      const name = t.description || 'Unknown'
      merchants.set(name,(merchants.get(name) || 0)+d)
    }
  }
  const total = rows.length
  const unclassified = rows.filter(t => t.category === 'Uncategorized').length
  const categorized = total - unclassified
  return {
    spending_by_category: [...spending].map(([category,v]) => ({category,...v,
      percentage: debits ? v.total*100/debits : 0})).sort((a,b) => b.total-a.total),
    monthly_trends: [...months.values()].sort((a,b) => a.month.localeCompare(b.month)),
    top_merchants: [...merchants].map(([merchant,total]) => ({merchant,total})).sort((a,b) => b.total-a.total).slice(0,10),
    income_vs_expenditure: {total_income: credits, total_expenditure: debits, net: credits-debits},
    debit_vs_credit: {credits,debits},
    classification_coverage: {total, categorized, unclassified, ml_based: 0,
      manual: rows.filter(t => t.classification_method === 'manual').length,
      rule_based: rows.filter(t => t.classification_method === 'rule_based').length,
      needing_review: rows.filter(t => t.review_status === 'review_required').length,
      coverage_pct: total ? categorized*100/total : 0},
  }
}
export async function getAnalytics(id: string) { return summarize(rowsOf(id)) }
export async function getDashboard() {
  const statements = await getStatements()
  const rows = statements.flatMap(s => rowsOf(s.id).slice().reverse())
  const a = summarize(rows)
  const cov = a.classification_coverage
  return { ...a, statements, recent_transactions: rows, has_data: statements.length > 0,
    kpis: {total_transactions: rows.length, total_credits: a.debit_vs_credit.credits,
      total_debits: a.debit_vs_credit.debits, uncategorized: cov.unclassified,
      needing_review: cov.needing_review, net_change: a.income_vs_expenditure.net} }
}
export async function getModelMetrics() { return null }
export async function retrainModel() { throw Error('Training requires Python') }

function sheet(id: string) {
  return [['Date','Description','Debit','Credit','Balance','Category','Review status','Flags'],
    ...rowsOf(id).map(t => [t.date,t.description,t.debit,t.credit,t.balance,t.category,t.review_status,t.validation_flags.join(', ')])]
}
export async function exportCSV(id: string) {
  const csv = sheet(id).map(row => row.map(v => {
    const raw = String(v ?? '')
    const text = typeof v === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw
    return '"' + text.replaceAll('"','""') + '"'
  }).join(',')).join('\r\n')
  return new Blob(['\uFEFF',csv], {type: 'text/csv;charset=utf-8'})
}
export async function exportExcel(id: string) {
  const {default: ExcelJS} = await import('exceljs')
  const book = new ExcelJS.Workbook()
  const tx = book.addWorksheet('Transactions')
  tx.addRows(sheet(id))
  const summary = book.addWorksheet('Spending')
  summary.addRow(['Category','Total','Count'])
  for (const s of summarize(rowsOf(id)).spending_by_category) summary.addRow([s.category,s.total,s.count])
  for (const ws of [tx,summary]) {
    ws.getRow(1).font = {bold: true}
    ws.columns.forEach(col => { col.width = col.number === 2 ? 42 : 20 })
  }
  return new Blob([await book.xlsx.writeBuffer()], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
