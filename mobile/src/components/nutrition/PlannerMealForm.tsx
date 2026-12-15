import { useState } from 'react'
import { View } from 'react-native'
import { format } from 'date-fns'
import { dayToLocalDate, nutritionSummary, todayStr, type PlannedMeal, type useMealPlan } from '@lyftr/shared'
import { AppText, Button, Card, Field, Toggle } from '../ui'
import { PlannerChoices } from './PlannerChoices'

const slots = ['breakfast', 'lunch', 'dinner'] as const
const sources = ['cook', 'leftovers', 'freezer', 'assembly', 'out', 'provided', 'skip'] as const
const nutrients = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const
const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1)

interface Props {
  state: ReturnType<typeof useMealPlan>
  days: string[]
}

export function PlannerMealForm({ state, days }: Props) {
  const { plan, monday, busy, save } = state
  const [adding, setAdding] = useState(false)
  const [cook, setCook] = useState('')
  const [recipeKey, setRecipeKey] = useState('')
  const recipe = state.recipes?.find((r) => r.key === recipeKey)
  const [dish, setDish] = useState('')
  const [names, setNames] = useState('')
  const [day, setDay] = useState(() => days.includes(todayStr()) ? todayStr() : monday)
  const [slot, setSlot] = useState<PlannedMeal['slot']>('dinner')
  const [source, setSource] = useState<PlannedMeal['source']>('cook')
  const [include, setInclude] = useState(false)
  const [values, setValues] = useState({ calories: '', protein: '', carbs: '', fat: '', fiber: '' })
  if (!adding) return <Button title="Add a meal" disabled={busy} onPress={() => setAdding(true)} />

  const diners = names.split(',').map((s) => s.trim()).filter(Boolean)
  const unique = new Set(diners.map((s) => s.toLowerCase()))
  const conflict = plan?.meals.some((m) =>
    m.day === day && m.slot === slot && m.diners.some((d) => unique.has(d.trim().toLowerCase()))
  )
  const invalid = !dish.trim() || (!plan && !cook.trim()) || !diners.length ||
    diners.length !== unique.size || diners.length > 20 || diners.some((d) => d.length > 160) || conflict ||
    (include && nutrients.some((key) => !/^\d+(?:[.,]\d+)?$/.test(values[key])))

  async function submit() {
    if (invalid) return
    const meal: PlannedMeal = { day, slot, source, dish: dish.trim(), diners }
    if (recipe && source!=='skip') meal.recipe_key = recipe.key
    if (include && source!=='skip') {
      const number = (key: typeof nutrients[number]) => Number(values[key].replace(',', '.'))
      meal.nutrition = {
        calories: number('calories'), protein: number('protein'), carbs: number('carbs'),
        fat: number('fat'), fiber: number('fiber'),
      }
    }
    const week = plan ?? { monday, cook: cook.trim(), meals: [], shopping: [], prep: [], notes: '' }
    await save({ ...week, meals: [...week.meals, meal] })
  }

  return (
    <Card className="gap-3">
      <AppText variant="heading">Add a meal</AppText>
      {!plan && (
        <Field label="Cook this week" accessibilityLabel="Cook this week" maxLength={160}
          value={cook} onChangeText={setCook} editable={!busy} />
      )}
      {!state.recipes ? (
        <Button title="Choose a saved recipe" variant="secondary" onPress={state.loadRecipes} disabled={busy} />
      ) : !state.recipes.length ? <AppText variant="caption">No saved recipes yet.</AppText> : (
        <PlannerChoices options={['', ...state.recipes.map((r) => r.key)]} value={recipeKey} disabled={busy}
          label={(key) => state.recipes?.find((r) => r.key === key)?.name ?? 'No recipe'}
          onChange={(key) => {
            setRecipeKey(key)
            const selected = state.recipes?.find((r) => r.key === key)
            if (selected) setDish(selected.name)
          }} />
      )}
      {recipe && !include && (
        <AppText variant="caption">{recipe.nutrition_per_serving
          ? 'Per serving · ' + nutritionSummary(recipe.nutrition_per_serving)
          : 'Recipe nutrition unavailable.'}</AppText>
      )}
      <Field label="Dish" accessibilityLabel="Dish" maxLength={160} value={dish} onChangeText={setDish} editable={!busy} />
      <Field label="Diners, separated by commas" accessibilityLabel="Diners" value={names}
        editable={!busy} onChangeText={setNames} error={
          conflict ? 'A diner already has a meal in this slot.' :
          unique.size !== diners.length ? 'Enter each diner once.' :
          diners.length > 20 || diners.some((d) => d.length > 160) ? 'Use up to 20 names of 160 characters each.' : null
        } />
      <AppText variant="label">Day</AppText>
      <PlannerChoices options={days} value={day} onChange={setDay} disabled={busy}
        label={(d) => format(dayToLocalDate(d), 'EEE d')} />
      <AppText variant="label">Meal</AppText>
      <PlannerChoices options={slots} value={slot} onChange={setSlot} label={capitalize} disabled={busy} />
      <AppText variant="label">Source</AppText>
      <PlannerChoices options={sources} value={source} onChange={setSource} label={capitalize} disabled={busy} />
      <View className="flex-row items-center gap-2">
        <AppText className="flex-1">{recipe ? 'Override recipe nutrition' : 'Nutrition per serving'}</AppText>
        <Toggle accessibilityLabel="Nutrition per serving" value={include} onValueChange={setInclude} disabled={busy} />
      </View>
      {include && nutrients.map((key) => (
        <Field key={key} label={capitalize(key) + (key === 'calories' ? ' (kcal)' : ' (g)')}
          accessibilityLabel={capitalize(key)} keyboardType="decimal-pad" maxLength={12} editable={!busy}
          value={values[key]} onChangeText={(value) => setValues({ ...values, [key]: value })} />
      ))}
      <Button title="Save meal" disabled={busy || invalid} onPress={submit} />
      <Button title="Cancel" variant="ghost" disabled={busy} onPress={() => setAdding(false)} />
    </Card>
  )
}
