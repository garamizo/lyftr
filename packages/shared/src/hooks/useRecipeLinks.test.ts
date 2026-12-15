import { searchUSDA } from '../foodLibrary'
import { isWeight, portionOptions, productSource, usdaLabel } from './useRecipeLinks'
import { createPlanningAPI } from '../planning'
import type { AxiosInstance } from 'axios'

it('keeps preparation and portion sizes separate without assuming a weight', async () => {
  const cups = await portionOptions(173944, 'cup')
  expect(cups).toEqual([['cup, mashed', 225], ['cup, sliced', 150]])
  expect(await portionOptions(173944, 'can')).toEqual([])
  expect(await portionOptions(173944, 'each')).toContainEqual(['medium (7" to 7-7/8" long)', 118])
})

it('uses the same per-100 g reference for supported weights and requires a confirmed weight for other units', async () => {
  const banana = (await searchUSDA('bananas raw')).find((row) => row.fdcId === 173944)!
  for (const unit of ['g', 'KG', 'mg', 'lb', 'lbs', 'oz']) {
    expect(isWeight(unit)).toBe(true)
    expect(usdaLabel(banana, unit, '')).toMatchObject({
      key: 'usda-sr-173944',
      quantity: 100,
      unit: 'g',
      nutrition: { calories: 89 },
    })
  }
  for (const unit of ['each', 'cup', 'can', 'ml', 'pack']) {
    for (const weight of ['', '-1', '0', 'NaN', 'Infinity']) expect(usdaLabel(banana, unit, weight)).toBeNull()
    const label = usdaLabel(banana, unit, '120.5')!
    expect(label.unit).toBe(unit)
    expect(label.nutrition.calories).toBeCloseTo(89 * 1.205)
    expect(productSource(label)).toContain('120.5 g per ' + unit)
    expect(label.key).not.toEqual(usdaLabel(banana, unit, '112')!.key)
  }
})
it('preserves the recipe and revision, submitting imported labels only once and omitting derived nutrition', async () => {
  const food = (await searchUSDA('bananas raw')).find((row) => row.fdcId === 173944)!
  const label = usdaLabel(food, 'g', '')!
  const ingredients = [{ name: 'Banana', quantity: 100, unit: 'g', product_key: label.key }]
  const body = {
    name: 'Puree',
    ingredients,
    servings: 2,
    instructions: 'Mash',
    yield_amount: { quantity: 100, unit: 'g' },
  }
  const put = jest.fn().mockResolvedValue({ data: { data: { body, revision: 5 } } })
  const api = createPlanningAPI({ put } as unknown as AxiosInstance)
  const recipe = { ...body, key: 'puree', revision: 4, nutrition_per_serving: label.nutrition }
  await api.linkRecipe(9, recipe, ingredients, [label, label])
  const { key, ...product } = label
  expect(put).toHaveBeenCalledWith('/planning/9/recipe/puree', {
    expected_revision: 4,
    body,
    new_products: { [key]: product },
  })
  await expect(api.linkRecipe(9, { ...recipe, revision: undefined }, ingredients, [])).rejects.toThrow()
  expect(put).toHaveBeenCalledTimes(1)
})
