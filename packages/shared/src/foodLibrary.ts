import { loadFoods } from './usdaData'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { menuMeals, weekOf, type createPlanningAPI, type Pantry, type PlanRecord } from './planning'
import type { FoodSearchResult } from './types'

export const foodTabs = [
  { value: 'recent', label: 'Recent' },
  { value: 'myfoods', label: 'Favorites' },
  { value: 'meals', label: 'Meals' },
  { value: 'all', label: 'Search' },
] as const
export const foodSources = [
  { value: 'all', label: 'Packaged foods' },
  { value: 'usda', label: 'USDA foods' },
] as const
export type FoodTab = (typeof foodTabs)[number]['value'] | 'usda'
type API = ReturnType<typeof createPlanningAPI>
type Nutrition = NonNullable<Pantry['recipe']['nutrition_per_serving']>
export const nutrientLabels = {
  calories: 'Calories (kcal)',
  protein: 'Protein (g)',
  carbs: 'Carbs (g)',
  fat: 'Fat (g)',
  fiber: 'Fiber (g)',
}
export const nutrients = Object.keys(nutrientLabels) as (keyof Nutrition)[]
export type MealChoice = {
  name: string
  origin: string
  serving: string
  nutrition?: Nutrition
}
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
const valid = (n: Nutrition) => nutrients.every((key) => Number.isFinite(n[key]) && n[key] >= 0)

export function mealChoices(day: string, week: PlanRecord, recipes: Pantry['recipe'][], stock: Pantry['stock'][]) {
  const catalog = new Map(recipes.map((recipe) => [recipe.key, recipe]))
  const choices = new Map<string, MealChoice>()
  const add = (name: string, origin: string, recipeKey?: string | null, override?: Nutrition | null) => {
    const recipe = recipeKey ? catalog.get(recipeKey) : undefined
    const nutrition = override ?? recipe?.nutrition_per_serving
    const yieldAmount = recipe?.yield_amount
    const serving =
      recipe && yieldAmount && !override
        ? `1 serving (${Number((yieldAmount.quantity / recipe.servings).toPrecision(4))} ${yieldAmount.unit})`
        : '1 serving'
    const key = JSON.stringify([normalize(name), serving, nutrients.map((k) => nutrition?.[k])])
    if (!choices.has(key))
      choices.set(key, { name, origin, serving, nutrition: nutrition && valid(nutrition) ? nutrition : undefined })
  }
  const meals = menuMeals(week).filter((m) => m.source !== 'skip')
  for (const m of meals.filter((m) => m.day === day))
    add(m.dish, 'On the menu · ' + m.slot, m.recipe_key, m.nutrition)
  for (const s of stock) if (s.prepared && s.quantity > 0) add(s.name, 'Prepared meal', s.recipe_key)
  for (const m of meals.filter((m) => m.day !== day))
    add(m.dish, 'Week of ' + weekOf(day), m.recipe_key, m.nutrition)
  for (const r of recipes) add(r.name, 'Recipe', r.key)
  return Array.from(choices.values())
}

export function mealResult(
  choice: MealChoice,
  fields: Partial<Record<keyof Nutrition, string>> = {},
): FoodSearchResult | null {
  let values = choice.nutrition
  if (!values) {
    if (nutrients.some((k) => !fields[k]?.trim())) return null
    values = Object.fromEntries(nutrients.map((k) => [k, Number(fields[k])])) as Nutrition
  }
  if (!valid(values)) return null
  return { name: choice.name, brand: 'Household meal', serving_size: choice.serving, source: 'meal', ...values }
}

async function loadMeals(api: API, day: string) {
  const { owner_id: owner } = await api.household()
  const [week, recipes, stock] = await Promise.all([
    api.week(owner, weekOf(day)),
    api.list(owner, 'recipe'),
    api.list(owner, 'stock'),
  ])
  return mealChoices(day, week, recipes, stock)
}

// Keep this dataset out of the initial web bundle. The data is packaged with the
// native client too. No API key or request to a third party is needed.
type FoodRow = [number, string, number, number, number, number, number]
export type USDAFood = FoodSearchResult & { fdcId: number }
export async function searchUSDA(query: string): Promise<USDAFood[]> {
  const terms = normalize(query)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  if (!terms.length) return []
  const data = (await loadFoods()) as FoodRow[]
  const matches = []
  for (const [id, name, calories, protein, carbs, fat, fiber] of data) {
    const text = normalize(name)
    if (!terms.every((t) => text.includes(t))) continue
    const rank = text.startsWith(terms[0])
      ? 0
      : terms.every((t) => text.split(/[^a-z0-9]+/).some((w) => w.startsWith(t)))
        ? 1
        : 2
    matches.push({ rank, id, name, calories, protein, carbs, fat, fiber })
  }
  return matches
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 40)
    .map(({ id, name, calories, protein, carbs, fat, fiber }) => ({
      name,
      fdcId: id,
      brand: `USDA · SR Legacy #${id}`,
      calories,
      protein,
      carbs,
      fat,
      fiber,
      serving_size: '100 g',
      source: 'usda',
    }))
}

export const usesGrams = (food: FoodSearchResult | null) =>
  food?.serving_size === '100 g' && (food.source === 'usda' || food.brand?.startsWith('USDA · SR Legacy #'))

export function useFoodLibrary(api: API, tab: FoodTab, day: string, query: string) {
  const [choices, setChoices] = useState<MealChoice[]>([])
  const [foods, setFoods] = useState<FoodSearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision((v) => v + 1), [])
  const input = tab === 'usda' ? query.trim() : ''
  useEffect(() => {
    let cancelled = false
    setError('')
    setChoices([])
    setFoods([])
    const household = tab === 'meals'
    setLoading(household || !!input)
    if (!household && !input) return
    const request = household
      ? loadMeals(api, day).then((rows) => {
          if (!cancelled) setChoices(rows)
        })
      : searchUSDA(input).then((rows) => {
          if (!cancelled) setFoods(rows)
        })
    request
      .catch(() => {
        if (!cancelled) setError(household ? "Couldn't load household meals." : "Couldn't load USDA foods.")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [api, day, tab, input, revision])
  const meals = useMemo(
    () => choices.filter((c) => normalize(c.name).includes(normalize(query))),
    [choices, query],
  )
  return { meals, foods, loading, error, retry }
}

export function useLogQuantity(selected: FoodSearchResult | null) {
  const [amount, setAmount] = useState('1')
  const grams = !!usesGrams(selected)
  const quantity = Number(amount)
  const validQuantity = Number.isFinite(quantity) && quantity > 0
  const servings = validQuantity ? quantity / (grams ? 100 : 1) : 0
  const reset = useCallback((item: FoodSearchResult, count = 1) => {
    setAmount(String(usesGrams(item) ? Number((count * 100).toPrecision(10)) : count))
  }, [])
  function step(direction: 1 | -1) {
    const increment = grams ? 10 : 0.5
    const current = validQuantity ? quantity : 0
    setAmount(String(Math.max(grams ? 1 : 0.5, Number((current + direction * increment).toFixed(2)))))
  }
  return { grams, amount, setAmount, servings, reset, step }
}
