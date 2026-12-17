# Cheap hours

Enter one flexible machine (power, run time, allowed hours). The page loads the real German day-ahead power prices
for tomorrow and finds the cheapest hours to run it. It shows the saving against the usual start time and writes a
short note the shift lead can approve.

**Live:** https://rizm-cheap-hours.vercel.app

Built in about 30 minutes with Claude Code, for the RIZM Product Engineer application.

## How it works

- **Prices:** [SMARD.de](https://www.smard.de) (Bundesnetzagentur, CC BY 4.0), filter 4169 = day-ahead price
  Germany/Luxembourg, hourly, €/MWh. Public JSON, no key. The page picks the latest full day that is published
  (tomorrow after about 13:00 Berlin time). If SMARD does not answer, it uses a saved copy and says so.
- **Plan:** plain TypeScript in [`src/plan.ts`](src/plan.ts), no AI. Two cases:
  - must run in one block (a batch, like a furnace): cheapest run of N hours in a row inside the window;
  - can pause (cooling, charging): the N cheapest hours inside the window.
- **Cost:** price (€/MWh) × power (MW) × 1 hour, summed. The usual run is the same number of hours from the usual
  start time.
- **Checks:** wrong inputs get a clear message (for example, "The window has only 3 hours. Widen it or lower the
  run time."). Negative prices work; the percentage is hidden when the usual cost is not positive.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 9 tests for the planning maths
npm run build
```

## Not in scope (yet)

15-minute steps (the day-ahead market trades in quarter hours since October 2025), windows over midnight, machines
whose power changes while they run, and more than one machine sharing a grid limit. Those are the next steps toward
a real site plan.

Stack: Vue 3, TypeScript, Vite, Vitest. The chart is plain SVG.
