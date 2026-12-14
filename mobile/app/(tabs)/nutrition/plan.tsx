import { useState } from 'react'
import { ScrollView, View, Pressable } from 'react-native'
import { router } from 'expo-router'
import { addDays, format } from 'date-fns'
import { ChevronLeft, ChevronRight, ListChecks, ShoppingBasket, Utensils } from 'lucide-react-native'
import { dayToLocalDate, useMealPlan } from '@lyftr/shared'
import { Alert, AppText, Button, Card, EmptyState, IconButton, PageHeader, Screen } from '../../../src/components/ui'
import { client } from '../../../src/lib/lyftr'
import { PlannerChoices } from '../../../src/components/nutrition/PlannerChoices'
import { PlannerKitchen } from '../../../src/components/nutrition/PlannerKitchen'
import { PlannerHousehold } from '../../../src/components/nutrition/PlannerHousehold'
import { PlannerMealForm } from '../../../src/components/nutrition/PlannerMealForm'

const sections = ['Menu', 'Shopping', 'Prep', 'Kitchen', 'Household'] as const
const display = (day: string) => format(dayToLocalDate(day), 'EEE, MMM d')

export default function MealPlan() {
  const [section, setSection] = useState<typeof sections[number]>('Menu')
  const state = useMealPlan(client)
  const { home, plan, monday, busy, error, record, move, reload, toggle, log, wasLogged } = state
  const start = dayToLocalDate(monday)
  const days = Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd'))
  const weekly = section !== 'Kitchen' && section !== 'Household'
  return (
    <Screen>
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4 pt-4 pb-12">
        <PageHeader
          title="Meal planner"
          subtitle={weekly && plan ? `Cook · ${plan.cook}` : 'Household menu'}
          action={<Button title="Diary" variant="ghost" onPress={() => router.back()} />}
        />
        <PlannerChoices options={sections} value={section} onChange={setSection} disabled={busy} />
        {weekly && (
          <View className="flex-row justify-between items-center">
            <IconButton label="Previous week" icon={ChevronLeft} disabled={busy} onPress={() => move(-1)} />
            <AppText variant="subheading" className="flex-1 text-center">
              {format(start, 'MMM d')} – {format(addDays(start, 6), 'MMM d, yyyy')}
            </AppText>
            <IconButton label="Next week" icon={ChevronRight} disabled={busy} onPress={() => move(1)} />
          </View>
        )}
        {error ? <Alert variant="error">{error}</Alert> : null}
        {!record && !error && <AppText>Loading plan…</AppText>}
        {home && section === 'Kitchen' && <PlannerKitchen key={home.owner_id} owner={home.owner_id} />}
        {home && section === 'Household' && <PlannerHousehold state={state} />}
        {record && section === 'Menu' && (
          <>
            {plan?.notes ? <AppText>{plan.notes}</AppText> : null}
            <PlannerMealForm key={monday + record.revision} state={state} days={days} />
            {!plan && (
              <EmptyState compact icon={Utensils} title="No meals planned this week"
                subtitle="Add a meal or check Kitchen to see what’s in stock." />
            )}
            {plan && days.map((day) => {
              const meals = plan.meals.filter((m) => m.day === day)
              return (
                <Card key={day} className="gap-3">
                  <AppText variant="heading">{display(day)}</AppText>
                  {!meals.length && <AppText color="muted">Open</AppText>}
                  {meals.map((m, i) => (
                    <View className="gap-1" key={i}>
                      <AppText variant="label" color="muted">
                        {m.slot} · {m.source}
                      </AppText>
                      <AppText variant="bodySemibold">{m.dish}</AppText>
                      <AppText color="secondary">{m.diners.join(', ')}</AppText>
                      {m.nutrition && (
                        <Button
                          variant="secondary"
                          disabled={busy || wasLogged(m)}
                          title={wasLogged(m) ? 'Logged' : `Log to my diary · ${m.nutrition.calories} kcal`}
                          onPress={() => log(m)}
                        />
                      )}
                    </View>
                  ))}
                </Card>
              )
            })}
          </>
        )}
        {record && section === 'Shopping' && (
          <Card className="gap-2">
            <AppText variant="heading">Shopping list</AppText>
            {!plan?.shopping.length && <EmptyState compact icon={ShoppingBasket} title="No shopping planned this week" />}
            {plan?.shopping.map((p, i) => (
              <Pressable
                key={i}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: p.purchased }}
                className="py-2 active:scale-95"
                disabled={busy}
                onPress={() => toggle('shopping', i)}
              >
                <AppText color="muted" variant="caption">
                  {display(p.trip)} · {p.section}
                </AppText>
                <AppText>
                  {p.purchased ? '✓' : '○'} {p.name} · {p.quantity} {p.unit}
                </AppText>
              </Pressable>
            ))}
          </Card>
        )}
        {record && section === 'Prep' && (
          <Card className="gap-2">
            <AppText variant="heading">Prep schedule</AppText>
            {!plan?.prep.length && <EmptyState compact icon={ListChecks} title="No prep tasks this week" />}
            {plan?.prep.map((p, i) => (
              <Pressable
                key={i}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: p.done }}
                className="py-2 active:scale-95"
                disabled={busy}
                onPress={() => toggle('prep', i)}
              >
                <AppText color="muted" variant="caption">
                  {display(p.day)} · {p.time}
                </AppText>
                <AppText>
                  {p.done ? '✓' : '○'} {p.task}
                </AppText>
              </Pressable>
            ))}
          </Card>
        )}
        <Button title="Reload plan" variant="secondary" disabled={busy} onPress={reload} />
      </ScrollView>
    </Screen>
  )
}
