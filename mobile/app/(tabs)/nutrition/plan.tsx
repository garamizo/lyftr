import { useRef, useState } from 'react'
import { ScrollView, View, Pressable } from 'react-native'
import { router } from 'expo-router'
import { addDays, format } from 'date-fns'
import { ChevronLeft, ChevronRight, ListChecks, RefreshCw, ShoppingBasket, Square, SquareCheck, Utensils } from 'lucide-react-native'
import { PLANNER_TABS, dayToLocalDate, groupShoppingList, weekOf,todayStr, nutritionSummary, quantityText, useMealPlan, type PlannerTab } from '@lyftr/shared'
import { Alert, AppText, Button, Card, EmptyState, IconButton, PageHeader, Screen } from '../../../src/components/ui'
import { useTheme } from '../../../src/theme/useTheme'
import { client } from '../../../src/lib/lyftr'
import { PlannerChoices } from '../../../src/components/nutrition/PlannerChoices'
import { PlannerKitchen } from '../../../src/components/nutrition/PlannerKitchen'
import { WeekGrid,Suggestions } from '../../../src/components/nutrition/PlannerFeatures'
import { PlannerHousehold } from '../../../src/components/nutrition/PlannerHousehold'
import { PlannerMealForm } from '../../../src/components/nutrition/PlannerMealForm'

const display = (day: string) => format(dayToLocalDate(day), 'EEE, MMM d')

export default function MealPlan() {
  const { colors, accent } = useTheme()
  const scroll = useRef<ScrollView>(null)
  const [section, setSection] = useState<PlannerTab>('Menu')
  const state = useMealPlan(client)
  const { home, plan, monday, busy, error, record, move, reload, toggle, log, wasLogged } = state
  const start = dayToLocalDate(monday)
  const days = Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd'))
  function switchSection(next: PlannerTab) {
    setSection(next)
    scroll.current?.scrollTo({ y: 0, animated: false })
  }

  return (
    <Screen>
      <ScrollView
        ref={scroll}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-4 pt-4 pb-12"
        stickyHeaderIndices={[2]}
      >
        <PageHeader
          title="Meal planner"
          subtitle={plan ? `Cooking this week · ${plan.cook}` : 'Household menu'}
          action={
            <View className="flex-row items-center">
              <Button title="Diary" variant="ghost" onPress={() => router.back()} />
              <IconButton label="Reload plan" icon={RefreshCw} variant="secondary" size="md" disabled={busy} onPress={reload} />
            </View>
          }
        />
        <View className="flex-row items-center rounded-xl border border-surface-border bg-surface-raised p-1">
          <IconButton label="Previous week" icon={ChevronLeft} size="md" disabled={busy} onPress={() => move(-1)} />
          <AppText variant="subheading" className="flex-1 text-center">
            {format(start, 'MMM d')} – {format(addDays(start, 6), 'MMM d, yyyy')}
          </AppText>
          {monday!==weekOf(todayStr())&&<Button title="Today" variant="ghost" disabled={busy} onPress={state.today}/>}
          <IconButton label="Next week" icon={ChevronRight} size="md" disabled={busy} onPress={() => move(1)} />
        </View>
        <PlannerChoices tabs options={PLANNER_TABS} value={section} onChange={switchSection} disabled={busy} />
        {error ? <Alert variant="error">{error}</Alert> : null}
        {!record && !error && <AppText>Loading plan…</AppText>}
        {home && (section === 'Kitchen'||section==='Recipes') && <PlannerKitchen recipesOnly={section==='Recipes'} key={home.owner_id} owner={home.owner_id} />}
        {home && section === 'Household' && <PlannerHousehold state={state} />}
        {record && section === 'Menu' && (
          <>
            {plan?.notes ? <AppText>{plan.notes}</AppText> : null}
            {plan&&<WeekGrid key={"grid-"+monday+record.revision} state={state} days={days}/>}
            <PlannerMealForm key={monday + record.revision} state={state} days={days} />
            {!plan && (
              <EmptyState compact icon={Utensils} title="No meals planned this week"
                subtitle="Add a meal or check Kitchen to see what’s in stock." />
            )}
            {plan && days.map((day) => {
              const meals = state.menu.filter((m) => m.day === day)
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
                      {m.nutrition && <AppText variant="caption">Per serving · {nutritionSummary(m.nutrition)}</AppText>}
                      {m.nutrition && (
                        <Button
                          variant="secondary"
                          disabled={busy || wasLogged(m)}
                          title={wasLogged(m) ? 'Logged' : 'Log to my diary'}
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
        {home && plan && plan.meals.length>0 && (section==='Shopping'||section==='Prep')&&<Suggestions owner={home.owner_id} plan={plan} prep={section==='Prep'}/>}
        {record && section === 'Shopping' && (
          <>
            {!plan?.shopping.length && <EmptyState compact icon={ShoppingBasket} title="No shopping planned this week" />}
            {groupShoppingList(plan?.shopping ?? []).map(({ trip, purchased, total, departments }) => (
              <Card key={trip} className="gap-3">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <AppText variant="heading" accessibilityRole="header">{display(trip)}</AppText>
                  <AppText variant="caption" color={purchased === total ? 'success' : 'secondary'}>
                    {purchased} of {total} bought
                  </AppText>
                </View>
                {departments.map(({ section, items }) => (
                  <View key={section} className="border-t border-surface-border pt-3">
                    <AppText variant="label" accessibilityRole="header">{section}</AppText>
                    {items.map(({ item, index }) => (
                      <Pressable
                        key={index}
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${item.name}, ${quantityText(item)}`}
                        accessibilityState={{ checked: item.purchased, disabled: busy }}
                        className="min-h-12 flex-row items-center gap-3 py-2 active:opacity-60"
                        disabled={busy}
                        onPress={() => toggle('shopping', index)}
                      >
                        {item.purchased ? <SquareCheck size={21} color={accent} /> : <Square size={21} color={colors.txPrimary} />}
                        <AppText className={item.purchased ? 'flex-1 line-through' : 'flex-1'}>
                          {item.name}
                        </AppText>
                        <AppText className="max-w-[40%] text-right" color="secondary">
                          {quantityText(item)}
                        </AppText>
                      </Pressable>
                    ))}
                  </View>
                ))}
              </Card>
            ))}
          </>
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
      </ScrollView>
    </Screen>
  )
}
