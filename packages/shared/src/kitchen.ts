import { useState } from 'react'
import { addDays, format } from 'date-fns'
import { dayToLocalDate, todayStr } from './utils/dateUtils'
import { stockAmount, quantityText, type Pantry, type Plan, type PlannedMeal } from './planning'

export type KitchenEvent = {
  key: string
  actor: string
  reversed_by?: string
  updated_at: string
  body: {
    type: 'grocery' | 'cook' | 'adjust' | 'count' | 'undo' | 'skip'
    day: string
    title?: string
    notes?: string
    reverses?: string
    total_cents?: number
    currency?: string
    receipt_url?: string
    cook?: string
    items?: { lot: string; price_cents?: number }[]
  }
  movements?: { lot: string; delta: number; after: Pantry['stock'] }[]
}
export type KitchenReview = {
  notes: {
    key: string
    revision: number
    body: { title: string; day: string; notes: string; lots?: string[]; expires?: string }
  }[]
  expired: string[]
  use_first: string[]
  pending: { key: string; type: string; title: string; day: string }[]
}
type Stock = Pantry['stock']
export function inventoryGroups(stock: Stock[], products: Pantry['product'][]) {
  const catalog = new Map(products.map((p) => [p.key, p]))
  const groups = new Map<string, { name: string; lots: Stock[]; section: string }>()
  for (const s of stock) {
    if (s.quantity <= 0) continue
    const p = s.product_key ? catalog.get(s.product_key) : undefined
    const section = s.prepared ? 'Prepared meals' : p?.section?.trim() || s.section?.trim() || 'Other'
    const id = JSON.stringify([
      section.toLowerCase(),
      s.product_key || s.recipe_key || s.name.trim().toLowerCase(),
      s.standard_amount?.unit ?? s.unit,
    ])
    const row = groups.get(id) ?? { name: p?.name || s.name, lots: [], section }
    row.lots.push(s)
    groups.set(id, row)
  }
  const sections = new Map<string, { name: string; rows: { name: string; amount: string; lots: Stock[] }[] }>()
  for (const { section, name, lots } of groups.values()) {
    const id = section.toLowerCase()
    const dept = sections.get(id) ?? { name: section, rows: [] }
    const same = lots.every((l) => l.unit === lots[0].unit)
    const sum = (standard: boolean) =>
      Number(
        lots
          .reduce(
            (total, l) => total + (standard && l.standard_amount ? l.standard_amount.quantity : l.quantity),
            0,
          )
          .toPrecision(8),
      )
    const first = lots[0]
    const standard = first.standard_amount && { ...first.standard_amount, quantity: sum(true) }
    const amount =
      !same && standard
        ? quantityText(standard)
        : stockAmount({ ...first, quantity: sum(false), standard_amount: standard })
    dept.rows.push({ name, amount, lots })
    sections.set(id, dept)
  }
  return [...sections.values()]
    .map((d) => ({ ...d, rows: d.rows.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export const eventTitle = (e: KitchenEvent) => e.body.title || 'Undo · ' + e.body.reverses
export function eventDetails(e: KitchenEvent) {
  const b = e.body
  const price = (n?: number) => (n == null ? '' : ((n / 100).toFixed(2) + ' ' + (b.currency ?? '')).trim())
  return [
    [b.day, b.type, b.cook || e.actor, price(b.total_cents), e.reversed_by ? 'Reversed' : '']
      .filter(Boolean)
      .join(' · '),
    ...(e.movements ?? []).map((m) =>
      [
        m.after.name,
        (m.delta > 0 ? '+' : '') + quantityText({ quantity: Number(m.delta.toPrecision(7)), unit: m.after.unit }),
        price(b.items?.find((i) => i.lot === m.lot)?.price_cents),
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    b.notes,
  ]
    .filter(Boolean)
    .join('\n')
}

export const mealSlots = ['breakfast', 'lunch', 'dinner'] as const
const palette = [
  '#00796b',
  '#b45309',
  '#5348b6',
  '#b63064',
  '#1864a4',
  '#52731a',
  '#924537',
  '#6e4193',
  '#04677a',
  '#a72e34',
]
const dishKey = (m: PlannedMeal) => m.recipe_key || m.dish.trim().toLowerCase()
export function useMenuGrid(menu: PlannedMeal[], targets?: Plan['targets']) {
  const [person, setPerson] = useState('')

  const people = Array.from(new Set(menu.flatMap((m) => m.diners)))
  const diner = people.includes(person) ? person : ''
  const visible = menu.filter((m) => !diner || m.diners.includes(diner))
  const dishes = Array.from(new Set(menu.map(dishKey)))
  function marker(m: PlannedMeal) {
    const i = dishes.indexOf(dishKey(m))
    return {
      color: palette[i] ?? 'hsl(' + ((i * 137.508) % 360) + ', 62%, 34%)',
      number: i + 1,
      symbol: m.source === 'out' ? '◆' : m.source === 'skip' ? '×' : '●',
    }
  }
  const legend = visible.filter(
    (m, i) => visible.findIndex((x) => dishKey(x) === dishKey(m) && marker(x).symbol === marker(m).symbol) === i,
  )
  function daily(day: string) {
    const meals = visible.filter((m) => m.day === day && m.source !== 'skip')
    if (!diner || !meals.length) return ''
    const known = meals.filter((m) => m.nutrition)
    if (!known.length) return 'Nutrition unavailable'
    const total = (k: 'calories' | 'protein' | 'fat' | 'carbs' | 'fiber') =>
      Math.round(known.reduce((sum, m) => sum + (m.nutrition?.[k] ?? 0), 0))
    const target = targets?.[diner]
    const amount = (key: 'calories' | 'protein' | 'carbs' | 'fat' | 'fiber') =>
      total(key) + (target?.[key] ? ' / ' + target[key] : '')
    return [
      amount('calories') + ' kcal',
      amount('protein') + 'g protein',
      amount('carbs') + 'g carbs',
      amount('fat') + 'g fat',
      amount('fiber') + 'g fiber',
      known.length < meals.length ? 'partial' : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  return { visible, legend, people, person: diner, setPerson, marker, daily }
}

function standard(quantity: number, unit: string, product: Pantry['product']) {
  const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ')
  const packageSize = product.unit_sizes?.find((p) => norm(p.name) === norm(unit))
  const measure = norm(packageSize?.unit || unit)
  const factors: Record<string, number> = {
    kg: 1000,
    mg: 0.001,
    l: 1000,
    lb: 453.59237,
    lbs: 453.59237,
    oz: 28.349523125,
  }
  return quantity * (packageSize?.quantity ?? 1) * (factors[measure] ?? 1)
}

// Scale by diners (one serving each). Only linked products have verifiable conversions.
export function kitchenSuggestions(
  plan: Plan,
  items: { stock: Stock[]; product: Pantry['product'][]; recipe: Pantry['recipe'][] },
  today = todayStr(),
) {
  const needs = new Map<string, number>()
  const thaw = new Set<string>()
  const missing = new Set<string>()
  const shopping: string[] = []
  const catalog = new Map(items.product.map((p) => [p.key, p]))
  // Allocate in date order without mutating a saved lot or reserving future stock.
  const available = items.stock
    .flatMap((s) => {
      const p = s.product_key ? catalog.get(s.product_key) : undefined
      return p && s.quantity > 0
        ? [
            {
              key: p.key,
              remaining: standard(s.quantity, s.unit, p),
              expires: s.expires || '9999-12-31',
              location: s.location,
            },
          ]
        : []
    })
    .sort((a, b) => a.expires.localeCompare(b.expires))
  for (const meal of [...plan.meals].sort((a, b) => a.day.localeCompare(b.day))) {
    if (meal.day < today) continue
    const reminder = (item: string) =>
      thaw.add(
        format(addDays(dayToLocalDate(meal.day), -1), 'EEE, MMM d') +
          ' · Check thawing for ' +
          item +
          ' · ' +
          meal.dish,
      )
    if (meal.source === 'freezer') {
      reminder('prepared portions')
      continue
    }
    if (meal.source !== 'cook' && meal.source !== 'assembly') continue
    const recipe = items.recipe.find((r) => r.key === meal.recipe_key)
    if (!recipe) {
      missing.add(meal.dish)
      continue
    }
    for (const i of recipe.ingredients) {
      const p = i.product_key ? catalog.get(i.product_key) : undefined
      if (!p) {
        missing.add(i.name)
        continue
      }
      let needed = (standard(i.quantity, i.unit, p) * meal.diners.length) / recipe.servings
      for (const lot of available) {
        if (needed <= 0) break
        if (lot.key !== p.key || lot.expires < meal.day || lot.remaining <= 0) continue
        const used = Math.min(lot.remaining, needed)
        lot.remaining -= used
        needed -= used
        if (lot.location === 'freezer') reminder(p.name)
      }
      needs.set(p.key, (needs.get(p.key) ?? 0) + needed)
    }
  }
  for (const [key, short] of needs) {
    const p = catalog.get(key)!
    if (short < 1e-8) continue
    const pkg = p.unit_sizes?.[0]
    const unit = pkg?.name ?? p.unit
    const n = short / standard(1, unit, p)
    const quantity = pkg || unit === 'each' ? Math.ceil(n - 1e-9) : Number(n.toPrecision(6))
    shopping.push(p.name + ' · ' + quantityText({ quantity, unit }))
  }
  return { shopping, thaw: [...thaw], missing: [...missing] }
}
