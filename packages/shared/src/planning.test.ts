import { createPlanningAPI, planEntry, weekOf, type PlannedMeal } from './planning'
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
  expect(get).toHaveBeenLastCalledWith('/planning/3/stock', { params: { offset: 1, limit: 100 } })
})
