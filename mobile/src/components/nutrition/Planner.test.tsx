import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { todayStr, weekOf, type Plan } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import MealPlan from '../../../app/(tabs)/nutrition/plan'
import { RecipeIngredients } from './RecipeIngredients'

jest.mock('expo-router', () => ({ router: { back: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'View',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const api = client.planningAPI
const monday = weekOf(todayStr())
beforeEach(() => {
  jest.spyOn(api,'review').mockResolvedValue({notes:[],pending:[],expired:[],use_first:[]})
  jest.spyOn(api,'events').mockResolvedValue({records:[],next_offset:null})
  jest.spyOn(api, 'household').mockResolvedValue({ owner_id: 7, is_owner: true, guests: 0 })
  jest.spyOn(api, 'week').mockResolvedValue({ body: null, revision: 0 })
  jest.spyOn(api, 'save').mockImplementation(async (_, body, revision) => ({ body, revision: revision + 1 }))
})
afterEach(() => jest.restoreAllMocks())

it('hides Household and keeps shopping, prep and kitchen available before a week exists', async () => {
  const list = jest.spyOn(api, 'list').mockResolvedValue([])
  list.mockResolvedValueOnce([{ name: 'Rice', quantity: 2, unit: 'kg', location: 'pantry', as_of: monday, notes: '' }])
  const issue = jest.spyOn(api, 'issue').mockResolvedValue('test-only')
  render(<MealPlan />)
  await screen.findByText('No meals planned this week')
  fireEvent.press(screen.getByText('Shopping'))
  expect(screen.getByText('No shopping planned this week')).toBeTruthy()
  fireEvent.press(screen.getByText('Prep'))
  expect(screen.getByText('No prep tasks this week')).toBeTruthy()
  fireEvent.press(screen.getByText('Kitchen'))
  expect(await screen.findByText('Rice')).toBeTruthy()
  expect(list.mock.calls).toEqual([[7, 'stock'], [7, 'recipe'], [7, 'cooking'], [7, 'product']])
  expect(screen.queryByRole('tab', { name: 'Household' })).toBeNull()
  expect(screen.queryByText('New writer key')).toBeNull()
  expect(issue).not.toHaveBeenCalled()
  expect(api.save).not.toHaveBeenCalled()
})

it('shows only the selected desktop planner section for a saved week', async () => {
  jest.spyOn(api,'list').mockResolvedValue([])
  jest.mocked(api.week).mockResolvedValue({
    revision: 4,
    body: {
      monday, cook: 'Lee', notes: '',
      meals: [{ day: monday, dish: 'Soup', slot: 'lunch', source: 'cook', diners: ['Lee'] }],
      shopping: [{ name: 'Kale', quantity: 1, unit: 'bag', trip: monday, section: 'Produce', purchased: true }],
      prep: [{ day: monday, task: 'Rinse kale', time: '10:00', done: false }],
    },
  })
  render(<MealPlan />)
  await screen.findByLabelText(/lunch Soup cook Lee/)
  expect(screen.queryByText('Everyone')).toBeNull()
  expect(screen.queryByText('Lee')).toBeNull()
  expect(screen.queryByText('Soup')).toBeNull()
  expect(screen.queryByText('Open')).toBeNull()
  expect(screen.queryByText('Week description')).toBeNull()
  expect(screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel))
    .toEqual(['Menu', 'Shopping', 'Prep', 'Kitchen', 'Recipes'])
  expect(screen.getByRole('tab', { selected: true, name: 'Menu' })).toBeTruthy()
  expect(screen.queryByText('Shopping list')).toBeNull()
  expect(screen.queryByText('Prep schedule')).toBeNull()

  fireEvent.press(screen.getByRole('tab', { name: 'Shopping' }))
  expect(screen.getByRole('tab', { selected: true, name: 'Shopping' })).toBeTruthy()
  expect(screen.getByRole('checkbox', { checked: true })).toBeTruthy()
  expect(screen.queryByText('Soup')).toBeNull()
  expect(screen.queryByText('Prep schedule')).toBeNull()

  fireEvent.press(screen.getByRole('tab', { name: 'Prep' }))
  expect(screen.getByText(/Rinse kale/)).toBeTruthy()
  expect(screen.queryByText('Shopping list')).toBeNull()
  fireEvent.press(screen.getByLabelText('Reload plan'))
  await screen.findByText(/Rinse kale/)
  expect(screen.getByRole('tab', { selected: true, name: 'Prep' })).toBeTruthy()
  fireEvent.press(screen.getByRole('tab', { name: 'Menu' }))
  expect(screen.getByLabelText(/lunch Soup cook Lee/)).toBeTruthy()
  expect(api.save).not.toHaveBeenCalled()
})

it.each([false, true])('adds a meal using the loaded revision, existing week = %s', async (existing) => {
  const week: Plan = {
    monday, cook: 'Lee', notes: 'Keep', meals: [
      { day: monday, dish: 'Soup', slot: 'lunch', source: 'cook', diners: ['Lee'] },
    ],
    prep: [{ day: monday, task: 'Wash', time: '10:00', done: true }],
    shopping: [{ name: 'Kale', quantity: 1, unit: 'bag', trip: monday, section: 'Produce', purchased: true }],
  }
  if (existing) jest.mocked(api.week).mockResolvedValue({ body: week, revision: 5 })
  render(<MealPlan />)
  fireEvent.press(await screen.findByText('Add a meal'))
  if (!existing) fireEvent.changeText(screen.getByLabelText('Cook this week'), 'Lee')
  fireEvent.changeText(screen.getByLabelText('Dish'), 'Rice')
  fireEvent.changeText(screen.getByLabelText('Diners'), 'Lee, Sam')
  fireEvent.press(screen.getByText('Save meal'))
  expect(await screen.findByLabelText(/dinner Rice cook Lee, Sam/)).toBeTruthy()
  const meal = { day: todayStr(), dish: 'Rice', slot: 'dinner', source: 'cook', diners: ['Lee', 'Sam'] }
  expect(api.save).toHaveBeenCalledWith(7, existing
    ? { ...week, meals: [...week.meals, meal] }
    : { monday, cook: 'Lee', meals: [meal], notes: '', shopping: [], prep: [] }, existing ? 5 : 0)
})

it('checks the original grocery from a sorted trip and updates only that trip’s count', async () => {
  const milk = { name: 'Milk', quantity: 1, unit: 'L', trip: '2026-12-14', section: 'Dairy', purchased: false }
  const shopping = [
    { ...milk, trip: '2026-12-16' },
    { ...milk, name: 'Kale', section: 'Produce', unit: 'bag', purchased: true },
    milk,
  ]
  const week: Plan = { monday, cook: 'Lee', notes: 'Trip test', meals: [], shopping, prep: [] }
  jest.mocked(api.week).mockResolvedValue({ body: week, revision: 4 })
  render(<MealPlan />)
  const description = await screen.findByRole('button', { name: 'Week description', expanded: false })
  expect(screen.queryByText('Trip test')).toBeNull()
  fireEvent.press(description)
  expect(screen.getByText('Trip test')).toBeTruthy()
  fireEvent.press(description)
  expect(screen.queryByText('Trip test')).toBeNull()
  fireEvent.press(screen.getByRole('tab', { name: 'Shopping' }))
  expect(screen.getAllByRole('header').map((h) => h.props.children)).toEqual([
    'Mon, Dec 14', 'Dairy', 'Produce', 'Wed, Dec 16', 'Dairy',
  ])
  expect(screen.getByText('1 of 2 bought')).toBeTruthy()
  fireEvent.press(screen.getAllByRole('checkbox', { name: 'Milk, 1 L' })[0])
  expect(await screen.findByText('2 of 2 bought')).toBeTruthy()
  expect(screen.getByText('0 of 1 bought')).toBeTruthy()
  expect(api.save).toHaveBeenCalledWith(7, {
    ...week, shopping: [shopping[0], shopping[1], { ...milk, purchased: true }],
  }, 4)
})

it('links a saved recipe and keeps the calculated serving outside the editable meal', async () => {
  const nutrition = { calories: 100, protein: 3, carbs: 20, fat: 1, fiber: 2 }
  jest.spyOn(api, 'list').mockResolvedValue([{
    key: 'porridge', name: 'Porridge', servings: 2, ingredients: [], instructions: '', nutrition_per_serving: nutrition,
  }])
  jest.mocked(api.save).mockImplementation(async (_, body) => ({ body, revision: 1, meal_nutrition: { 0: nutrition } }))
  render(<MealPlan />)
  fireEvent.press(await screen.findByText('Add a meal'))
  fireEvent.press(screen.getByText('Choose a saved recipe'))
  fireEvent.press(await screen.findByText('Porridge'))
  expect(screen.getByLabelText('Dish').props.value).toBe('Porridge')
  fireEvent.changeText(screen.getByLabelText('Cook this week'), 'A')
  fireEvent.changeText(screen.getByLabelText('Diners'), 'A, B')
  fireEvent.press(screen.getByText('Save meal'))
  const marker = await screen.findByLabelText(/dinner Porridge cook A, B/)
  expect(screen.queryByText('Log to my diary')).toBeNull()
  fireEvent.press(marker)
  expect(screen.getByText('Log to my diary')).toBeTruthy()
  expect(screen.getByText(/A · Day total/)).toBeTruthy()
  expect(screen.getByText(/B · Day total/)).toBeTruthy()
  expect(screen.getByText(/Per serving · 100 kcal/)).toBeTruthy()
  const saved = jest.mocked(api.save).mock.calls[0][1].meals[0]
  expect(saved.recipe_key).toBe('porridge')
  expect(saved.nutrition).toBeUndefined()
})

it('shows product-specific sizes and the measured balance in Kitchen', async () => {
  const nutrition = { calories: 120, protein: 9, carbs: 20, fat: 1, fiber: 5 }
  jest.spyOn(api, 'list').mockResolvedValueOnce([{
    name: 'Beans', quantity: 2, unit: 'can', product_key: 'beans', location: 'pantry', as_of: monday, notes: '',
    standard_amount: { quantity: 800, unit: 'g' },
  }]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{
    key: 'beans', name: 'Beans', quantity: 100, unit: 'g', nutrition,
    unit_sizes: [{ name: 'can', quantity: 400, unit: 'g' }, { name: 'large can', quantity: 800, unit: 'g' }],
  }])
  render(<MealPlan />)
  await screen.findByText('No meals planned this week')
  fireEvent.press(screen.getByRole('tab', { name: 'Kitchen' }))
  expect(await screen.findByText('2 cans')).toBeTruthy()
  expect(screen.getByText('800 g')).toBeTruthy()
  fireEvent.press(screen.getByText('Beans'))
  expect(screen.getByText('2 cans · pantry')).toBeTruthy()
  expect(screen.getByText('1 can = 400 g')).toBeTruthy()
  expect(screen.getByText('1 large can = 800 g')).toBeTruthy()
})

it('expands directions and ingredients with the measured yield and optional photo', async () => {
  const instructions = 'Rinse.\nSimmer.\n\nRest for 10 minutes.'
  jest.spyOn(api, 'list').mockResolvedValueOnce([]).mockResolvedValueOnce([{
    key: 'rice', name: 'Simple rice', servings: 4, instructions,
    ingredients: [{ name: 'Rice', quantity: 250, unit: 'g' }],
    yield_amount: { quantity: 650, unit: 'g' }, image_url: 'https://example.org/rice.jpg',
  }]).mockResolvedValue([])
  render(<MealPlan />)
  await screen.findByText('No meals planned this week')
  fireEvent.press(screen.getByRole('tab', { name: 'Recipes' }))
  const toggle = await screen.findByRole('button', { name: /Simple rice/ })
  expect(screen.getByText('4 servings · 650 g total · 162.5 g per serving')).toBeTruthy()
  expect(screen.queryByText('Directions')).toBeNull()
  fireEvent.press(toggle)
  expect(screen.getByText('250 g')).toBeTruthy()
  expect(screen.getByText(/Rinse/).props.children).toBe(instructions)
  expect(screen.getByLabelText('Simple rice').props.source.uri).toBe('https://example.org/rice.jpg')
  fireEvent.press(toggle)
  expect(screen.queryByText('Directions')).toBeNull()
})

it('matches a recipe to a USDA portion after confirmation and sends the original ingredient quantity', async () => {
  const ingredient = { name: 'Banana', quantity: 2, unit: 'each' }
  const recipe = { key: 'fruit', revision: 1, name: 'Fruit bowl', ingredients: [ingredient], instructions: 'Slice', servings: 2 }
  const onSaved = jest.fn()
  const save = jest.spyOn(api, 'linkRecipe').mockResolvedValue({ ...recipe, revision: 2, nutrition_per_serving: undefined })
  render(<RecipeIngredients recipe={recipe} owner={7} products={[]} onSaved={onSaved} />)
  fireEvent.press(screen.getByLabelText('Match Banana to USDA'))
  fireEvent.press(await screen.findByText('Bananas, raw'))
  expect(save).not.toHaveBeenCalled()
  fireEvent.press(await screen.findByText(/medium .*118 g/))
  fireEvent.press(screen.getByText('Use this food'))
  expect(save).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText('Save matches'))
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  expect(save).toHaveBeenCalledWith(7, recipe,
    [{ ...ingredient, product_key: 'usda-sr-173944-118g-each' }],
    [expect.objectContaining({ unit: 'each', quantity: 1, name: 'Bananas, raw' })])
})
