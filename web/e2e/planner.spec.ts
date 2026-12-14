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
      await expect(page.getByText('Rice and beans', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Household', exact: true }).click()
      await page.getByText('Create one-use invite', { exact: false }).click()
      const key = page.getByLabel(/Copy now/)
      await expect(key).toBeVisible()
      await guest.getByRole('button', { name: 'Household', exact: true }).click()
      await guest.getByLabel('Invitation code').fill(await key.inputValue())
      guest.once('dialog', (d) => d.accept())
      await guest.getByText('Join household').click()
      await expect(guest.getByText('Shared with you')).toBeVisible()
      await guest.getByRole('button', { name: 'Menu', exact: true }).click()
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
