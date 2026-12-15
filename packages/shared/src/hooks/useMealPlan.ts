import { useCallback, useEffect, useRef, useState } from 'react'
import { apiErrorMessage, type LyftrClient } from '../client'
import {
  menuMeals,
  planEntry,
  type Pantry,
  weekOf,
  type Household,
  type Plan,
  type PlanRecord,
  type PlannedMeal,
} from '../planning'
import { kitchenSuggestions, type KitchenReview, type KitchenEvent } from '../kitchen'
import { todayStr } from '../utils/dateUtils'

type PlannerClient = Pick<LyftrClient, 'planningAPI' | 'foodAPI'>
export function useMealPlan({ planningAPI: api, foodAPI }: PlannerClient) {
  const [monday, setMonday] = useState(() => weekOf(todayStr()))
  const [home, setHome] = useState<Household>()
  const [record, setRecord] = useState<PlanRecord>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recipes, setRecipes] = useState<Pantry['recipe'][]>()
  const [logged, setLogged] = useState<string[]>([])
  const lock = useRef(false)
  const request = useRef(0)
  const reload = useCallback(async () => {
    const id = ++request.current
    setRecord(undefined)
    setHome(undefined)
    setRecipes(undefined)
    setError('')
    try {
      const household = await api.household()
      const current = await api.week(household.owner_id, monday)
      if (id === request.current) {
        setHome(household)
        setRecord(current)
      }
    } catch (err) {
      if (id === request.current) setError(apiErrorMessage(err, 'Could not load the meal plan.'))
    }
  }, [api, monday])
  useEffect(() => {
    void reload()
    return () => {
      request.current++
    }
  }, [reload])

  async function run(action: () => Promise<void>) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      return true
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not save. Reload before retrying.'))
      return false
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  const activeRequest = request.current
  const plan = record?.body
  const save = (body: Plan) =>
    run(async () => {
      if (!home || !record || body.monday !== monday) throw new Error()
      setRecord(await api.save(home.owner_id, body, record.revision))
    })
  function toggle(kind: 'shopping' | 'prep', index: number) {
    if (!plan) return
    return save(
      kind === 'shopping'
        ? { ...plan, shopping: plan.shopping.map((p, i) => (i === index ? { ...p, purchased: !p.purchased } : p)) }
        : { ...plan, prep: plan.prep.map((p, i) => (i === index ? { ...p, done: !p.done } : p)) },
    )
  }
  const log = (meal: PlannedMeal) =>
    run(async () => {
      await foodAPI.log(planEntry(meal))
      setLogged((old) => [...old, JSON.stringify(meal)])
    })
  return {
    monday,
    home,
    record,
    plan,
    menu: menuMeals(record),
    recipeUpdated: (recipe: Pantry['recipe']) => {
      setRecipes(undefined)
      setRecord((current) => {
        if (!current?.body || request.current !== activeRequest) return current
        const meal_nutrition = { ...current.meal_nutrition }
        current.body.meals.forEach((meal, i) => {
          if (meal.recipe_key !== recipe.key || meal.nutrition) return
          if (recipe.nutrition_per_serving) meal_nutrition[i] = recipe.nutrition_per_serving
          else delete meal_nutrition[i]
        })
        return { ...current, meal_nutrition }
      })
    },
    recipes,
    loadRecipes: () =>
      run(async () => {
        if (home) setRecipes(await api.list(home.owner_id, 'recipe'))
      }),
    busy,
    error,
    save,
    toggle,
    log,
    run,
    reload,
    wasLogged: (meal: PlannedMeal) => logged.includes(JSON.stringify(meal)),
    today: () => {
      if (monday !== weekOf(todayStr())) {
        setRecord(undefined)
        setMonday(weekOf(todayStr()))
      }
    },
    move: (offset: number) => {
      setRecord(undefined)
      setMonday(weekOf(monday, offset))
    },
  }
}

type Kitchen = { [K in keyof Pantry]: Pantry[K][] }

export function usePlannerKitchen(api: PlannerClient['planningAPI'], owner: number) {
  const [items, setItems] = useState<Kitchen>()
  const [version, setVersion] = useState(0)
  const [failed, setFailed] = useState(false)
  const [catalogFailed, setCatalogFailed] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([
      api.list(owner, 'stock'),
      api.list(owner, 'recipe'),
      api.list(owner, 'cooking'),
      // Older servers don't support the product section yet.
      api.list(owner, 'product').catch(() => {
        if (active) setCatalogFailed(true)
        return []
      }),
    ])
      .then(([stock, recipe, cooking, product]) => {
        if (active) {
          setFailed(false)
          setItems({ stock, recipe, cooking, product })
        }
      })
      .catch(() => {
        if (active) {
          setItems(undefined)
          setFailed(true)
        }
      })
    return () => {
      active = false
    }
  }, [api, owner, version])
  return { items, failed, catalogFailed, refresh: () => setVersion((v) => v + 1) }
}

export function useKitchenActivity(api: PlannerClient['planningAPI'], owner: number, refresh: () => void) {
  const [review, setReview] = useState<KitchenReview>()
  const [events, setEvents] = useState<KitchenEvent[]>([])
  const [lot, setLot] = useState('')
  const [next, setNext] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const lock = useRef(false)
  useEffect(() => {
    let active = true
    setError('')
    setReview(undefined)
    setEvents([])
    setNext(null)
    Promise.all([api.review(owner, todayStr()), api.events(owner, lot, 0)])
      .then(([summary, page]) => {
        if (active) {
          setReview(summary)
          setEvents(page.records)
          setNext(page.next_offset)
        }
      })
      .catch(() => {
        if (active) setError('Kitchen review unavailable. Reload the plan.')
      })
    return () => {
      active = false
    }
  }, [api, owner, version, lot])
  async function run(fn: () => Promise<void>) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
      return true
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not update kitchen. Reload to check the latest amounts.'))
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const write = (kind: 'event' | 'note', key: string, body: object, revision = 0) =>
    run(async () => {
      await api.kitchenWrite(owner, kind, key, body, revision)
      setVersion((v) => v + 1)
      refresh()
    })
  const [attempt, setAttempt] = useState(() => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2))
  async function post(kind: 'event' | 'note', body: object) {
    const saved = await write(kind, 'app-' + attempt, { day: todayStr(), ...body })
    if (saved) setAttempt(Date.now().toString(36) + '-' + Math.random().toString(36).slice(2))
    return saved
  }
  return {
    review,
    events,
    lot,
    setLot,
    busy,
    error,
    more: next !== null,
    loadMore: () =>
      run(async () => {
        if (next === null) return
        const page = await api.events(owner, lot, next)
        setEvents((old) => [...old, ...page.records.filter((e) => !old.some((x) => x.key === e.key))])
        setNext(page.next_offset)
      }),
    undo: (key: string) => post('event', { type: 'undo', reverses: key }),
    skip: (task: KitchenReview['pending'][number]) =>
      post('event', { type: 'skip', title: task.title, review: task.key }),
    adjust: (stock: Pantry['stock'], quantity: number, title: string) =>
      post('event', { type: 'adjust', title, items: [{ lot: stock.key, unit: stock.unit, quantity }] }),
    addNote: (notes: string, expires: string) =>
      post('note', { title: lot ? 'Batch note' : 'Kitchen', notes, expires, lots: lot ? [lot] : [] }),
    archive: (n: KitchenReview['notes'][number]) =>
      write('note', n.key, { ...n.body, archived: true }, n.revision),
  }
}

export function useKitchenSuggestions(api: PlannerClient['planningAPI'], owner: number, plan?: Plan) {
  const { items, failed } = usePlannerKitchen(api, owner)
  return { failed, tips: items && plan ? kitchenSuggestions(plan, items) : undefined }
}
