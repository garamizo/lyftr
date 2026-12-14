import { ScrollView, View, Pressable } from 'react-native'
import { router } from 'expo-router'
import { addDays, format } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { dayToLocalDate, useMealPlan } from '@lyftr/shared'
import { AppText, Button, Card, IconButton, PageHeader, Screen } from '../../../src/components/ui'
import { client } from '../../../src/lib/lyftr'

const display = (day: string) => format(dayToLocalDate(day), 'EEE, MMM d')

export default function MealPlan() {
  const { plan, monday, busy, error, record, move, reload, toggle, log, wasLogged } = useMealPlan(client)
  const start = dayToLocalDate(monday)
  return (
    <Screen>
      <ScrollView contentContainerClassName="gap-4 pt-4 pb-12">
        <PageHeader
          title="Meal planner"
          subtitle={plan ? `Cook · ${plan.cook}` : 'Household menu'}
          action={<Button title="Diary" variant="ghost" onPress={() => router.back()} />}
        />
        <View className="flex-row justify-between items-center">
          <IconButton label="Previous week" icon={ChevronLeft} disabled={busy} onPress={() => move(-1)} />
          <AppText variant="subheading">
            {format(start, 'MMM d')} – {format(addDays(start, 6), 'MMM d, yyyy')}
          </AppText>
          <IconButton label="Next week" icon={ChevronRight} disabled={busy} onPress={() => move(1)} />
        </View>
        {error ? <AppText color="error">{error}</AppText> : null}
        {!record && !error && <AppText>Loading plan…</AppText>}
        {record && !plan && (
          <Card>
            <AppText>Save a menu with your meal planner or add a meal in Ritmo on the web.</AppText>
          </Card>
        )}
        {plan && (
          <>
            {plan.notes ? <AppText>{plan.notes}</AppText> : null}
            {Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd')).map((day) => {
              const meals = plan.meals.filter((m) => m.day === day)
              if (!meals.length) return null
              return (
                <Card key={day} className="gap-3">
                  <AppText variant="heading">{display(day)}</AppText>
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
            <Card className="gap-2">
              <AppText variant="heading">Shopping list</AppText>
              {!plan.shopping.length && <AppText color="muted">No shopping planned.</AppText>}
              {plan.shopping.map((p, i) => (
                <Pressable
                  key={i}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: p.purchased }}
                  className="py-2"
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
            <Card className="gap-2">
              <AppText variant="heading">Prep schedule</AppText>
              {!plan.prep.length && <AppText color="muted">No prep tasks planned.</AppText>}
              {plan.prep.map((p, i) => (
                <Pressable
                  key={i}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: p.done }}
                  className="py-2"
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
          </>
        )}
        <Button title="Reload plan" variant="secondary" disabled={busy} onPress={reload} />
      </ScrollView>
    </Screen>
  )
}
