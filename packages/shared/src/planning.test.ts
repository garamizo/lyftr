import { createPlanningAPI, groupShoppingList, menuMeals, planEntry, quantityText, recipeYield, stockAmounts, weekOf, type PlannedMeal } from './planning'
import { instantToDay } from './utils/dateUtils'
import type { AxiosInstance } from 'axios'

const meal: PlannedMeal = { day: '2026-03-08', slot: 'dinner', dish: 'Beans', diners: ['A', 'B'], source: 'cook' }

test('Sunday belongs to the preceding Monday across a DST change', () => {
  expect(weekOf(meal.day)).toBe('2026-03-02')
  expect(weekOf(meal.day, 1)).toBe('2026-03-09')
  expect(weekOf('2027-01-01')).toBe('2026-12-28')
})

test('diary entry is one personal serving on the intended day', () => {
  expect(() => planEntry(meal)).toThrow()
  const nutrition = { calories: 340, carbs: 60, protein: 10, fat: 4, fiber: 5 }
  const entry = planEntry({ ...meal, nutrition })
  expect(instantToDay(entry.logged_at)).toBe(meal.day)
  expect(entry).toMatchObject({ ...nutrition, servings: 1, name: 'Beans', meal: 'dinner' })
  expect(entry).not.toHaveProperty('diners')
})

test('follow the pagination cursor for the selected household', async () => {
  const get = jest
    .fn()
    .mockResolvedValueOnce({ data: { data: { records: [{ body: { name: 'Rice' } }], next_offset: 1 } } })
    .mockResolvedValueOnce({ data: { data: { records: [{ body: { name: 'Beans' } }], next_offset: null } } })
  const api = createPlanningAPI({ get } as unknown as AxiosInstance)
  expect(await api.list(3, 'stock')).toEqual([{ name: 'Rice' }, { name: 'Beans' }])
  expect(get).toHaveBeenLastCalledWith('/planning/3/stock', { params: { offset: 1, limit: 100, available: 1 } })
})

test('groups trips across year boundaries without merging duplicate groceries or reordering the plan', () => {
  const item = { trip: '2026-12-31', section: 'Fresh Produce', name: 'Limes', quantity: 2, unit: 'each', purchased: false }
  const shopping = Object.freeze([
    { ...item, trip: '2027-01-02' },
    item,
    { ...item, section: 'Dairy', name: 'Milk' },
    { ...item, section: ' fresh   PRODUCE ', purchased: true },
  ])
  expect(groupShoppingList(shopping)).toEqual([
    {
      trip: '2026-12-31', purchased: 1, total: 3,
      departments: [
        { section: 'Dairy', items: [{ item: shopping[2], index: 2 }] },
        { section: 'Fresh Produce', items: [{ item, index: 1 }, { item: shopping[3], index: 3 }] },
      ],
    },
    {
      trip: '2027-01-02', purchased: 0, total: 1,
      departments: [{ section: 'Fresh Produce', items: [{ item: shopping[0], index: 0 }] }],
    },
  ])
  expect(groupShoppingList([])).toEqual([])
})

test('computed portions feed the diary without changing manual entries or the saved week', () => {
  const nutrition = { calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 2 }
  const manual = { ...meal, nutrition: { ...nutrition, calories: 150 } }
  const body = { monday: '2026-03-02', cook: 'A', meals: [meal, manual, meal], shopping: [], prep: [], notes: '' }
  const menu = menuMeals({ body, revision: 1, meal_nutrition: { 0: nutrition, 1: nutrition } })
  expect(planEntry(menu[0])).toMatchObject({ ...nutrition, servings: 1 })
  expect(menu[1].nutrition?.calories).toBe(150)
  expect(menu[2].nutrition).toBeUndefined()
  expect(body.meals[0].nutrition).toBeUndefined()
})

test('keeps the recipe key and calculated portion when browsing the kitchen', async () => {
  const nutrition = { calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 2 }
  const recipe = { key: 'stew', body: { name: 'Stew' }, nutrition_per_serving: nutrition }
  const get = jest.fn().mockResolvedValue({ data: { data: { records: [recipe], next_offset: null } } })
  const api = createPlanningAPI({ get } as unknown as AxiosInstance)
  expect(await api.list(7, 'recipe')).toEqual([{ key: 'stew', name: 'Stew', nutrition_per_serving: nutrition }])
})

test('keeps the package count alongside the stock amount from Ritmo', async () => {
  const body = { name: 'Beans', unit: 'can', quantity: 2, product_key: 'beans' }
  const records = [{ key: 'shelf', body, standard_amount: { quantity: 800, unit: 'g' } }]
  const get = jest.fn().mockResolvedValue({ data: { data: { records, next_offset: null } } })
  const api = createPlanningAPI({ get } as unknown as AxiosInstance)
  const [stock] = await api.list(7, 'stock')
  expect(stockAmounts(stock)).toEqual({ amount: '2 cans', secondary: '800 g' })
  expect(stockAmounts({ ...stock, unit: 'g', quantity: 800 })).toEqual({ amount: '800 g' })
  expect(quantityText({ quantity: 2, unit: 'pouch' })).toBe('2 pouches')
  expect(quantityText({ quantity: 1, unit: 'large can' })).toBe('1 large can')
})

test('servings are sufficient when the cooked batch has not been weighed', () => {
  const recipe = { key: 'soup', name: 'Soup', ingredients: [], instructions: '', servings: 1 }
  expect(recipeYield(recipe)).toBe('1 serving')
  expect(recipeYield({ ...recipe, servings: 3, yield_amount: { quantity: 1.5, unit: 'L' } }))
    .toBe('3 servings · 1.5 L total · 0.5 L per serving')
})
