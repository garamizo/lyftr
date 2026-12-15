import { useEffect, useRef, useState } from 'react'
import { loadPortions } from '../usdaData'
import { apiErrorMessage } from '../client'
import { nutrients, searchUSDA, type USDAFood } from '../foodLibrary'
import type { Pantry, createPlanningAPI } from '../planning'

type Recipe = Pantry['recipe']
type Product = Pantry['product']
type Edit = Product | null
export type RecipeLinkProps = {
  owner: number
  recipe: Recipe
  products: Product[]
  onSaved: (updated: Recipe) => void
}

// Keep the recipe's original shopping measures. Each weight-based food has a
// single label per 100 g. A user-confirmed count or volume gets a distinct label
// for that size so e.g. a different can never changes someone else's recipe.
export const isWeight = (unit: string) => /^(mg|g|kg|oz|lbs?)$/i.test(unit.trim())

export function usdaLabel(food: USDAFood, unit: string, grams: string): Product | null {
  const mass = isWeight(unit)
  const weight = mass ? 100 : Number(grams)
  if (!Number.isFinite(weight) || weight <= 0 || weight > 1e6 || weight < 0.000001) return null
  const measure = unit.toLowerCase().trim().replace(/\s+/g, ' ')
  const slug = measure.replace(/[^a-z0-9]+/g, '-').slice(0, 32)
  const size = mass ? '' : '-' + String(weight).replace('.', 'p') + 'g-' + slug
  const nutrition = Object.fromEntries(nutrients.map((n) => [n, food[n] * (weight / 100)])) as Product['nutrition']
  return {
    key: 'usda-sr-' + food.fdcId + size,
    name: food.name,
    quantity: mass ? 100 : 1,
    unit: mass ? 'g' : measure,
    nutrition,
  }
}

export function productSource(product: Product) {
  const match = /^usda-sr-(\d+)(?:-(\d+(?:p\d+)?)g-.*)?$/.exec(product.key)
  if (!match) return product.name
  const size = match[2] ? ' · ' + match[2].replace('p', '.') + ' g per ' + product.unit : ''
  return product.name + ' · USDA #' + match[1] + size
}

type Portion = [description: string, grams: number]

export async function portionOptions(id: number, unit: string) {
  const data: Record<string, unknown[][]> = await loadPortions()
  const measure = unit.toLowerCase().trim()
  return (data[id] ?? []).filter((row): row is Portion => {
    const [label, grams] = row
    if (typeof label !== 'string' || typeof grams !== 'number' || grams <= 0) return false
    const first = label.toLowerCase().split(/[ ,.(]/)[0]
    return (
      first === measure || (measure === 'each' && /^(small|medium|large|jumbo|extra (small|large))\b/i.test(label))
    )
  })
}

export function useRecipeLinks(
  api: ReturnType<typeof createPlanningAPI>,
  { owner, recipe, products, onSaved }: RecipeLinkProps,
) {
  const [index, setIndex] = useState<number>()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<USDAFood[]>([])
  const [options, setOptions] = useState<Portion[]>([])
  const [grams, setGrams] = useState('')
  const [food, select] = useState<USDAFood>()
  const [edits, setEdits] = useState<Record<number, Edit>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const ingredient = index === undefined ? undefined : recipe.ingredients[index]
  const needsWeight = !!ingredient && !isWeight(ingredient.unit)
  const candidate = ingredient && food ? usdaLabel(food, ingredient.unit, grams) : null
  const dirty = Object.keys(edits).length > 0
  useEffect(() => {
    setOptions([])
    if (!ingredient || !food || !needsWeight) return
    let active = true
    portionOptions(food.fdcId, ingredient.unit)
      .then((list) => {
        if (active) setOptions(list)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [food, ingredient, needsWeight])

  useEffect(() => {
    if (!ingredient || !query.trim() || food) return
    let active = true
    searchUSDA(query)
      .then((rows) => {
        if (active) setResults(rows)
      })
      .catch(() => {
        if (active) setError('Could not load USDA foods.')
      })
    return () => {
      active = false
    }
  }, [ingredient, query, food])
  function search(text: string) {
    setQuery(text)
    setResults([])
    setGrams('')
    select(undefined)
    setError('')
  }
  function start(i: number) {
    setIndex(i)
    search(recipe.ingredients[i].name)
  }
  function change(i: number, product: Edit) {
    setEdits((old) => ({ ...old, [i]: product }))
    setIndex(undefined)
  }
  const rows = recipe.ingredients.map((item, i) => {
    const linked = i in edits ? edits[i]?.key : item.product_key
    const product = edits[i] ?? products.find((p) => p.key === linked)
    const source = linked ? (product ? productSource(product) : linked) : undefined
    return { item, source, linked, editable: !linked || linked.startsWith('usda-sr-') }
  })
  const missing = rows.filter((r) => !r.linked).length

  async function save() {
    if (lock.current || !dirty || !recipe.revision) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const labels = Object.values(edits).filter((p): p is Product => !!p)
      const ingredients = rows.map(({ item, linked }) => ({ ...item, product_key: linked ?? null }))
      const updated = await api.linkRecipe(owner, recipe, ingredients, labels)
      setEdits({})
      onSaved(updated)
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not save matches. Reload the recipe and try again.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return {
    index,
    options,
    ingredient,
    query,
    search,
    grams,
    setGrams,
    food,
    select,
    results,
    candidate,
    needsWeight,
    rows,
    start,
    change,
    dirty,
    busy,
    error,
    save,
    missing,
    close: () => setIndex(undefined),
    cancel: () => {
      setIndex(undefined)
      setEdits({})
      setError('')
    },
  }
}
