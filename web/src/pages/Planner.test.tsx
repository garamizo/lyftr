import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { todayStr, weekOf, type Plan } from '@lyftr/shared'
import { planningAPI } from '../services/api'
import Planner from './Planner'

beforeEach(() => vi.clearAllMocks())
vi.mock('../services/api', () => ({
  planningAPI: {
    review: vi.fn().mockResolvedValue({ notes: [], expired: [], pending: [], use_first: [] }),
    events: vi.fn().mockResolvedValue({ records: [], next_offset: null }),
    household: vi.fn(),
    week: vi.fn(),
    save: vi.fn(),
    list: vi.fn(),
  },
  foodAPI: {},
}))

it('shows trips and departments in order and unchecks the right grocery', async () => {
  const pear = { name: 'Pear', quantity: 1, unit: 'each', trip: '2026-12-14', section: 'Produce', purchased: true }
  const shopping = [{ ...pear, trip: '2026-12-16' }, pear, { ...pear, name: 'Roll', section: 'Bakery' }]
  const week: Plan = { monday: weekOf(todayStr()), cook: 'Lee', notes: 'Trip test', meals: [], shopping, prep: [] }
  vi.mocked(planningAPI.household).mockResolvedValue({ owner_id: 7, is_owner: true, guests: 0 })
  vi.mocked(planningAPI.week).mockResolvedValue({ body: week, revision: 4 })
  vi.mocked(planningAPI.save).mockImplementation(async (_, body, revision) => ({ body, revision: revision + 1 }))
  render(
    <MemoryRouter>
      <Planner />
    </MemoryRouter>,
  )
  const description = await screen.findByText('Week description')
  expect(description.closest('details')?.open).toBe(false)
  expect(
    screen.getByText('Add a meal').compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  fireEvent.click(description)
  expect(description.closest('details')?.open).toBe(true)
  expect(screen.getByText('Trip test')).toBeTruthy()
  fireEvent.click(description)
  expect(description.closest('details')?.open).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Shopping' }))
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Mon, Dec 14',
    'Wed, Dec 16',
  ])
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
    'Bakery',
    'Produce',
    'Produce',
  ])
  fireEvent.click(screen.getAllByRole('checkbox', { name: /Pear/ })[0])
  expect(await screen.findByText('1 of 2 bought')).toBeTruthy()
  expect(screen.getByText('1 of 1 bought')).toBeTruthy()
  expect(planningAPI.save).toHaveBeenCalledWith(
    7,
    {
      ...week,
      shopping: [shopping[0], { ...pear, purchased: false }, shopping[2]],
    },
    4,
  )
})

it('shows the product label and recipe serving separately from inventory balances', async () => {
  const nutrition = { calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 2 }
  const ingredient = { product_key: 'oats', quantity: 80, unit: 'g', name: 'Oats' }
  vi.mocked(planningAPI.household).mockResolvedValue({ owner_id: 7, is_owner: true, guests: 0 })
  vi.mocked(planningAPI.week).mockResolvedValue({ body: null, revision: 0 })
  vi.mocked(planningAPI.list)
    .mockResolvedValueOnce([
      {
        ...ingredient,
        quantity: 2,
        unit: 'bag',
        standard_amount: { quantity: 500, unit: 'g' },
        location: 'pantry',
        notes: '',
        as_of: '2026-12-14',
      },
    ])
    .mockResolvedValueOnce([
      {
        key: 'bowl',
        name: 'Bowl',
        servings: 2,
        instructions: 'Simmer.\nRest.',
        ingredients: [ingredient],
        nutrition_per_serving: nutrition,
        image_url: 'https://example.org/bowl.jpg',
        yield_amount: { quantity: 325, unit: 'g' },
      },
    ])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        key: 'oats',
        name: 'Rolled oats',
        quantity: 40,
        unit: 'g',
        nutrition,
        unit_sizes: [{ name: 'bag', quantity: 250, unit: 'g' }],
      },
    ])
  render(
    <MemoryRouter>
      <Planner />
    </MemoryRouter>,
  )
  await screen.findByText(/Start with a dish/)
  fireEvent.click(screen.getByRole('button', { name: 'Kitchen' }))
  expect(await screen.findByText('Rolled oats · 40 g')).toBeTruthy()
  expect(screen.getByText('1 bag = 250 g')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Household' })).toBeNull()
  expect(screen.getByText('2 bags').nextElementSibling?.textContent).toBe('500 g')
  fireEvent.click(screen.getByRole('button', { name: 'Recipes' }))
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

it('shows both diners, eating out, daily targets and the selected dish', async () => {
  const day = weekOf(todayStr())
  const n = { calories: 400, protein: 15, fat: 9, carbs: 30, fiber: 7 }
  vi.mocked(planningAPI.household).mockResolvedValue({ owner_id: 7, is_owner: true, guests: 1 })
  vi.mocked(planningAPI.week).mockResolvedValue({
    revision: 1,
    body: {
      monday: day,
      cook: 'Lee',
      notes: '',
      targets: { Lee: { ...n, calories: 1850 } },
      shopping: [],
      prep: [],
      meals: [
        { day, dish: 'Curry', slot: 'lunch', source: 'cook', diners: ['Lee'], nutrition: n },
        { day, dish: 'Cafe', slot: 'lunch', source: 'out', diners: ['Sam'] },
      ],
    },
  })
  render(
    <MemoryRouter>
      <Planner />
    </MemoryRouter>,
  )
  const choose = await screen.findByRole('button', { name: /lunch Cafe out Sam/ })
  fireEvent.click(choose)
  expect(screen.getByText('Sam · out')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^(Everyone|Lee|Sam)$/ })).toBeNull()
  expect(screen.queryByText('Week description')).toBeNull()
  expect(screen.queryByText('Open')).toBeNull()
  expect(screen.queryByText('Curry')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /lunch Curry cook Lee/ }))
  expect(screen.getByRole('button', { name: /lunch Cafe out Sam/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Log to my diary' })).toBeTruthy()
  expect(screen.getByText(/400 \/ 1850 kcal/)).toBeTruthy()
  expect(planningAPI.save).not.toHaveBeenCalled()
})
