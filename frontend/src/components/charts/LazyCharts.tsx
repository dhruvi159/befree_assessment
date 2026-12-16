import React, { lazy, Suspense } from 'react'
import type { CategoryBreakdown, MonthlyTrend } from '../../types'

const Donut = lazy(() => import('./DonutChart').then(m => ({default: m.DonutChart})))
const Trend = lazy(() => import('./TrendChart').then(m => ({default: m.TrendChart})))

export function DonutChart({data}: {data: CategoryBreakdown[]}) {
  return <Suspense fallback={<p>Loading chart…</p>}><Donut data={data} /></Suspense>
}
export function TrendChart({data}: {data: MonthlyTrend[]}) {
  return <Suspense fallback={<p>Loading chart…</p>}><Trend data={data} /></Suspense>
}
