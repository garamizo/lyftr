import { useState } from 'react'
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
import { planningAPI as api } from '../services/api'

export function WeekGrid({ state, days }: { state: ReturnType<typeof useMealPlan>; days: string[] }) {
  const grid = menuGrid(state.menu, state.plan?.targets)
  const [touch, start] = useState<number>()
  const [detail, setDetail] = useState<PlannedMeal>()
  const chosen = state.recipes?.find((r) => r.key === detail?.recipe_key)
  return (
    <section
      className="card p-3 sm:p-5 space-y-4"
      onTouchStart={(e) => start(e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touch !== undefined && !state.busy && Math.abs(e.changedTouches[0].clientX - touch) > 90)
          state.move(touch > e.changedTouches[0].clientX ? 1 : -1)
      }}
    >
      <div className="grid grid-cols-7 gap-1">
        {days.map((day) => (
          <div
            key={day}
            className={
              'text-center rounded-lg p-1 ' +
              (day === todayStr() ? 'bg-brand-500/10 text-brand-500' : 'text-tx-secondary')
            }
          >
            <span className="text-xs block">{format(dayToLocalDate(day), 'EEE')}</span>
            <strong>{Number(day.slice(-2))}</strong>
          </div>
        ))}
      </div>
      {mealSlots.map((slot) => (
        <div key={slot}>
          <div className="text-xs font-bold uppercase tracking-wider text-tx-secondary pb-1">{slot}</div>
          <div className="grid grid-cols-7 gap-1">
            {days.map((day) => {
              const meals = state.menu.filter((m) => m.day === day && m.slot === slot)
              return (
                <div
                  key={day}
                  className="flex flex-wrap justify-center content-center min-h-12 rounded-lg bg-surface-raised gap-1 py-1 border border-surface-border"
                >
                  {!meals.length && <span className="text-tx-muted">·</span>}
                  {meals.map((m, i) => {
                    const x = grid.marker(m)
                    return (
                      <button
                        key={i}
                        className="flex flex-wrap justify-center gap-2 py-1 min-h-9 items-center"
                        aria-label={[day, slot, m.dish, m.source, m.diners.join(', ')].join(' ')}
                        onClick={() => {
                          setDetail(m)
                          if (m.recipe_key && !state.recipes) void state.loadRecipes()
                        }}
                      >
                        {m.diners.map((d) => (
                          <span
                            key={d}
                            className="inline-flex items-center justify-center w-6 h-6 text-xs font-bold text-white"
                            style={{
                              background: x.color,
                              borderRadius: m.source === 'out' ? 4 : '50%',
                              transform: m.source === 'out' ? 'rotate(45deg)' : undefined,
                            }}
                          >
                            <span style={{ transform: m.source === 'out' ? 'rotate(-45deg)' : undefined }}>
                              {m.source === 'skip' ? '×' : d[0].toUpperCase()}
                            </span>
                          </span>
                        ))}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {grid.legend.map((m, i) => (
          <span key={i}>
            <b style={{ color: grid.marker(m).color }}>{grid.marker(m).symbol}</b> {grid.marker(m).number} ·{' '}
            {m.dish}
            {m.source === 'out' ? ' · out' : ''}
          </span>
        ))}
      </div>
      {detail && (
        <div className="border-t border-surface-border pt-3 text-sm space-y-1">
          <button className="btn-ghost btn-sm float-right" onClick={() => setDetail(undefined)}>
            Close
          </button>
          <strong>
            {detail.dish} · {format(dayToLocalDate(detail.day), 'EEE')} {detail.slot}
          </strong>
          <p>
            {detail.diners.join(', ')} · {detail.source}
          </p>
          {detail.nutrition && (
            <>
              <p>Per serving · {nutritionSummary(detail.nutrition)}</p>
              <button
                className="btn-secondary btn-sm"
                disabled={state.busy || state.wasLogged(detail)}
                onClick={() => state.log(detail)}
              >
                {state.wasLogged(detail) ? 'Logged' : 'Log to my diary'}
              </button>
            </>
          )}
          {detail.source !== 'skip' &&
            detail.diners.map((diner) => (
              <p key={diner} className="text-xs text-tx-secondary">
                {diner} · Day total · {grid.daily(detail.day, diner)}
              </p>
            ))}
          {chosen && (
            <>
              <p>
                {chosen.servings} servings ·{' '}
                {chosen.ingredients.map((i) => i.name + ' ' + i.quantity + ' ' + i.unit).join(', ')}
              </p>
              <p className="whitespace-pre-wrap">{chosen.instructions}</p>
            </>
          )}
        </div>
      )}
    </section>
  )
}

export function Suggestions({ plan, owner, prep = false }: { plan: Plan; owner: number; prep?: boolean }) {
  const { tips, failed } = useKitchenSuggestions(api, owner, plan)
  if (failed) return <p>Inventory unavailable for suggestions.</p>
  if (!tips) return null
  const lines = prep ? tips.thaw : tips.shopping
  if (!lines.length && !tips.missing.length) return null
  return (
    <aside className="card p-4 text-sm space-y-2">
      <h3 className="font-bold">{prep ? 'Freezer reminders' : 'Estimated shortfall · one serving per diner'}</h3>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {tips.missing.length > 0 && (
        <p className="text-tx-secondary">Check unlinked items · {tips.missing.join(', ')}</p>
      )}
    </aside>
  )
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
  const a = useKitchenActivity(api, owner, refresh)
  const groups = inventoryGroups(items.stock, items.product)
  const batch = items.stock.find((s) => s.key && s.key === a.lot)
  const historyName = batch?.name || a.lot
  const dated = items.stock.filter((s) => s.key && a.review?.use_first.includes(s.key))
  const notes = items.stock.filter((s) => s.quantity > 0 && stockNote(s))
  return (
    <>
      <section className="card p-4 space-y-4">
        <div className="flex justify-between items-baseline">
          <h2 className="font-bold">Inventory</h2>
          <span className="text-xs uppercase tracking-wider text-tx-secondary">Available now</span>
        </div>
        {!groups.length && <p>No balances reported yet.</p>}
        {groups.map((g) => (
          <div key={g.name}>
            <h3 className="text-xs font-bold tracking-wider uppercase text-tx-secondary mb-2">{g.name}</h3>
            {g.rows.map((r, i) => (
              <details key={i} className="border-t border-surface-border py-2">
                <summary className="cursor-pointer">
                  <span className="inline-flex w-[calc(100%-1.5rem)] justify-between gap-3 align-top">
                    <span className="min-w-0 break-words">{r.name}</span>
                    <span className="max-w-[50%] text-right text-sm font-semibold">
                      <span className="block">{r.amount}</span>
                      {r.secondary && (
                        <span className="block text-xs font-normal text-tx-secondary">{r.secondary}</span>
                      )}
                    </span>
                  </span>
                </summary>
                {r.lots.map((s, j) => {
                  const { amount, secondary } = stockAmounts(s)
                  return (
                    <button
                      key={j}
                      className="btn-ghost btn-sm my-1 block max-w-full whitespace-normal break-words"
                      disabled={a.busy}
                      onClick={() => a.setLot(s.key || '')}
                    >
                      <span className="flex flex-col text-left">
                        <span>
                          {amount} · {s.location} · {s.as_of}
                          {s.expires ? ' · expires ' + s.expires : ''}
                        </span>
                        {secondary && <span className="text-xs text-tx-secondary">{secondary}</span>}
                        <span>History & adjust</span>
                      </span>
                    </button>
                  )
                })}
              </details>
            ))}
          </div>
        ))}
      </section>
      {a.error && (
        <p role="alert" className="alert-error">
          {a.error}
        </p>
      )}
      {a.review && !!(a.review.pending.length + dated.length + a.review.expired.length) && (
        <section className="card p-4 space-y-2 text-sm">
          <h2 className="font-bold">Check with the household</h2>
          {dated.map((s) => (
            <p key={s.key}>
              {s.expires! < todayStr() ? 'Past date' : 'Use first'} · {s.name} · {s.expires}
            </p>
          ))}
          {a.review.pending.map((t) => (
            <div key={t.key} className="flex justify-between gap-2 items-center">
              <span>
                {t.day} · {t.title} · awaiting confirmation
              </span>
              <button
                className="btn-ghost btn-sm"
                disabled={a.busy}
                onClick={() => {
                  if (window.confirm('Mark this plan skipped without changing stock?')) void a.skip(t)
                }}
              >
                Skipped
              </button>
            </div>
          ))}
          {!!a.review.expired.length && <p>Expired notes to review · {a.review.expired.join(', ')}</p>}
        </section>
      )}
      <section className="card p-4 space-y-3 text-sm">
        <h2 className="font-bold">Kitchen notes</h2>
        {notes.map((s, i) => (
          <p key={i}>
            {s.as_of} · {s.name} · {stockNote(s)}
          </p>
        ))}
        {a.review?.notes.map((n) => (
          <div key={n.key} className="border-t border-surface-border pt-2">
            <button className="btn-ghost btn-sm float-right" disabled={a.busy} onClick={() => a.archive(n)}>
              Archive
            </button>
            <b>{n.body.title}</b> · {n.body.day}
            {n.body.expires ? ' → ' + n.body.expires : ''}
            <p>{n.body.notes}</p>
            <p className="text-tx-secondary">
              {n.body.lots?.map((l) => items.stock.find((s) => s.key === l)?.name || l).join(', ')}
            </p>
          </div>
        ))}
        <form
          className="flex flex-wrap gap-2 items-end"
          onSubmit={async (e) => {
            e.preventDefault()
            const form = e.currentTarget
            const data = new FormData(form)
            if (await a.addNote(String(data.get('notes')).trim(), String(data.get('expires')))) form.reset()
          }}
        >
          <label className="label flex-1 min-w-40">
            Note for {historyName || 'kitchen'}
            <input required maxLength={4000} className="input" name="notes" />
          </label>
          <label className="label">
            Expires (optional)
            <input className="input" name="expires" type="date" />
          </label>
          <button className="btn-secondary btn-md" disabled={a.busy}>
            Add note
          </button>
        </form>
      </section>
      <section className="card p-4 space-y-3 text-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Activity · {historyName || 'All batches'}</h2>
          {a.lot && (
            <button className="btn-ghost btn-sm" disabled={a.busy} onClick={() => a.setLot('')}>
              Show all
            </button>
          )}
        </div>
        {batch && (
          <form
            key={batch.key}
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              const data = new FormData(form)
              if (await a.adjust(batch, Number(data.get('delta')), String(data.get('reason')))) form.reset()
            }}
          >
            <label className="label">
              Add or remove ({batch.unit})
              <input
                className="input"
                name="delta"
                type="number"
                required
                step="any"
                min={-batch.quantity}
                placeholder="-1"
              />
            </label>
            <label className="label">
              Reason
              <input name="reason" className="input" required maxLength={160} placeholder="Ate a portion" />
            </label>
            <button className="btn-secondary btn-md" disabled={a.busy}>
              Adjust
            </button>
          </form>
        )}
        {a.events.map((e) => (
          <div className="border-t border-surface-border pt-2" key={e.key}>
            {!e.reversed_by && e.body.type !== 'undo' && (
              <button
                className="float-right btn-ghost btn-sm"
                disabled={a.busy}
                onClick={() => {
                  if (window.confirm('Undo this entire event, including all listed ingredients and portions?'))
                    void a.undo(e.key)
                }}
              >
                Undo
              </button>
            )}
            <strong>{eventTitle(e)}</strong>
            <p className="whitespace-pre-line text-tx-secondary">{eventDetails(e)}</p>
            {e.body.receipt_url && (
              <a rel="noreferrer" target="_blank" className="underline" href={e.body.receipt_url}>
                Receipt
              </a>
            )}
          </div>
        ))}
        {a.more && (
          <button className="btn-secondary btn-sm" disabled={a.busy} onClick={a.loadMore}>
            Older activity
          </button>
        )}
      </section>
    </>
  )
}
