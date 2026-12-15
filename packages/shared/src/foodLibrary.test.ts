import { mealChoices, mealResult, searchUSDA, usesGrams } from './foodLibrary'
import { entryToResult, scaleServing } from './utils/food'
import type { Pantry, PlanRecord } from './planning'
import type { FoodLog } from './types'

const day = '2026-12-14'
const label = { calories: 430, protein: 17, fat: 10, carbs: 68, fiber: 8 }
const recipe: Pantry['recipe'] = {
  key: 'beans',
  name: 'Bean soup',
  servings: 4,
  ingredients: [],
  instructions: 'Boil',
  nutrition_per_serving: label,
  yield_amount: { quantity: 1200, unit: 'g' },
}
const batch: Pantry['stock'] = {
  name: 'Soup',
  quantity: 2,
  unit: 'portion',
  prepared: true,
  recipe_key: 'beans',
  notes: '',
  location: 'fridge',
  as_of: day,
}

it('shows prepared meals, the selected week and recipes, without duplicate slots or hidden zero nutrition', () => {
  const meal = { day, slot: 'dinner' as const, diners: ['A'], dish: 'Soup night', source: 'cook' as const }
  const plan: PlanRecord = {
    revision: 1,
    body: {
      monday: day,
      cook: 'A',
      meals: [
        { ...meal, day: '2026-12-16', dish: 'Unknown' },
        meal,
        { ...meal, source: 'skip', dish: 'Skipped' },
        { ...meal, day: '2026-12-15', nutrition: label },
      ],
      notes: '',
      prep: [],
      shopping: [],
    },
    meal_nutrition: { 1: label },
  }
  const rows = mealChoices(
    day,
    plan,
    [recipe],
    [batch, { ...batch, quantity: 0, name: 'Empty' }, { ...batch, prepared: false, name: 'Raw' }],
  )
  expect(rows.map((r) => r.name)).toEqual(['Soup night', 'Soup', 'Unknown', 'Bean soup'])
  expect(mealResult(rows[0])).toMatchObject(label)
  expect(mealResult(rows[1])).toMatchObject({ ...label, serving_size: '1 serving (300 g)' })
  expect(mealResult(rows[2])).toBeNull()
  expect(scaleServing(mealResult(rows[3])!, 1.5)).toMatchObject({ calories: 645, protein: 25.5 })
})
it('keeps incomplete meals selectable but requires explicit per-serving values including true zeros', () => {
  const [choice] = mealChoices(
    day,
    { revision: 0, body: null },
    [{ ...recipe, nutrition_per_serving: undefined }],
    [],
  )
  const fields = { calories: '100', protein: '3', fat: '0', carbs: '22' }
  expect(mealResult(choice, fields)).toBeNull()
  for (const fiber of ['', ' ', '-2', 'NaN', 'Infinity'])
    expect(mealResult(choice, { ...fields, fiber })).toBeNull()
  expect(mealResult(choice, { ...fields, fiber: '0' })).toMatchObject({ calories: 100, fiber: 0, fat: 0 })
})
it('searches the USDA reference locally, separates raw and cooked, and preserves gram portions on re-log', async () => {
  const banana = (await searchUSDA('banana raw')).find((f) => f.name === 'Bananas, raw')!
  expect(banana).toMatchObject({ calories: 89, protein: 1.09, serving_size: '100 g', fiber: 2.6 })
  expect(usesGrams(banana)).toBe(true)
  const logged = scaleServing(banana, 0.25)
  expect(logged).toMatchObject({ calories: 22.3, servings: 0.25 })
  const item = entryToResult(logged as FoodLog)
  expect(usesGrams(item)).toBe(true)
  expect(scaleServing(item, 0.25)).toMatchObject(logged)
  expect((await searchUSDA('rice white cooked')).every((item) => item.name.toLowerCase().includes('cooked'))).toBe(
    true,
  )
  expect(await searchUSDA('  ')).toEqual([])
})
