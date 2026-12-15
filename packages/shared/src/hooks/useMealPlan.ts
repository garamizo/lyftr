import { useCallback, useEffect, useRef, useState } from 'react'
import { apiErrorMessage, type LyftrClient } from '../client'
import { menuMeals, planEntry, type Pantry, weekOf, type Household, type Plan, type PlanRecord, type PlannedMeal } from '../planning'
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
    recipes,
    loadRecipes: () => run(async () => {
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
    move: (offset: number) => {
      setRecord(undefined)
      setMonday(weekOf(monday, offset))
    },
  }
}

type Kitchen = { [K in keyof Pantry]: Pantry[K][] }

export function usePlannerKitchen(api: PlannerClient['planningAPI'], owner: number) {
  const [items, setItems] = useState<Kitchen>()
  const [failed, setFailed] = useState(false)
  const [catalogFailed, setCatalogFailed] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([
      api.list(owner, 'stock'), api.list(owner, 'recipe'), api.list(owner, 'cooking'),
      // Older servers don't support the product section yet.
      api.list(owner, 'product').catch(() => {
        if (active) setCatalogFailed(true)
        return []
      }),
    ]).then(([stock, recipe, cooking, product]) => {
      if (active) setItems({ stock, recipe, cooking, product })
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [api, owner])
  const products = new Map(items?.product.map((p) => [p.key, p.name]))
  return { items, failed, catalogFailed, products }
}
