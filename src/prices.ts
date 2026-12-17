// Loads real German day-ahead power prices from SMARD.de (Bundesnetzagentur, CC BY 4.0).
// Filter 4169 = wholesale price for Germany/Luxembourg, in €/MWh. Public API, no key, CORS open.
import { SAVED_DAY } from './savedPrices'

const BASE = 'https://www.smard.de/app/chart_data/4169/DE'
const TZ = 'Europe/Berlin'

export interface DayPrices {
  title: string        // e.g. "Fri 18 Dec"
  relative: string     // "tomorrow", "today" or ""
  labels: string[]     // "00:00", "01:00", ... (Berlin time)
  prices: number[]     // €/MWh per hour
  source: 'live' | 'saved'
}

const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const hourLabel = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const dayTitle = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`SMARD answered ${res.status}`)
  return res.json() as Promise<T>
}

/** The latest full day of published prices: tomorrow after ~13:00 Berlin time, otherwise today. */
export async function loadLatestDay(): Promise<DayPrices> {
  try {
    return await loadOnce()
  } catch {
    return await loadOnce() // SMARD is sometimes slow; one retry before falling back to the saved copy
  }
}

async function loadOnce(): Promise<DayPrices> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10000)
  try {
    const index = await getJson<{ timestamps: number[] }>(`${BASE}/index_hour.json`, ctrl.signal)
    const weeks = await Promise.all(
      index.timestamps.slice(-2).map((t) =>
        getJson<{ series: [number, number | null][] }>(`${BASE}/4169_DE_hour_${t}.json`, ctrl.signal),
      ),
    )
    const rows = weeks.flatMap((w) => w.series).filter((r): r is [number, number] => r[1] !== null)

    const byDay = new Map<string, [number, number][]>()
    for (const r of rows) {
      const key = dateKey.format(new Date(r[0]))
      byDay.set(key, [...(byDay.get(key) ?? []), r])
    }
    // A full day starts at 00:00 and ends at 23:00 (23 or 25 hours on clock-change days).
    const full = [...byDay.entries()].filter(([, r]) => {
      const first = hourLabel.format(new Date(r[0][0]))
      const last = hourLabel.format(new Date(r[r.length - 1][0]))
      return first === '00:00' && last === '23:00' && r.length >= 23
    })
    const latest = full[full.length - 1]
    if (!latest) throw new Error('No full day of prices yet')
    return toDay(latest[1][0][0], latest[1].map((r) => r[1]), 'live')
  } finally {
    clearTimeout(timer)
  }
}

export function savedDay(): DayPrices {
  return toDay(SAVED_DAY.start, [...SAVED_DAY.prices], 'saved')
}

function toDay(start: number, prices: number[], source: DayPrices['source']): DayPrices {
  const labels = prices.map((_, i) => hourLabel.format(new Date(start + i * 3600_000)))
  const key = dateKey.format(new Date(start))
  const today = dateKey.format(new Date())
  const tomorrow = dateKey.format(new Date(Date.now() + 86400_000))
  const relative = key === tomorrow ? 'tomorrow' : key === today ? 'today' : ''
  return { title: dayTitle.format(new Date(start)), relative, labels, prices, source }
}
