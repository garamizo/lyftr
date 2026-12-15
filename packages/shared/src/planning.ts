import type { KitchenEvent, KitchenReview } from './kitchen'
import type { AxiosInstance } from 'axios'
import { addDays, format, startOfWeek } from 'date-fns'
import { dayToInstant, dayToLocalDate } from './utils/dateUtils'

const plannerSections = ['Menu', 'Shopping', 'Prep', 'Kitchen', 'Recipes', 'Household'] as const
export type PlannerTab = (typeof plannerSections)[number]
// Keep household management available to restore without changing membership or access.
export const PLANNER_TABS = plannerSections.filter((section) => section !== 'Household')

export type Household = { owner_id: number; is_owner: boolean; guests: number }
type MealNutrition = { calories: number; protein: number; carbs: number; fat: number; fiber: number }
export type PlannedMeal = {
  day: string
  dish: string
  diners: string[]
  slot: 'breakfast' | 'lunch' | 'dinner'
  source: 'cook' | 'leftovers' | 'assembly' | 'freezer' | 'provided' | 'out' | 'skip'
  recipe_key?: string | null
  nutrition?: MealNutrition | null
}
export type Plan = {
  targets?: Record<string, MealNutrition>
  monday: string
  cook: string
  meals: PlannedMeal[]
  shopping: (Ingredient & { trip: string; section: string; purchased: boolean })[]
  prep: { day: string; time: string; task: string; done: boolean; cooking?: boolean }[]
  notes: string
}
export type PlanRecord = {
  revision: number
  body: Plan | null
  meal_nutrition?: Record<number, MealNutrition>
}

// These portions are for display and diary logging. Keep record.body editable
// without turning a live recipe calculation into a manual nutrition override.
export function menuMeals(record?: PlanRecord): PlannedMeal[] {
  return (
    record?.body?.meals.map((meal, i) => {
      const calculated = record.meal_nutrition?.[i]
      return !meal.nutrition && calculated ? { ...meal, nutrition: calculated } : meal
    }) ?? []
  )
}

export const nutritionSummary = (n: MealNutrition) =>
  `${n.calories} kcal · ${n.protein} g protein · ${n.carbs} g carbs · ${n.fat} g fat · ${n.fiber} g fiber`

export type Credential = 'reader' | 'writer' | 'invite'
export type PlanSection = 'product' | 'stock' | 'recipe' | 'cooking'
type Amount = { quantity: number; unit: string }
type UnitSize = Amount & { name: string }
type Ingredient = Amount & { name: string; product_key?: string | null }
export type Pantry = {
  product: Amount & {
    section?: string
    key: string
    name: string
    nutrition: MealNutrition
    unit_sizes?: UnitSize[]
  }
  stock: Ingredient & {
    key?: string
    section?: string
    prepared?: boolean
    recipe_key?: string
    expires?: string
    standard_amount?: Amount
    location: string
    as_of: string
    notes: string
  }
  recipe: {
    revision?: number
    key: string
    name: string
    servings: number
    ingredients: Ingredient[]
    instructions: string
    image_url?: string
    yield_amount?: Amount
    nutrition_per_serving?: MealNutrition
  }
  cooking: { dish: string; day: string; servings: number; cook: string; notes: string }
}

export function quantityText({ quantity, unit }: Amount) {
  if (quantity > 1 && /\b(pouch|box)$/i.test(unit)) return `${quantity} ${unit}es`
  const plural = quantity > 1 && /\b(can|bag|bottle|pack|jar|carton|packet|tin|tub|roll|portion)$/i.test(unit)
  return `${quantity} ${unit}${plural ? 's' : ''}`
}

export function recipeYield({ servings, yield_amount }: Pantry['recipe']) {
  const count = `${servings} ${servings === 1 ? 'serving' : 'servings'}`
  if (!yield_amount) return count
  const { quantity, unit } = yield_amount
  const portion = Number((quantity / servings).toPrecision(5))
  return `${count} · ${quantityText(yield_amount)} total · ${quantityText({ quantity: portion, unit })} per serving`
}

// A reference in a receipt note is a display hint only. Never treat it as
// standard_amount or use it to convert lots in shopping or nutrition math.
const packReference = /^Pack reference: ([^\r\n]{1,90})(?:\r?\n|$)/i

export function stockNote(stock: Pantry['stock']) {
  return stock.unit.trim().toLowerCase() === 'pack' ? stock.notes?.replace(packReference, '') : stock.notes
}

export function stockAmounts(
  stock: Pantry['stock'],
  lots: Pantry['stock'][] = [],
): { amount: string; secondary?: string } {
  const amount = quantityText(stock)
  const unit = stock.unit.trim().toLowerCase()
  const standard = stock.standard_amount
  if (standard && standard.unit !== unit) {
    return { amount, secondary: quantityText({ ...standard, quantity: Number(standard.quantity.toPrecision(6)) }) }
  }
  if (unit === 'pack') {
    const reference = packReference.exec(stock.notes)?.[1]
    if (lots.some((lot) => packReference.exec(lot.notes)?.[1] !== reference)) {
      return { amount, secondary: 'See individual packs' }
    }
    const label = stock.quantity === 1 ? 'Typical' : 'Typical per pack'
    return { amount, secondary: reference ? `${label} · ${reference}` : 'Size unconfirmed' }
  }
  return { amount }
}

export const unitSizeText = (size: UnitSize) => `1 ${size.name} = ${quantityText(size)}`

export const weekOf = (day: string, offset = 0) =>
  format(addDays(startOfWeek(dayToLocalDate(day), { weekStartsOn: 1 }), offset * 7), 'yyyy-MM-dd')

type ShoppingItem = Plan['shopping'][number]
type Department = { section: string; items: { item: ShoppingItem; index: number }[] }

export function groupShoppingList(shopping: readonly ShoppingItem[]) {
  const trips = new Map<string, { departments: Map<string, Department>; purchased: number; total: number }>()
  shopping.forEach((item, index) => {
    let group = trips.get(item.trip)
    if (!group) {
      group = { departments: new Map(), purchased: 0, total: 0 }
      trips.set(item.trip, group)
    }
    const section = item.section.trim().replace(/\s+/g, ' ')
    const key = section.toLowerCase()
    let department = group.departments.get(key)
    if (!department) {
      department = { section, items: [] }
      group.departments.set(key, department)
    }
    // Checkboxes update the original plan by index, even for duplicate groceries.
    department.items.push({ item, index })
    group.total++
    if (item.purchased) group.purchased++
  })
  return Array.from(trips, ([trip, { departments, purchased, total }]) => ({
    trip,
    purchased,
    total,
    departments: Array.from(departments.values()).sort((a, b) => a.section.localeCompare(b.section)),
  })).sort((a, b) => a.trip.localeCompare(b.trip))
}

export const planEntry = (meal: PlannedMeal) => {
  if (!meal.nutrition) throw new Error('Nutrition per serving is missing.')
  return {
    name: meal.dish,
    meal: meal.slot,
    servings: 1,
    serving_size: '1 serving',
    ...meal.nutrition,
    logged_at: dayToInstant(meal.day),
  }
}

export const createPlanningAPI = (api: AxiosInstance) => ({
  review: (owner: number, today: string) =>
    api.get<{ data: KitchenReview }>(`/planning/${owner}/review/${today}`).then((r) => r.data.data),
  events: (owner: number, lot: string, offset: number) =>
    api
      .get<{ data: { records: KitchenEvent[]; next_offset: number | null } }>(`/planning/${owner}/event`, {
        params: { query: lot, offset, limit: 10 },
      })
      .then((r) => r.data.data),
  kitchenWrite: (owner: number, kind: 'event' | 'note', key: string, body: object, revision: number) =>
    api.put(`/planning/${owner}/${kind}/${key}`, { body, expected_revision: revision }),
  household: () => api.get<{ data: Household }>('/planning').then((r) => r.data.data),
  join: (code: string) => api.post('/planning/join', { code: code.trim() }),
  disconnect: () => api.delete('/planning'),
  issue: (purpose: Credential) =>
    api.post<{ data: { secret: string } }>(`/planning/keys/${purpose}`).then((r) => r.data.data.secret),
  revoke: (purpose: Credential) => api.delete(`/planning/keys/${purpose}`),
  week: (owner: number, monday: string) =>
    api.get<{ data: PlanRecord }>(`/planning/${owner}/week/${monday}`).then((r) => r.data.data),
  save: (owner: number, body: Plan, revision: number) =>
    api
      .put<{ data: PlanRecord }>(`/planning/${owner}/week/${body.monday}`, { body, expected_revision: revision })
      .then((r) => r.data.data),
  async linkRecipe(
    owner: number,
    recipe: Pantry['recipe'],
    ingredients: Ingredient[],
    labels: Pantry['product'][],
  ) {
    const { key, revision, nutrition_per_serving: _calculated, ...body } = recipe
    if (!revision) throw new Error('Reload the recipe before editing.')
    const new_products = Object.fromEntries(labels.map(({ key, ...product }) => [key, product]))
    const { data } = await api.put<{
      data: { revision: number; body: Omit<Pantry['recipe'], 'key'>; nutrition_per_serving?: MealNutrition }
    }>(`/planning/${owner}/recipe/${key}`, {
      body: { ...body, ingredients },
      expected_revision: revision,
      new_products,
    })
    return {
      ...data.data.body,
      key,
      revision: data.data.revision,
      nutrition_per_serving: data.data.nutrition_per_serving,
    }
  },
  async list<K extends PlanSection>(owner: number, kind: K) {
    type Entry = {
      revision?: number
      key: string
      body: Omit<Pantry[K], 'key' | 'nutrition_per_serving' | 'standard_amount'>
      nutrition_per_serving?: MealNutrition
      standard_amount?: Amount
    }
    const items: Pantry[K][] = []
    let offset: number | null = 0
    do {
      const { data }: { data: { data: { records: Entry[]; next_offset: number | null } } } = await api.get(
        `/planning/${owner}/${kind}`,
        { params: { offset, limit: 100, ...(kind === 'stock' ? { available: 1 } : {}) } },
      )
      for (const { key, revision, body, nutrition_per_serving, standard_amount } of data.data.records) {
        const item = {
          ...body,
          ...(kind === 'recipe' || kind === 'product' || kind === 'stock' ? { key } : {}),
          ...(kind === 'recipe' && revision ? { revision } : {}),
          ...(nutrition_per_serving && { nutrition_per_serving }),
          ...(standard_amount && { standard_amount }),
        }
        items.push(item as Pantry[K])
      }
      offset = data.data.next_offset
    } while (offset !== null)
    return items
  },
})
