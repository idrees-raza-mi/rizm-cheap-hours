import { describe, expect, it } from 'vitest'
import { cheapestBlock, cheapestHours, costOf, planJob, toBlocks, type Job } from './plan'

const prices = [100, 90, 50, 40, 60, 120, 130, 80] // €/MWh, 8 hours

const job: Job = { name: 'Test', powerKw: 2000, hours: 2, from: 0, to: 8, usualStart: 5, oneBlock: true }

describe('costOf', () => {
  it('2,000 kW for 1 hour at €100/MWh costs €200', () => {
    expect(costOf([100], [0], 2000)).toBe(200)
  })
})

describe('cheapestBlock', () => {
  it('finds the cheapest hours in a row', () => {
    expect(cheapestBlock(prices, 0, 8, 2)).toEqual([2, 3]) // 50 + 40
  })
  it('stays inside the window', () => {
    expect(cheapestBlock(prices, 4, 8, 2)).toEqual([4, 5]) // 60+120=180 beats 120+130 and 130+80
  })
})

describe('cheapestHours', () => {
  it('can pick hours that are not next to each other', () => {
    expect(cheapestHours(prices, 0, 8, 3)).toEqual([2, 3, 4]) // 40, 50, 60
    expect(cheapestHours(prices, 4, 8, 2)).toEqual([4, 7]) // 60, 80
  })
})

describe('toBlocks', () => {
  it('groups hours into blocks', () => {
    expect(toBlocks([3, 4, 5, 9])).toEqual([[3, 6], [9, 10]])
  })
})

describe('planJob', () => {
  it('compares the plan with the usual run', () => {
    const r = planJob(prices, job)
    if (!r.ok) throw new Error(r.problem)
    expect(r.plan.hours).toEqual([2, 3])
    expect(r.plan.cost).toBe(180) // (50 + 40) * 2 MW
    expect(r.usual.cost).toBe(500) // (120 + 130) * 2 MW
    expect(r.saving).toBe(320)
    expect(r.savingPct).toBeCloseTo(64)
  })

  it('splitting is never more expensive than one block', () => {
    const block = planJob(prices, { ...job, hours: 3 })
    const split = planJob(prices, { ...job, hours: 3, oneBlock: false })
    if (!block.ok || !split.ok) throw new Error('should plan')
    expect(split.plan.cost).toBeLessThanOrEqual(block.plan.cost)
  })

  it('explains what to change when the window is too small', () => {
    const r = planJob(prices, { ...job, hours: 3, from: 2, to: 4 })
    expect(r).toEqual({ ok: false, problem: 'The window has only 2 hours. Widen it or lower the run time.' })
  })

  it('gives no percentage when the usual cost is zero or negative', () => {
    const r = planJob([-10, -20, 5, 5], { ...job, hours: 1, to: 4, usualStart: 0 })
    if (!r.ok) throw new Error(r.problem)
    expect(r.savingPct).toBeNull()
    expect(r.saving).toBeCloseTo(20) // -20 instead of -10 at 2 MW: you are paid €20 more
  })
})
