import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { MealOption } from './MealOption'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const dish = { name: 'Pork loin', origin: 'Recipe', serving: '1 serving' }
const nutrition = { calories: 270, protein: 25, carbs: 0, fat: 15, fiber: 0 }
it('selects an existing meal with its per-serving nutrition', () => {
  const select = jest.fn()
  render(<MealOption choice={{ ...dish, nutrition }} onSelect={select} />)
  fireEvent.press(screen.getByText(dish.name))
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ ...nutrition, name: dish.name, source: 'meal' }))
})
it('waits for missing values before letting the user review their portion', () => {
  const select = jest.fn()
  render(<MealOption choice={dish} onSelect={select} />)
  fireEvent.press(screen.getByText(dish.name))
  expect(select).not.toHaveBeenCalled()
  for (const [field, value] of Object.entries(nutrition)) {
    fireEvent.changeText(screen.getByLabelText(new RegExp(field + ' ', 'i')), String(value))
  }
  fireEvent.press(screen.getByText('Review serving'))
  expect(select).toHaveBeenCalledWith(expect.objectContaining(nutrition))
})
