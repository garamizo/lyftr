import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { todayStr, weekOf, type Plan } from '@lyftr/shared'
import { planningAPI } from '../services/api'
import Planner from './Planner'

vi.mock('../services/api', () => ({
  planningAPI: { household: vi.fn(), week: vi.fn(), save: vi.fn(), list: vi.fn() },
  foodAPI: {},
}))

it('shows trips and departments in order and unchecks the right grocery', async () => {
  const pear = { name: 'Pear', quantity: 1, unit: 'each', trip: '2026-12-14', section: 'Produce', purchased: true }
  const shopping = [
    { ...pear, trip: '2026-12-16' },
    pear,
    { ...pear, name: 'Roll', section: 'Bakery' },
  ]
  const week: Plan = { monday: weekOf(todayStr()), cook: 'Lee', notes: 'Trip test', meals: [], shopping, prep: [] }
  vi.mocked(planningAPI.household).mockResolvedValue({ owner_id: 7, is_owner: true, guests: 0 })
  vi.mocked(planningAPI.week).mockResolvedValue({ body: week, revision: 4 })
  vi.mocked(planningAPI.save).mockImplementation(async (_, body, revision) => ({ body, revision: revision + 1 }))
  render(<MemoryRouter><Planner /></MemoryRouter>)
  await screen.findByText('Trip test')
  fireEvent.click(screen.getByRole('button', { name: 'Shopping' }))
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Mon, Dec 14', 'Wed, Dec 16'])
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Bakery', 'Produce', 'Produce'])
  fireEvent.click(screen.getAllByRole('checkbox', { name: /Pear/ })[0])
  expect(await screen.findByText('1 of 2 bought')).toBeTruthy()
  expect(screen.getByText('1 of 1 bought')).toBeTruthy()
  expect(planningAPI.save).toHaveBeenCalledWith(7, {
    ...week, shopping: [shopping[0], { ...pear, purchased: false }, shopping[2]],
  }, 4)
})

it('shows the product label and recipe serving separately from inventory balances', async () => {
  const nutrition = { calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 2 }
  const ingredient = { product_key: 'oats', quantity: 80, unit: 'g', name: 'Oats' }
  vi.mocked(planningAPI.household).mockResolvedValue({ owner_id: 7, is_owner: true, guests: 0 })
  vi.mocked(planningAPI.week).mockResolvedValue({ body: null, revision: 0 })
  vi.mocked(planningAPI.list)
    .mockResolvedValueOnce([{ ...ingredient, quantity: 2, unit: 'bag', standard_amount: { quantity: 500, unit: 'g' }, location: 'pantry', notes: '', as_of: '2026-12-14' }])
    .mockResolvedValueOnce([{
      key: 'bowl', name: 'Bowl', servings: 2, instructions: 'Simmer.\nRest.', ingredients: [ingredient],
      nutrition_per_serving: nutrition, image_url: 'https://example.org/bowl.jpg', yield_amount: { quantity: 325, unit: 'g' },
    }])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ key: 'oats', name: 'Rolled oats', quantity: 40, unit: 'g', nutrition, unit_sizes: [{ name: 'bag', quantity: 250, unit: 'g' }] }])
  render(<MemoryRouter><Planner /></MemoryRouter>)
  await screen.findByText(/Start with a dish/)
  fireEvent.click(screen.getByRole('button', { name: 'Kitchen' }))
  expect(await screen.findByText('Rolled oats · 40 g')).toBeTruthy()
  expect(screen.getByText('1 bag = 250 g')).toBeTruthy()
  expect(screen.getByText('Oats · 2 bags (500 g)')).toBeTruthy()
  expect(screen.getByText('2 servings · 325 g total · 162.5 g per serving')).toBeTruthy()
  expect(screen.queryByRole('img')).toBeNull()
  fireEvent.click(screen.getByText('Bowl'))
  const photo = await screen.findByRole('img', { name: 'Bowl' })
  expect(photo.getAttribute('src')).toBe('https://example.org/bowl.jpg')
  expect(screen.getByText('Oats')).toBeTruthy()
  expect(screen.getByText('80 g')).toBeTruthy()
  fireEvent.error(photo)
  expect(screen.queryByRole('img')).toBeNull()
  expect(screen.getByText(/Simmer/).textContent).toBe('Simmer.\nRest.')
  expect(screen.getByText(/Per serving · 100 kcal/)).toBeTruthy()
})
