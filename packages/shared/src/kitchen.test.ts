import { inventoryGroups, kitchenSuggestions, eventDetails } from './kitchen'
import { stockNote, stockAmounts, type Pantry, type Plan } from './planning'
const nutrition = { calories: 100, protein: 5, fat: 1, carbs: 20, fiber: 4 }
const beans = {
  key: 'bean',
  name: 'Beans',
  quantity: 100,
  unit: 'g',
  section: 'Pantry',
  nutrition,
  unit_sizes: [{ name: 'can', quantity: 400, unit: 'g' }],
}
const freezer = {
  key: 'batch',
  name: 'Beans',
  quantity: 1,
  unit: 'can',
  location: 'freezer',
  notes: 'Delivery',
  as_of: '2026-12-12',
  product_key: 'bean',
  standard_amount: { quantity: 400, unit: 'g' },
}
const extra = {
  ...freezer,
  key: 'other',
  quantity: 0.2,
  unit: 'kg',
  standard_amount: { quantity: 200, unit: 'g' },
}
const soup = {
  key: 'soup',
  name: 'Soup',
  quantity: 3,
  unit: 'portion',
  prepared: true,
  location: 'fridge',
  notes: '',
  as_of: '2026-12-14',
}
const recipe: Pantry['recipe'] = {
  key: 'stew',
  name: 'Stew',
  servings: 2,
  instructions: 'Simmer',
  ingredients: [{ name: 'Beans', quantity: 900, unit: 'g', product_key: 'bean' }],
}
const plan: Plan = {
  monday: '2026-12-14',
  cook: 'A',
  notes: '',
  prep: [],
  shopping: [],
  meals: [
    { day: '2026-12-15', slot: 'dinner', dish: 'Stew', source: 'cook', diners: ['A', 'B'], recipe_key: 'stew' },
    { day: '2026-12-16', slot: 'lunch', dish: 'Stew', source: 'leftovers', diners: ['A'], recipe_key: 'stew' },
  ],
}
test('only present balances appear, merged by product across units with prepared portions separate', () => {
  const groups = inventoryGroups([freezer, extra, soup, { ...freezer, quantity: 0 }], [beans])
  expect(groups.map((g) => g.name)).toEqual(['Pantry', 'Prepared meals'])
  expect(groups[0].rows[0]).toEqual({ name: 'Beans', amount: '600 g', lots: [freezer, extra] })
  expect(groups[1].rows[0].amount).toBe('3 portions')
})
test('package references are per pack and never override confirmed totals', () => {
  const pack = { ...soup, unit: 'pack', notes: 'Pack reference: 1 lb (454 g)\nKeep frozen' }
  expect(stockAmounts({ ...pack, quantity: 1 }).secondary).toBe('Typical · 1 lb (454 g)')
  expect(stockNote(pack)).toBe('Keep frozen')
  expect(stockAmounts(pack)).toEqual({ amount: '3 packs', secondary: 'Typical per pack · 1 lb (454 g)' })
  const single = { ...pack, quantity: 1 }
  expect(inventoryGroups([single, single], [])[0].rows[0]).toMatchObject({
    amount: '2 packs',
    secondary: 'Typical per pack · 1 lb (454 g)',
  })
  const unknown = { ...pack, notes: '' }
  expect(stockAmounts(unknown).secondary).toBe('Size unconfirmed')
  expect(inventoryGroups([pack, unknown], [])[0].rows[0].secondary).toBe('See individual packs')
  expect(stockNote(soup)).toBe('')
  const known = { ...pack, standard_amount: { quantity: 1500, unit: 'g' } }
  expect(inventoryGroups([known, known], [])[0].rows[0]).toMatchObject({ amount: '6 packs', secondary: '3000 g' })
})
test('shortfalls subtract usable stock once and round up only linked commercial sizes', () => {
  const items = { stock: [freezer, extra], product: [beans], recipe: [recipe] }
  const tips = kitchenSuggestions(plan, items, '2026-12-14')
  expect(tips.shopping).toEqual(['Beans · 1 can'])
  expect(tips.thaw[0]).toMatch(/Mon, Dec 14.*Beans/)
  expect(
    kitchenSuggestions(plan, { ...items, stock: [{ ...freezer, expires: '2026-12-14' }] }, '2026-12-14').shopping,
  ).toEqual(['Beans · 3 cans'])
  expect(kitchenSuggestions(plan, items, '2026-12-17').shopping).toEqual([])
  expect(plan.shopping).toEqual([])
})
test('audit display preserves the signed movement and price', () => {
  const details = eventDetails({
    key: 'receipt',
    actor: 'agent',
    updated_at: '',
    body: { type: 'grocery', day: '2026-12-12', currency: 'USD', items: [{ lot: 'batch', price_cents: 250 }] },
    movements: [{ lot: 'batch', delta: 1, after: freezer }],
  })
  expect(details).toContain('Beans · +1 can · 2.50 USD')
})
