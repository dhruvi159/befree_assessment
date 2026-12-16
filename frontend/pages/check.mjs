import { chromium } from 'playwright-core'
import { PDFDocument } from 'pdf-lib'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const pdf = await PDFDocument.create()
const sheet = pdf.addPage()
const lines = ['Example statement', 'Opening Balance 1,000.00',
  '01/02/2026 Payroll 5,000.00 6,000.00',
  '02/02/2026 Metro 40.00 5,960.00',
  '03/02/2026 Cafe 160.00 5,800.00']
lines.forEach((text,i) => sheet.drawText(text,{x:30,y:720-i*24,size:12}))
const buffer = Buffer.from(await pdf.save())
const url = process.env.SITE_URL
const server = url ? null : await preview({configFile: 'pages/vite.config.ts',mode: 'pages',preview:{host:'127.0.0.1',port:4173,strictPort:true}})
const browser = await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}})
  page.setDefaultTimeout(url ? 35000 : 12000)
  const errors = []
  page.on('pageerror', e => { console.error(e); errors.push(e.message) })
  page.on('request', r => {
    if (r.method() !== 'GET' || r.url().includes('/api/')) errors.push(r.url())
  })
  page.on('response', r => { if (r.status() >= 400) console.error(r.status(), r.url()) })
  await page.goto(url || 'http://127.0.0.1:4173/befree_assessment/', { waitUntil: 'domcontentloaded' })
  await page.getByText('Browser mode',{exact:true}).waitFor()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.sidebar')).position === 'fixed')
  const click = name => page.getByRole('button',{name,exact:true}).first().click()
  await click('Upload Statement')
  await page.locator('input[type=file]').setInputFiles({name:'fictional.pdf',mimeType:'application/pdf',buffer})
  await click('Start Extraction Pipeline')
  await click('Inspect Transactions')
  await page.getByText('Payroll',{exact:true}).first().waitFor()
  await click('Dashboard')
  await page.getByText('₹4,800.00',{exact:true}).first().waitFor()
  await page.locator('.recharts-surface').first().waitFor()
  await click('Export Data')
  for (const format of ['CSV','Excel']) {
    await page.getByText(format === 'CSV' ? 'CSV (.csv)' : 'Excel (.xlsx)',{exact:true}).click()
    const pending = page.waitForEvent('download')
    await page.getByRole('button',{name:/Download Report|Download Again/}).click()
    const file = await pending
    assert.equal(await file.failure(),null)
    assert.ok(file.suggestedFilename().endsWith(format === 'CSV' ? '.csv' : '.xlsx'))
  }
  await click('Close')
  await click('Classification')
  await page.getByText('Manually reviewed', {exact:true}).waitFor()
  await click('Settings')
  await page.getByRole('heading',{name:'Category rules'}).waitFor()
  assert.deepEqual(errors,[])
  console.log('Digital PDF, transaction review, net flow, CSV and Excel checks passed.')
} finally {
  await browser.close()
  server?.httpServer.close()
}
