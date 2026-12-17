// Pure planning logic. No AI here: the numbers come from code, so they are exact and testable.

export interface Job {
  name: string
  powerKw: number   // power the machine draws while running
  hours: number     // how many hours it must run
  from: number      // earliest hour it may run (0 = 00:00)
  to: number        // it must be finished by this hour (24 = midnight)
  usualStart: number // when the site normally starts it today, without planning
  oneBlock: boolean // true = must run in one go (a batch); false = can pause between hours
}

export interface Plan {
  hours: number[] // hour indexes of the day, sorted
  cost: number    // euros
}

export type PlanResult =
  | { ok: true; plan: Plan; usual: Plan; saving: number; savingPct: number | null }
  | { ok: false; problem: string }

/** Cost in euros: price is €/MWh, power is kW, each slot is 1 hour. */
export function costOf(prices: number[], hours: number[], powerKw: number): number {
  return hours.reduce((sum, h) => sum + (prices[h] * powerKw) / 1000, 0)
}

/** Cheapest run of n hours in a row inside [from, to). Ties go to the earlier start. */
export function cheapestBlock(prices: number[], from: number, to: number, n: number): number[] {
  let bestStart = from
  let bestSum = Infinity
  for (let start = from; start + n <= to; start++) {
    let sum = 0
    for (let h = start; h < start + n; h++) sum += prices[h]
    if (sum < bestSum) {
      bestSum = sum
      bestStart = start
    }
  }
  return range(bestStart, bestStart + n)
}

/** Cheapest n hours inside [from, to), not necessarily in a row. */
export function cheapestHours(prices: number[], from: number, to: number, n: number): number[] {
  return range(from, to)
    .sort((a, b) => prices[a] - prices[b] || a - b)
    .slice(0, n)
    .sort((a, b) => a - b)
}

/** [3,4,5,9] -> [[3,6],[9,10]] (end is exclusive) */
export function toBlocks(hours: number[]): [number, number][] {
  const blocks: [number, number][] = []
  for (const h of hours) {
    const last = blocks[blocks.length - 1]
    if (last && last[1] === h) last[1] = h + 1
    else blocks.push([h, h + 1])
  }
  return blocks
}

/** Checks the inputs, then finds the cheapest plan and compares it with the usual run. */
export function planJob(prices: number[], job: Job): PlanResult {
  const dayHours = prices.length
  const { powerKw, hours, from, to, usualStart, oneBlock } = job

  if (!(powerKw > 0)) return { ok: false, problem: 'Set the power above 0 kW.' }
  if (!Number.isInteger(hours) || hours < 1) return { ok: false, problem: 'Set the run time to at least 1 hour.' }
  if (to <= from) return { ok: false, problem: 'The allowed window must end after it starts.' }
  if (to > dayHours) return { ok: false, problem: `This day has ${dayHours} hours. End the window by ${dayHours}:00.` }
  if (hours > to - from) {
    return { ok: false, problem: `The window has only ${to - from} hours. Widen it or lower the run time.` }
  }
  if (usualStart < 0 || usualStart + hours > dayHours) {
    return { ok: false, problem: 'The usual run goes past midnight. Pick an earlier usual start.' }
  }

  const planHours = oneBlock ? cheapestBlock(prices, from, to, hours) : cheapestHours(prices, from, to, hours)
  const usualHours = range(usualStart, usualStart + hours)
  const plan = { hours: planHours, cost: costOf(prices, planHours, powerKw) }
  const usual = { hours: usualHours, cost: costOf(prices, usualHours, powerKw) }
  const saving = usual.cost - plan.cost
  // A percentage only makes sense when the usual cost is positive (German prices can go below zero).
  const savingPct = usual.cost > 0 ? (saving / usual.cost) * 100 : null
  return { ok: true, plan, usual, saving, savingPct }
}

function range(a: number, b: number): number[] {
  return Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i)
}
