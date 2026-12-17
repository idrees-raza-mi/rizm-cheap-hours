<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { planJob, toBlocks, type Job } from './plan'
import { loadLatestDay, savedDay, type DayPrices } from './prices'

const presets: Job[] = [
  { name: 'Electric furnace', powerKw: 2000, hours: 4, from: 0, to: 24, usualStart: 6, oneBlock: true },
  { name: 'Cold store cooling', powerKw: 500, hours: 6, from: 0, to: 24, usualStart: 8, oneBlock: false },
  { name: 'EV fleet charging', powerKw: 300, hours: 5, from: 18, to: 24, usualStart: 18, oneBlock: false },
]

const job = reactive<Job>({ ...presets[0] })
const activePreset = ref(0)
function usePreset(i: number) {
  Object.assign(job, presets[i])
  activePreset.value = i
}
function edited() {
  activePreset.value = -1
}

// ---------- prices ----------
const day = ref<DayPrices | null>(null)
const loading = ref(true)
const loadNote = ref('')

async function load() {
  loading.value = true
  loadNote.value = ''
  try {
    day.value = await loadLatestDay()
  } catch {
    day.value = savedDay()
    loadNote.value = 'Live prices did not load, so this uses a saved copy.'
  } finally {
    loading.value = false
    const n = day.value?.prices.length ?? 24
    if (job.to > n) job.to = n
  }
}
onMounted(load)

// ---------- plan ----------
const result = computed(() => (day.value ? planJob(day.value.prices, job) : null))
const labels = computed(() => day.value?.labels ?? [])
const endLabel = (h: number) => labels.value[h] ?? '24:00'
const span = (a: number, b: number) => `${labels.value[a]}–${endLabel(b)}`
const joinList = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const eur2 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 })

const planBlocks = computed(() => (result.value?.ok ? toBlocks(result.value.plan.hours) : []))
const usualBlocks = computed(() => (result.value?.ok ? toBlocks(result.value.usual.hours) : []))
const planWhen = computed(() =>
  planBlocks.value.length <= 3
    ? joinList(planBlocks.value.map(([a, b]) => span(a, b)))
    : `${planBlocks.value.length} short blocks`,
)
const usualWhen = computed(() => joinList(usualBlocks.value.map(([a, b]) => span(a, b))))

const headline = computed(() => {
  if (loading.value) return 'Loading the German power prices…'
  const r = result.value
  if (!r) return ''
  if (!r.ok) return r.problem
  if (r.saving > 0.5) return `Run it ${planWhen.value} and save ${eur.format(r.saving)}.`
  if (r.saving < -0.5) return `This window costs ${eur.format(-r.saving)} more than the usual time.`
  return `Keep the usual time. ${usualWhen.value} is already the cheapest.`
})

const subline = computed(() => {
  const r = result.value
  if (loading.value || !r || !r.ok) return ''
  const costs = `${eur.format(r.plan.cost)} instead of ${eur.format(r.usual.cost)}`
  if (r.saving > 0.5 && r.savingPct !== null)
    return `That is ${Math.round(r.savingPct)}% less than the usual ${usualWhen.value} run: ${costs}.`
  if (r.saving < -0.5) return `Widen the window to include ${usualWhen.value}, or accept ${costs}.`
  return `${costs} for the usual ${usualWhen.value} run.`
})

const avg = (hours: number[]) =>
  hours.reduce((s, h) => s + (day.value?.prices[h] ?? 0), 0) / Math.max(1, hours.length)

const note = computed(() => {
  const r = result.value
  if (!day.value || !r || !r.ok || r.saving <= 0.5) return ''
  return [
    `Plan for ${day.value.title}, ${job.name.trim() || 'machine'}: run it ${planWhen.value} instead of ${usualWhen.value}.`,
    `Power is cheaper then: on average ${eur.format(avg(r.plan.hours))} instead of ${eur.format(avg(r.usual.hours))} per MWh.`,
    `Expected cost ${eur.format(r.plan.cost)} instead of ${eur.format(r.usual.cost)}, a saving of ${eur.format(r.saving)}.`,
    `Reply OK to confirm, or tell me what changed on site today (machine down, rush order).`,
  ].join('\n')
})

const copied = ref(false)
async function copyNote() {
  await navigator.clipboard.writeText(note.value)
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}

// ---------- chart ----------
const box = ref<HTMLElement | null>(null)
const W = ref(720)
let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(([e]) => (W.value = Math.max(280, Math.round(e.contentRect.width))))
  if (box.value) ro.observe(box.value)
})
onBeforeUnmount(() => ro?.disconnect())

const PAD_L = 50
const PAD_R = 4
const TOP = 12
const BASE = 178
const LANE1 = 210
const LANE2 = 232
const LANE_H = 14
const H = 252

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw || 1))
  const m = raw / p
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p
}

const geo = computed(() => {
  const d = day.value
  if (!d) return null
  const n = d.prices.length
  const maxP = Math.max(...d.prices, 0)
  const minP = Math.min(...d.prices, 0)
  const step = niceStep((maxP - minP) / 4)
  const yMax = Math.ceil(maxP / step) * step || step
  const yMin = Math.floor(minP / step) * step
  const y = (v: number) => TOP + ((yMax - v) / (yMax - yMin)) * (BASE - TOP)
  const band = (W.value - PAD_L - PAD_R) / n
  const x = (i: number) => PAD_L + i * band
  const ticks: number[] = []
  for (let v = yMin; v <= yMax + 1e-9; v += step) ticks.push(v)
  const every = band >= 22 ? 3 : 6
  return { n, band, x, y, ticks, y0: y(0), every }
})

function barPath(x: number, w: number, y0: number, y1: number) {
  const h = Math.abs(y1 - y0)
  const r = Math.min(4, w / 2, h)
  const d = y1 < y0 ? 1 : -1 // 1 = positive price (bar goes up)
  return `M${x},${y0} V${y1 + d * r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + d * r} V${y0} Z`
}

const planSet = computed(() => new Set(result.value?.ok ? result.value.plan.hours : []))
const usualSet = computed(() => new Set(result.value?.ok ? result.value.usual.hours : []))
const inWindow = (i: number) => i >= job.from && i < job.to

const hovered = ref<number | null>(null)
const tip = computed(() => {
  const i = hovered.value
  const g = geo.value
  if (i === null || !g || !day.value) return null
  const status = planSet.value.has(i)
    ? 'In the cheapest plan'
    : usualSet.value.has(i)
      ? 'Usual run'
      : inWindow(i)
        ? 'Allowed, not chosen'
        : 'Outside the window'
  const left = Math.min(Math.max(g.x(i) + g.band / 2, 80), W.value - 80)
  return { left, time: span(i, i + 1), price: `${eur2.format(day.value.prices[i])} per MWh`, status }
})

const hourOptions = computed(() => labels.value.map((l, i) => ({ value: i, label: l })))
const endOptions = computed(() => labels.value.map((_, i) => ({ value: i + 1, label: endLabel(i + 1) })))
</script>

<template>
  <main class="page">
    <header class="top">
      <span class="brand">Cheap hours</span>
      <span v-if="day" class="data" :class="{ warn: day.source === 'saved' }">
        <template v-if="day.source === 'live'">
          Live German power prices for {{ day.title }}<template v-if="day.relative"> ({{ day.relative }})</template>
        </template>
        <template v-else>
          {{ loadNote }} Prices for {{ day.title }} 2026.
          <button type="button" class="link" @click="load">Try live prices again</button>
        </template>
      </span>
    </header>

    <section class="answer" aria-live="polite">
      <h1 :class="{ problem: result && !result.ok }">{{ headline }}</h1>
      <p v-if="subline" class="sub">{{ subline }}</p>
    </section>

    <div class="grid">
      <form class="controls" @submit.prevent>
        <fieldset class="presets">
          <legend>Start from an example</legend>
          <div class="seg">
            <button
              v-for="(p, i) in presets"
              :key="p.name"
              type="button"
              :aria-pressed="activePreset === i"
              @click="usePreset(i)"
            >
              {{ p.name }}
            </button>
          </div>
        </fieldset>

        <label class="field">
          <span>Machine</span>
          <input v-model="job.name" type="text" @input="edited" />
        </label>

        <div class="pair">
          <label class="field">
            <span>Power (kW)</span>
            <input v-model.number="job.powerKw" type="number" min="1" step="50" inputmode="numeric" @input="edited" />
          </label>
          <label class="field">
            <span>Run time (hours)</span>
            <input v-model.number="job.hours" type="number" min="1" :max="labels.length || 24" step="1" inputmode="numeric" @input="edited" />
          </label>
        </div>

        <div class="pair">
          <label class="field">
            <span>Can start from</span>
            <select v-model.number="job.from" @change="edited">
              <option v-for="o in hourOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </label>
          <label class="field">
            <span>Must finish by</span>
            <select v-model.number="job.to" @change="edited">
              <option v-for="o in endOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
          </label>
        </div>

        <label class="field">
          <span>Usual start today, without a plan</span>
          <select v-model.number="job.usualStart" @change="edited">
            <option v-for="o in hourOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </label>

        <label class="check">
          <input v-model="job.oneBlock" type="checkbox" @change="edited" />
          <span>
            <strong>Must run in one block</strong>
            <small>Turn off if it can pause between hours, like cooling or charging.</small>
          </span>
        </label>
      </form>

      <section class="panel" aria-label="Prices and plan">
        <div class="legend" aria-hidden="true">
          <span><i class="sw price"></i>Price per hour</span>
          <span><i class="sw plan"></i>Cheapest plan</span>
          <span><i class="sw usual"></i>Usual run</span>
        </div>

        <div ref="box" class="chart" @mouseleave="hovered = null">
          <svg v-if="geo && day" :width="W" :height="H" :viewBox="`0 0 ${W} ${H}`" role="img"
            :aria-label="`Hourly power prices for ${day.title}. ${headline}`">
            <text class="unit" :x="0" :y="TOP - 2">€/MWh</text>
            <g v-for="t in geo.ticks" :key="t">
              <line class="grid-line" :class="{ zero: t === 0 }" :x1="PAD_L" :x2="W - PAD_R" :y1="geo.y(t)" :y2="geo.y(t)" />
              <text v-if="t !== geo.ticks[geo.ticks.length - 1]" class="tick" :x="PAD_L - 8" :y="geo.y(t) + 4" text-anchor="end">{{ t }}</text>
            </g>

            <rect v-if="hovered !== null" class="hover-col" :x="geo.x(hovered)" :y="TOP" :width="geo.band" :height="LANE2 + LANE_H - TOP" />

            <path
              v-for="(p, i) in day.prices"
              :key="i"
              class="bar"
              :class="{ plan: planSet.has(i), out: !inWindow(i) }"
              :d="barPath(geo.x(i) + 1, Math.max(1, geo.band - 2), geo.y0, geo.y(p))"
            />

            <text
              v-for="i in geo.n"
              v-show="(i - 1) % geo.every === 0"
              :key="'l' + i"
              class="tick"
              :x="geo.x(i - 1) + geo.band / 2"
              :y="BASE + 16"
              text-anchor="middle"
            >{{ labels[i - 1] }}</text>

            <text class="lane-label" x="0" :y="LANE1 + 11">Plan</text>
            <text class="lane-label" x="0" :y="LANE2 + 11">Usual</text>
            <rect class="lane-bg" :x="PAD_L" :y="LANE1" :width="W - PAD_L - PAD_R" :height="LANE_H" rx="3" />
            <rect class="lane-bg" :x="PAD_L" :y="LANE2" :width="W - PAD_L - PAD_R" :height="LANE_H" rx="3" />
            <rect v-for="[a, b] in planBlocks" :key="'p' + a" class="lane plan"
              :x="geo.x(a) + 1" :y="LANE1" :width="geo.x(b) - geo.x(a) - 2" :height="LANE_H" rx="3" />
            <rect v-for="[a, b] in usualBlocks" :key="'u' + a" class="lane usual"
              :x="geo.x(a) + 1.5" :y="LANE2 + 0.5" :width="geo.x(b) - geo.x(a) - 3" :height="LANE_H - 1" rx="3" />

            <rect
              v-for="i in geo.n"
              :key="'h' + i"
              class="hit"
              :x="geo.x(i - 1)"
              :y="TOP"
              :width="geo.band"
              :height="LANE2 + LANE_H - TOP"
              @mouseenter="hovered = i - 1"
            />
          </svg>
          <div v-else class="skeleton" :style="{ height: H + 'px' }"></div>

          <div v-if="tip" class="tip" :style="{ left: tip.left + 'px' }" role="status">
            <strong>{{ tip.time }}</strong>
            <span>{{ tip.price }}</span>
            <span class="muted">{{ tip.status }}</span>
          </div>
        </div>

        <details v-if="day" class="table">
          <summary>Show the prices as a table</summary>
          <table>
            <thead>
              <tr><th>Hour</th><th>€ per MWh</th><th>Plan</th></tr>
            </thead>
            <tbody>
              <tr v-for="(p, i) in day.prices" :key="i" :class="{ chosen: planSet.has(i) }">
                <td>{{ span(i, i + 1) }}</td>
                <td>{{ p.toFixed(2) }}</td>
                <td>{{ planSet.has(i) ? 'Run' : usualSet.has(i) ? 'Usual' : '' }}</td>
              </tr>
            </tbody>
          </table>
        </details>

        <div v-if="note" class="note">
          <div class="note-head">
            <span>Note for the shift lead</span>
            <button type="button" class="copy" @click="copyNote">{{ copied ? 'Copied' : 'Copy note' }}</button>
          </div>
          <p>{{ note }}</p>
        </div>
      </section>
    </div>

    <footer class="foot">
      <p>
        Prices: Bundesnetzagentur | SMARD.de (CC BY 4.0), day-ahead market, Germany/Luxembourg, hourly.
        Costs assume the machine draws the same power every hour it runs. The plan is plain code, not AI,
        so every number can be checked.
      </p>
      <p>
        Built in about 30 minutes with Claude Code by Muhammed Idrees Raza.
        <a href="https://github.com/idrees-raza-mi/rizm-cheap-hours">See the code on GitHub</a>.
      </p>
    </footer>
  </main>
</template>
