import { useRef, useState } from 'react'
import { View, Pressable, Alert as NativeAlert, Linking } from 'react-native'
import { format } from 'date-fns'
import {
  dayToLocalDate,
  todayStr,
  menuGrid,
  mealSlots,
  nutritionSummary,
  inventoryGroups,
  stockAmounts,
  stockNote,
  eventDetails,
  eventTitle,
  useKitchenActivity,
  useKitchenSuggestions,
  type Plan,
  type usePlannerKitchen,
  type useMealPlan,
  type PlannedMeal,
} from '@lyftr/shared'
import { AppText, Card, Button, Alert, Field } from '../ui'
import { client } from '../../lib/lyftr'

export function WeekGrid({ state, days }: { state: ReturnType<typeof useMealPlan>; days: string[] }) {
  const grid = menuGrid(state.menu, state.plan?.targets)
  const touch = useRef({ x: 0, y: 0 })
  const [detail, setDetail] = useState<PlannedMeal>()
  const chosen = state.recipes?.find((r) => r.key === detail?.recipe_key)
  return (
    <Card className="gap-3">
      <View
        className="gap-2"
        onTouchStart={(e) => {
          touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }
        }}
        onTouchEnd={(e) => {
          const dx = touch.current.x - e.nativeEvent.pageX
          if (
            !state.busy &&
            Math.abs(dx) > 80 &&
            Math.abs(dx) > 2 * Math.abs(touch.current.y - e.nativeEvent.pageY)
          )
            state.move(dx > 0 ? 1 : -1)
        }}
      >
        <View className="flex-row">
          {days.map((day) => (
            <View key={day} className="flex-1 items-center">
              <AppText variant="caption" color={day === todayStr() ? 'brand' : 'secondary'}>
                {format(dayToLocalDate(day), 'EEE')}
              </AppText>
              <AppText variant="bodySemibold" color={day === todayStr() ? 'brand' : 'secondary'}>
                {Number(day.slice(-2))}
              </AppText>
            </View>
          ))}
        </View>
        {mealSlots.map((slot) => (
          <View key={slot} className="gap-1">
            <AppText variant="caption" color="secondary" className="uppercase">
              {slot}
            </AppText>
            <View className="flex-row gap-1">
              {days.map((day) => {
                const meals = state.menu.filter((m) => m.day === day && m.slot === slot)
                return (
                  <View
                    key={day}
                    className="flex-1 items-center justify-center min-h-12 rounded-lg border border-surface-border py-1"
                  >
                    {!meals.length && <AppText color="muted">·</AppText>}
                    {meals.map((m, i) => (
                      <Pressable
                        key={i}
                        accessibilityRole="button"
                        accessibilityLabel={[day, slot, m.dish, m.source, m.diners.join(', ')].join(' ')}
                        className="w-full min-h-10 gap-2 items-center justify-center py-1"
                        onPress={() => {
                          setDetail(m)
                          if (m.recipe_key && !state.recipes) void state.loadRecipes()
                        }}
                      >
                        {m.diners.map((d) => (
                          <View
                            key={d}
                            className="items-center justify-center"
                            style={{
                              width: 21,
                              height: 21,
                              backgroundColor: grid.marker(m).color,
                              borderRadius: m.source === 'out' ? 3 : 11,
                              transform: [{ rotate: m.source === 'out' ? '45deg' : '0deg' }],
                            }}
                          >
                            <AppText
                              variant="caption"
                              color="white"
                              style={{ transform: [{ rotate: m.source === 'out' ? '-45deg' : '0deg' }] }}
                            >
                              {m.source === 'skip' ? '×' : d[0].toUpperCase()}
                            </AppText>
                          </View>
                        ))}
                      </Pressable>
                    ))}
                  </View>
                )
              })}
            </View>
          </View>
        ))}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {grid.legend.map((m, i) => (
          <View key={i} className="flex-row items-center gap-1 max-w-full">
            <AppText style={{ color: grid.marker(m).color }}>{grid.marker(m).symbol}</AppText>
            <AppText variant="caption" className="shrink">
              {grid.marker(m).number} · {m.dish}
              {m.source === 'out' ? ' · out' : ''}
            </AppText>
          </View>
        ))}
      </View>
      {detail && (
        <View className="gap-2 border-t border-surface-border pt-2">
          <AppText variant="bodySemibold">
            {detail.dish} · {format(dayToLocalDate(detail.day), 'EEE')} {detail.slot}
          </AppText>
          <AppText variant="caption">
            {detail.diners.join(', ')} · {detail.source}
          </AppText>
          {detail.nutrition && (
            <>
              <AppText variant="caption">Per serving · {nutritionSummary(detail.nutrition)}</AppText>
              <Button
                variant="secondary"
                disabled={state.busy || state.wasLogged(detail)}
                title={state.wasLogged(detail) ? 'Logged' : 'Log to my diary'}
                onPress={() => state.log(detail)}
              />
            </>
          )}
          {detail.source !== 'skip' &&
            detail.diners.map((diner) => (
              <AppText key={diner} variant="caption" color="secondary">
                {diner} · Day total · {grid.daily(detail.day, diner)}
              </AppText>
            ))}
          {chosen && (
            <>
              <AppText>
                {chosen.servings} servings ·{' '}
                {chosen.ingredients.map((i) => i.name + ' ' + i.quantity + ' ' + i.unit).join(', ')}
              </AppText>
              <AppText>{chosen.instructions}</AppText>
            </>
          )}
          <Button variant="ghost" title="Close" onPress={() => setDetail(undefined)} />
        </View>
      )}
    </Card>
  )
}
export function Suggestions({ plan, owner, prep = false }: { plan: Plan; owner: number; prep?: boolean }) {
  const { tips, failed } = useKitchenSuggestions(client.planningAPI, owner, plan)
  if (failed) return <AppText>Inventory unavailable for suggestions.</AppText>
  if (!tips) return null
  const lines = prep ? tips.thaw : tips.shopping
  if (!lines.length && !tips.missing.length) return null
  return (
    <Card className="gap-2">
      <AppText variant="subheading">
        {prep ? 'Freezer reminders' : 'Estimated shortfall · one serving per diner'}
      </AppText>
      {lines.map((line) => (
        <AppText key={line}>{line}</AppText>
      ))}
      {tips.missing.length > 0 && (
        <AppText color="secondary">Check unlinked items · {tips.missing.join(', ')}</AppText>
      )}
    </Card>
  )
}
function confirm(message: string, action: () => void) {
  NativeAlert.alert('Confirm kitchen update', message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Confirm', onPress: action },
  ])
}
export function KitchenLedger({
  owner,
  items,
  refresh,
}: {
  owner: number
  items: NonNullable<ReturnType<typeof usePlannerKitchen>['items']>
  refresh: () => void
}) {
  const a = useKitchenActivity(client.planningAPI, owner, refresh)
  const groups = inventoryGroups(items.stock, items.product)
  const [expanded, expand] = useState('')
  const [note, setNote] = useState('')
  const [expires, setExpires] = useState('')
  const [adding, setAdding] = useState(false)
  const [reason, setReason] = useState('')
  const [delta, setDelta] = useState('')
  const batch = items.stock.find((s) => s.key && s.key === a.lot)
  const dated = items.stock.filter((s) => s.key && a.review?.use_first.includes(s.key))
  const notes = items.stock.filter((s) => s.quantity > 0 && stockNote(s))
  return (
    <>
      <Card className="gap-3">
        <View className="flex-row items-center justify-between">
          <AppText variant="heading">Inventory</AppText>
          <AppText variant="caption" color="secondary">
            Available now
          </AppText>
        </View>
        {!groups.length && <AppText>No balances reported yet</AppText>}
        {groups.map((g) => (
          <View key={g.name} className="gap-1">
            <AppText color="secondary" variant="caption" className="uppercase">
              {g.name}
            </AppText>
            {g.rows.map((r, i) => {
              const id = g.name + '-' + i
              return (
                <View key={id} className="border-t border-surface-border">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: expanded === id }}
                    onPress={() => expand(expanded === id ? '' : id)}
                    className="flex-row gap-2 py-3 justify-between"
                  >
                    <AppText variant="bodySemibold" className="flex-1">
                      {r.name}
                    </AppText>
                    <View className="max-w-[48%] items-end">
                      <AppText className="text-right">{r.amount}</AppText>
                      {r.secondary && (
                        <AppText className="text-right" variant="caption" color="secondary">
                          {r.secondary}
                        </AppText>
                      )}
                    </View>
                  </Pressable>
                  {expanded === id &&
                    r.lots.map((s, j) => {
                      const { amount, secondary } = stockAmounts(s)
                      return (
                        <Pressable
                          key={j}
                          accessibilityRole="button"
                          disabled={a.busy}
                          className="gap-1 py-2"
                          onPress={() => {
                            a.setLot(s.key || '')
                            setDelta('')
                            setReason('')
                          }}
                        >
                          <AppText>
                            {amount} · {s.location}
                          </AppText>
                          {secondary && (
                            <AppText variant="caption" color="secondary">
                              {secondary}
                            </AppText>
                          )}
                          <AppText variant="caption">
                            {s.as_of}
                            {s.expires ? ' · expires ' + s.expires : ''}
                          </AppText>
                          <AppText color="brand" variant="caption">
                            History & adjust ↓
                          </AppText>
                        </Pressable>
                      )
                    })}
                </View>
              )
            })}
          </View>
        ))}
      </Card>
      {a.error ? <Alert variant="error">{a.error}</Alert> : null}
      {a.review && !!(a.review.pending.length + dated.length + a.review.expired.length) && (
        <Card className="gap-2">
          <AppText variant="heading">Check with the household</AppText>
          {dated.map((s) => (
            <AppText key={s.key}>
              {s.expires! < todayStr() ? 'Past date' : 'Use first'} · {s.name} · {s.expires}
            </AppText>
          ))}
          {a.review.pending.map((t) => (
            <View key={t.key} className="border-t border-surface-border pt-2">
              <AppText>
                {t.day} · {t.title}
              </AppText>
              <AppText variant="caption">Awaiting confirmation</AppText>
              <Button
                title="Skipped"
                variant="ghost"
                disabled={a.busy}
                onPress={() => confirm('Mark this plan skipped without changing stock?', () => void a.skip(t))}
              />
            </View>
          ))}
          {!!a.review.expired.length && <AppText>Expired notes to review · {a.review.expired.join(', ')}</AppText>}
        </Card>
      )}
      <Card className="gap-2">
        <AppText variant="heading">Kitchen notes</AppText>
        {notes.map((s, i) => (
          <AppText key={i}>
            {s.as_of} · {s.name} · {stockNote(s)}
          </AppText>
        ))}
        {a.review?.notes.map((n) => (
          <View key={n.key} className="border-t border-surface-border pt-2">
            <AppText variant="bodySemibold">
              {n.body.title} · {n.body.day}
              {n.body.expires ? ' → ' + n.body.expires : ''}
            </AppText>
            <AppText>{n.body.notes}</AppText>
            <AppText variant="caption">
              {n.body.lots?.map((l) => items.stock.find((s) => s.key === l)?.name || l).join(', ')}
            </AppText>
            <Button title="Archive" variant="ghost" disabled={a.busy} onPress={() => a.archive(n)} />
          </View>
        ))}
        <Button title={adding ? 'Cancel' : 'Add note'} variant="secondary" onPress={() => setAdding(!adding)} />
        {adding && (
          <>
            <Field
              label={'Note for ' + (batch?.name || a.lot || 'kitchen')}
              value={note}
              onChangeText={setNote}
              maxLength={4000}
            />
            <Field
              label="Expires (optional YYYY-MM-DD)"
              value={expires}
              onChangeText={setExpires}
              maxLength={10}
            />
            <Button
              title="Save note"
              disabled={a.busy || !note.trim()}
              onPress={async () => {
                if (await a.addNote(note.trim(), expires)) {
                  setNote('')
                  setExpires('')
                  setAdding(false)
                }
              }}
            />
          </>
        )}
      </Card>
      <Card className="gap-3">
        <AppText variant="heading">Activity · {batch?.name || a.lot || 'All batches'}</AppText>
        {!!a.lot && <Button title="Show all" disabled={a.busy} variant="ghost" onPress={() => a.setLot('')} />}
        {batch && (
          <>
            <Field
              label={'Add or remove (' + batch.unit + ')'}
              placeholder="-1"
              value={delta}
              onChangeText={setDelta}
            />
            <Field
              label="Reason"
              placeholder="Ate a portion"
              value={reason}
              onChangeText={setReason}
              maxLength={160}
            />
            <Button
              title="Adjust"
              disabled={
                a.busy ||
                !reason.trim() ||
                !Number(delta) ||
                !Number.isFinite(Number(delta)) ||
                Number(delta) < -batch.quantity
              }
              onPress={async () => {
                if (await a.adjust(batch, Number(delta), reason.trim())) {
                  setDelta('')
                  setReason('')
                }
              }}
            />
          </>
        )}
        {a.events.map((e) => (
          <View key={e.key} className="border-t border-surface-border pt-2 gap-1">
            <AppText variant="bodySemibold">{eventTitle(e)}</AppText>
            <AppText variant="caption">{eventDetails(e)}</AppText>
            {e.body.receipt_url && (
              <Button title="Receipt" variant="ghost" onPress={() => void Linking.openURL(e.body.receipt_url!)} />
            )}
            {!e.reversed_by && e.body.type !== 'undo' && (
              <Button
                title="Undo"
                variant="ghost"
                disabled={a.busy}
                onPress={() =>
                  confirm(
                    'Undo this entire event, including all listed ingredients and portions?',
                    () => void a.undo(e.key),
                  )
                }
              />
            )}
          </View>
        ))}
        {a.more && <Button title="Older activity" variant="secondary" disabled={a.busy} onPress={a.loadMore} />}
      </Card>
    </>
  )
}
