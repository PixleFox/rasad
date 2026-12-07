// Publish the same maintained audit consumed by FixedIncome, without tying
// future data-only refreshes to a hashed JavaScript application bundle.
import { mkdir, copyFile } from 'node:fs/promises'
await mkdir(new URL('../public/data/', import.meta.url), { recursive: true })
await copyFile(new URL('../src/data/verifiedFixedIncomeDeclaredRates.json', import.meta.url), new URL('../public/data/fixed-income-declared-rates.json', import.meta.url))
