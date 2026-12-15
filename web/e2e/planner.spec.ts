import { test, expect, type Page } from '@playwright/test'
import { recordCreatedUser } from './userRegistry'

async function register(page: Page, label: string) {
  await page.goto('/register')
  await page.getByPlaceholder('you@example.com').fill(`e2e-plan-${label}-${Date.now()}@lyftr.local`)
  await page.locator('#password').fill('password123')
  await page.locator('#password-confirm').fill('password123')
  await page.getByRole('button', { name: /create account/i }).click()
  await page.waitForURL((u) => u.pathname === '/')
  const token = await page.evaluate(() => localStorage.getItem('access_token'))
  if (!token) throw new Error('Missing token')
  recordCreatedUser(token)
  await page.goto('/food')
  await page.getByRole('button', { name: 'Meal planner' }).click()
  return { Authorization: 'Bearer ' + token }
}

test(
  'a household shares plans while a serving goes to just one diary',
  { tag: '@mobile' },
  async ({ page, browser, baseURL }) => {
    const guest = await browser.newPage({
      baseURL,
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 844 },
    })
    try {
      const ownerAuth = await register(page, 'owner')
      const guestAuth = await register(guest, 'guest')
      await page.getByLabel('Cook this week').fill('Ana')
      await page.getByLabel('Dish', { exact: true }).fill('Rice and beans')
      await page.getByLabel('Diners, separated by commas').fill('Ana, Sam')
      await page.getByLabel('Include nutrition', { exact: false }).check()
      for (const [name, value] of Object.entries({ calories: 340, protein: 15, carbs: 58, fat: 5, fiber: 9 })) {
        await page.locator(`input[name="${name}"]`).fill(String(value))
      }
      await page.getByRole('button', { name: 'Save meal' }).click()
      await expect(page.getByRole('button', { name: /Rice and beans cook Ana, Sam/ })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Household', exact: true })).toHaveCount(0)
      const invite = await page.request.post('/api/v1/planning/keys/invite', { headers: ownerAuth })
      expect(invite.ok()).toBe(true)
      const join = await guest.request.post('/api/v1/planning/join', {
        headers: guestAuth,
        data: { code: (await invite.json()).data.secret },
      })
      expect(join.ok()).toBe(true)
      await guest.reload()
      await expect(guest.getByRole('button', { name: 'Household', exact: true })).toHaveCount(0)
      await guest.getByRole('button', { name: /Rice and beans cook Ana, Sam/ }).click()
      await guest.getByText('Log to my diary').click()
      await expect(guest.getByRole('button', { name: 'Logged' })).toBeVisible()
      const ownerDiary = await page.request.get('/api/v1/food', { headers: ownerAuth })
      const guestDiary = await guest.request.get('/api/v1/food', { headers: guestAuth })
      expect((await ownerDiary.json()).data ?? []).toHaveLength(0)
      expect((await guestDiary.json()).data).toMatchObject([{ name: 'Rice and beans', calories: 340 }])
      expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    } finally {
      await guest.close()
    }
  },
)

test('receipt batches, notes, adjustments and whole-event undo', { tag: '@mobile' }, async ({ page }) => {
  const headers = await register(page, 'kitchen')
  const home = (await (await page.request.get('/api/v1/planning', { headers })).json()).data
  const endpoint = '/api/v1/planning/' + home.owner_id
  const event = {
    type: 'grocery',
    day: '2026-12-14',
    title: 'Market',
    currency: 'USD',
    total_cents: 780,
    items: [
      {
        lot: 'delivery',
        name: 'Pork loin',
        section: 'Meat',
        quantity: 1,
        unit: 'lb',
        location: 'freezer',
        price_cents: 780,
      },
    ],
  }
  const receipt = await page.request.put(endpoint + '/event/grocery', {
    headers,
    data: { body: event, expected_revision: 0 },
  })
  expect(receipt.ok()).toBe(true)
  await page.getByRole('button', { name: 'Kitchen', exact: true }).click()
  await expect(page.getByText('Available now')).toBeVisible()
  await page.locator('summary').filter({ hasText: 'Pork loin' }).click()
  await page.getByRole('button', { name: /History & adjust/ }).click()
  await page.getByLabel('Note for Pork loin').fill('Keep frozen')
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.getByText('Keep frozen')).toBeVisible()
  await page.getByLabel(/Add or remove/).fill('-0.5')
  await page.getByLabel('Reason').fill('Family dinner')
  await page.getByRole('button', { name: 'Adjust', exact: true }).click()
  await expect(page.getByText('Family dinner', { exact: true })).toBeVisible()
  await expect(page.locator('summary').filter({ hasText: '0.5 lb' })).toBeVisible()
  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  await expect(page.locator('summary').filter({ hasText: '1 lb' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByText('No balances reported yet.')).toBeVisible()
  await expect(page.getByText('Keep frozen')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('household dishes and USDA gram amounts go into the personal diary', { tag: '@mobile' }, async ({ page }) => {
  const headers = await register(page, 'logger')
  const { owner_id } = (await (await page.request.get('/api/v1/planning', { headers })).json()).data
  const recipe = await page.request.put(`/api/v1/planning/${owner_id}/recipe/feijao`, {
    headers,
    data: {
      expected_revision: 0,
      body: {
        name: 'Feijão tropeiro',
        servings: 4,
        ingredients: [{ name: 'Beans', quantity: 500, unit: 'g' }],
        instructions: 'Cook the beans.',
      },
    },
  })
  expect(recipe.ok()).toBe(true)
  let external = 0
  page.on('request', (request) => {
    if (request.url().includes('/food/search')) external++
  })
  await page.goto('/food/log?meal=lunch')
  await page.getByRole('button', { name: 'Meals', exact: true }).click()
  await page.getByPlaceholder('Search your meals…').fill('feijao')
  await page.getByText('Feijão tropeiro').click()
  const review = page.getByRole('button', { name: 'Review serving' })
  await expect(review).toBeDisabled()
  for (const [key, n] of Object.entries({ Calories: 400, Protein: 18, Carbs: 60, Fat: 9, Fiber: 0 }))
    await page.getByLabel(new RegExp(key + ' \\(')).fill(String(n))
  await review.click()
  await page.getByLabel('Servings', { exact: true }).fill('1.5')
  await page.getByRole('button', { name: 'Log Food', exact: true }).click()
  await page.waitForURL('/food')
  await page.goto('/food/log?meal=snacks')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: 'USDA foods', exact: true }).click()
  await page.getByPlaceholder('Search USDA foods…').fill('banana raw')
  await page.getByText('Bananas, raw', { exact: true }).click()
  await page.getByLabel('Weight (g)', { exact: true }).fill('25')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Log Food', exact: true }).click()
  await page.waitForURL('/food')
  expect(external).toBe(0)
  const logs = (await (await page.request.get('/api/v1/food', { headers })).json()).data
  expect(logs).toHaveLength(2)
  expect(logs).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'Feijão tropeiro', meal: 'lunch', calories: 600, protein: 27 }),
      expect.objectContaining({ name: 'Bananas, raw', meal: 'snacks', calories: 22.3, servings: 0.25 }),
    ]),
  )
})

test(
  'USDA matches calculate a serving from measured and counted ingredients',
  { tag: '@mobile' },
  async ({ page }) => {
    const headers = await register(page, 'match')
    const { owner_id } = (await (await page.request.get('/api/v1/planning', { headers })).json()).data
    const url = `/api/v1/planning/${owner_id}/recipe/fruit`
    const ingredients = [
      { name: 'Banana', quantity: 0.1, unit: 'kg' },
      { name: 'Small banana', quantity: 2, unit: 'each' },
    ]
    const body = { name: 'Fruit bowl', ingredients, servings: 2, instructions: 'Slice the fruit.' }
    expect((await page.request.put(url, { headers, data: { body, expected_revision: 0 } })).ok()).toBe(true)
    await page.getByRole('button', { name: 'Recipes', exact: true }).click()
    await page.getByText('Fruit bowl', { exact: true }).click()
    for (const ingredient of ingredients) {
      await page.getByRole('button', { name: 'Match ' + ingredient.name + ' to USDA', exact: true }).click()
      await page.getByLabel('Search USDA foods').fill('banana raw')
      await page.getByText('Bananas, raw', { exact: true }).click()
      const use = page.getByRole('button', { name: 'Use this food' })
      if (ingredient.unit === 'each') {
        await expect(use).toBeDisabled()
        await page.getByRole('button', { name: /medium .*118 g/ }).click()
        await expect(page.getByLabel('Grams per item')).toHaveValue('118')
        await page.getByLabel('Grams per item').fill('50')
      } else await expect(page.getByLabel('Grams per kg')).toHaveCount(0)
      await use.click()
    }
    await page.getByRole('button', { name: 'Save matches' }).click()
    await expect(page.getByText(/Per serving · 89 kcal/)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const result = (await (await page.request.get(url, { headers })).json()).data
    expect(result.body).toMatchObject(body)
    expect(result.nutrition_per_serving).toMatchObject({ calories: 89, protein: 1.09, fiber: 2.6 })
    expect(result.revision).toBe(2)
    await page.goto('/food/log?meal=breakfast')
    await page.getByRole('button', { name: 'Meals', exact: true }).click()
    await page.getByText('Fruit bowl', { exact: true }).click()
    await page.getByLabel('Servings', { exact: true }).fill('2')
    await page.getByRole('button', { name: 'Log Food', exact: true }).click()
    await page.waitForURL('/food')
    const logs = (await (await page.request.get('/api/v1/food', { headers })).json()).data
    expect(logs).toMatchObject([{ name: 'Fruit bowl', calories: 178, protein: 2.2, servings: 2 }])
  },
)
