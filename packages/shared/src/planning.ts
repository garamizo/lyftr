import type { AxiosInstance } from 'axios'
import { addDays, format, startOfWeek } from 'date-fns'
import { dayToInstant, dayToLocalDate } from './utils/dateUtils'

export const PLANNER_TABS = ['Menu', 'Shopping', 'Prep', 'Kitchen', 'Household'] as const
export type PlannerTab = (typeof PLANNER_TABS)[number]

export type Household = { owner_id: number; is_owner: boolean; guests: number }
export type PlannedMeal = {
  day: string
  dish: string
  diners: string[]
  slot: 'breakfast' | 'lunch' | 'dinner'
  source: 'cook' | 'leftovers' | 'assembly' | 'freezer' | 'provided' | 'out'
  recipe_key?: string | null
  nutrition?: { calories: number; protein: number; carbs: number; fat: number; fiber: number } | null
}
export type Plan = {
  monday: string
  cook: string
  meals: PlannedMeal[]
  shopping: { trip: string; section: string; name: string; quantity: number; unit: string; purchased: boolean }[]
  prep: { day: string; time: string; task: string; done: boolean }[]
  notes: string
}
export type PlanRecord = { revision: number; body: Plan | null }
export type Credential = 'reader' | 'writer' | 'invite'
export type PlanSection = 'stock' | 'recipe' | 'cooking'
type Ingredient = { name: string; quantity: number; unit: string }
export type Pantry = {
  stock: Ingredient & { location: string; as_of: string; notes: string }
  recipe: { name: string; servings: number; ingredients: Ingredient[]; instructions: string }
  cooking: { dish: string; day: string; servings: number; cook: string; notes: string }
}

export const weekOf = (day: string, offset = 0) =>
  format(addDays(startOfWeek(dayToLocalDate(day), { weekStartsOn: 1 }), offset * 7), 'yyyy-MM-dd')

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
  async list<K extends PlanSection>(owner: number, kind: K) {
    const items: Pantry[K][] = []
    let offset: number | null = 0
    do {
      const { data }: { data: { data: { records: { body: Pantry[K] }[]; next_offset: number | null } } } =
        await api.get(`/planning/${owner}/${kind}`, { params: { offset, limit: 100 } })
      items.push(...data.data.records.map((r) => r.body))
      offset = data.data.next_offset
    } while (offset !== null)
    return items
  },
})
