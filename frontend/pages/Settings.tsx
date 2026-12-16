import React, { useState } from 'react'
import { categoryNames, overrides, clearSession, classifyStatement, getStatements } from './client'
import { Button } from '../src/components/ui/Button'

export function Settings() {
  const [keyword,setKeyword] = useState('')
  const [category,setCategory] = useState(categoryNames[0])
  const [rules,setRules] = useState([...overrides])
  const [message,setMessage] = useState('')
  async function refresh() {
    setRules([...overrides])
    for (const s of await getStatements()) await classifyStatement(s.id)
    setMessage('Rules applied. Manual edits were preserved.')
  }
  return <div className="page narrow-page">
    <section className="card" style={{padding:24}}>
      <h2>Category rules</h2>
      <p>Match a word or phrase in a transaction description. Custom rules take priority in this tab.</p>
      <div style={{display:'flex', gap:12, flexWrap:'wrap', margin:'20px 0'}}>
        <input aria-label="Keyword" className="filter-select" placeholder="Merchant or keyword" value={keyword} onChange={e=>setKeyword(e.target.value)} />
        <select aria-label="Category" className="filter-select" value={category} onChange={e=>setCategory(e.target.value)}>
          {categoryNames.map(c=><option key={c}>{c}</option>)}
        </select>
        <Button disabled={!keyword.trim()} onClick={()=>{
          overrides.set(keyword.trim().toLowerCase(),category)
          setKeyword('')
          refresh()
        }}>Apply rule</Button>
      </div>
      {rules.map(([word,cat])=><p key={word}>{word} → {cat} <Button variant="ghost" onClick={()=>{overrides.delete(word); refresh()}}>Remove</Button></p>)}
      <p role="status">{message}</p>
    </section>
    <section className="card" style={{padding:24, marginTop:20}}>
      <h2>Browser storage</h2>
      <p>Statements, edits and rules stay in memory until you refresh or close this tab. Export your work before leaving.</p>
      <Button variant="secondary" onClick={()=>{
        if (confirm('Clear all statements, edits and custom rules in this tab?')) {
          clearSession()
          setRules([])
          setMessage('Session cleared.')
        }
      }}>Clear session</Button>
    </section>
  </div>
}
