import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { addDays, format } from 'date-fns'
import { ChevronLeft, ChevronRight, Users, RefreshCw } from 'lucide-react'
import {
  PLANNER_TABS,
  dayToLocalDate,
  groupShoppingList,
  todayStr,
  useMealPlan,
  type Credential,
  type Pantry,
  type PlannedMeal,
  type PlannerTab,
} from '@lyftr/shared'
import { planningAPI as api, foodAPI } from '../services/api'
import PageHeader from '../components/ui/PageHeader'

type PlannerState = ReturnType<typeof useMealPlan>
const display = (day: string) => format(dayToLocalDate(day), 'EEE, MMM d')

export default function Planner() {
  const state = useMealPlan({ planningAPI: api, foodAPI })
  const { plan, monday, move, busy, record, error, reload, toggle } = state
  const [tab, setTab] = useState<PlannerTab>('Menu')
  const first = dayToLocalDate(monday)
  const days = Array.from({ length: 7 }, (_, i) => format(addDays(first, i), 'yyyy-MM-dd'))
  return (
    <div className="space-y-4">
      <Link className="text-sm text-tx-secondary" to="/food">
        ‹ Nutrition
      </Link>
      <PageHeader
        title="Meal planner"
        subtitle={plan ? `Cooking this week · ${plan.cook}` : 'Your household menu'}
        action={
          <button className="btn-secondary btn-icon" aria-label="Reload plan" disabled={busy} onClick={reload}>
            <RefreshCw size={16} />
          </button>
        }
      />
      <div className="card flex items-center justify-between p-2">
        <button className="btn-icon btn-ghost" disabled={busy} aria-label="Previous week" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
        <span className="font-semibold text-sm">
          {format(first, 'MMM d')} – {format(addDays(first, 6), 'MMM d, yyyy')}
        </span>
        <button className="btn-icon btn-ghost" disabled={busy} aria-label="Next week" onClick={() => move(1)}>
          <ChevronRight />
        </button>
      </div>
      <nav className="flex gap-1 flex-wrap" aria-label="Meal planner sections">
        {PLANNER_TABS.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            disabled={busy}
            className={`btn-sm ${tab === t ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </nav>
      {error && (
        <p role="alert" className="alert-error">
          {error}
        </p>
      )}
      {!record && !error && <p role="status">Loading plan…</p>}
      {record && tab === 'Menu' && (
        <>
          {plan?.notes && <p className="text-sm text-tx-secondary whitespace-pre-line">{plan.notes}</p>}
          <MealForm key={monday + record.revision} state={state} days={days} />
          {!plan && (
            <p className="card p-5 text-sm text-tx-secondary">
              Start with a dish or ask your meal planner to save this week’s menu.
            </p>
          )}
          {plan &&
            days.map((day) => (
              <section key={day} className="card p-4 space-y-3">
                <h2 className="font-display font-bold">
                  {display(day)} {todayStr() === day && <span className="text-sm text-brand-500"> · Today</span>}
                </h2>
                {!plan.meals.some((m) => m.day === day) && <p className="text-sm text-tx-muted">Open</p>}
                {plan.meals
                  .filter((m) => m.day === day)
                  .map((m, i) => (
                    <div
                      className="flex gap-2 items-center justify-between flex-wrap border-t border-surface-border pt-3"
                      key={i}
                    >
                      <div className="min-w-0 break-words">
                        <div className="label">
                          {m.slot} · {m.source}
                        </div>
                        <p className="font-semibold">{m.dish}</p>
                        <div className="text-sm text-tx-secondary">
                          {m.diners.join(', ')}
                          {m.nutrition ? ` · ${m.nutrition.calories} kcal per serving` : ''}
                        </div>
                      </div>
                      {m.nutrition && (
                        <button
                          className="btn-secondary btn-sm"
                          disabled={busy || state.wasLogged(m)}
                          onClick={() => state.log(m)}
                        >
                          {state.wasLogged(m) ? 'Logged' : 'Log to my diary'}
                        </button>
                      )}
                    </div>
                  ))}
              </section>
            ))}
        </>
      )}
      {record && tab === 'Shopping' && (
        <>
          {!plan?.shopping.length && (
            <p className="card p-4 text-tx-secondary text-sm">No shopping planned this week.</p>
          )}
          {groupShoppingList(plan?.shopping ?? []).map(({ trip, purchased, total, departments }) => (
            <section key={trip} className="card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold">{display(trip)}</h2>
                <span className="text-sm text-tx-secondary">{purchased} of {total} bought</span>
              </div>
              {departments.map(({ section, items }) => (
                <div key={section} className="border-t border-surface-border pt-3">
                  <h3 className="text-xs uppercase tracking-wider font-bold text-tx-secondary">{section}</h3>
                  {items.map(({ item, index }) => (
                    <label key={index} className="flex cursor-pointer gap-3 items-center py-3">
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0"
                        checked={item.purchased}
                        disabled={busy}
                        onChange={() => toggle('shopping', index)}
                      />
                      <span className={item.purchased ? 'line-through' : ''}>{item.name}</span>
                      <span className="ml-auto text-right text-tx-secondary">{item.quantity} {item.unit}</span>
                    </label>
                  ))}
                </div>
              ))}
            </section>
          ))}
        </>
      )}
      {record && tab === 'Prep' && (
        <section className="card p-4">
          <h2 className="font-display font-bold">Prep schedule</h2>
          {!plan?.prep.length && <p className="text-tx-secondary text-sm mt-2">No prep tasks for this week.</p>}
          {plan?.prep.map((p, i) => (
            <label key={i} className="flex gap-3 items-center py-3">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={p.done}
                disabled={busy}
                onChange={() => toggle('prep', i)}
              />
              <span>
                <span className="block text-xs text-tx-secondary">
                  {display(p.day)} · {p.time}
                </span>
                <span className={p.done ? 'line-through' : ''}>{p.task}</span>
              </span>
            </label>
          ))}
        </section>
      )}
      {state.home && tab === 'Kitchen' && <Kitchen owner={state.home.owner_id} />}
      {state.home && tab === 'Household' && <Sharing state={state} />}
    </div>
  )
}

function MealForm({ state, days }: { state: PlannerState; days: string[] }) {
  const { plan, monday, busy } = state
  return (
    <details className="card p-4" open={!plan || undefined}>
      <summary className="cursor-pointer font-semibold">Add a meal</summary>
      <form
        className="grid sm:grid-cols-2 gap-3 mt-3"
        onSubmit={async (event) => {
          event.preventDefault()
          const form = event.currentTarget
          const data = new FormData(form)
          const value = (k: string) => String(data.get(k) ?? '').trim()
          const m: PlannedMeal = {
            day: value('day'),
            slot: value('slot') as PlannedMeal['slot'],
            dish: value('dish'),
            source: value('source') as PlannedMeal['source'],
            diners: value('diners')
              .split(',')
              .map((s) => s.trim()),
          }
          if (value('calories'))
            m.nutrition = {
              calories: Number(value('calories')),
              protein: Number(value('protein')),
              carbs: Number(value('carbs')),
              fat: Number(value('fat')),
              fiber: Number(value('fiber')),
            }
          const current = plan ?? { monday, cook: value('cook'), meals: [], prep: [], shopping: [], notes: '' }
          if (await state.save({ ...current, meals: [...current.meals, m] })) form.reset()
        }}
      >
        {!plan && (
          <label className="label">
            Cook this week
            <input className="input" required name="cook" maxLength={160} />
          </label>
        )}
        <label className="label">
          Dish
          <input className="input" required name="dish" maxLength={160} />
        </label>
        <label className="label">
          Diners, separated by commas
          <input className="input" name="diners" required />
        </label>
        <label className="label">
          Day
          <select name="day" className="input" defaultValue={days.includes(todayStr()) ? todayStr() : monday}>
            {days.map((d) => (
              <option key={d} value={d}>
                {display(d)}
              </option>
            ))}
          </select>
        </label>
        <label className="label">
          Meal
          <select name="slot" className="input" defaultValue="dinner">
            {['breakfast', 'lunch', 'dinner'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label className="label">
          Source
          <select name="source" className="input">
            {['cook', 'leftovers', 'freezer', 'assembly', 'out', 'provided'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <PortionFields />
        <button disabled={busy} className="btn-primary btn-md sm:col-span-2">
          Save meal
        </button>
      </form>
    </details>
  )
}

function PortionFields() {
  const [enabled, setEnabled] = useState(false)
  return (
    <div className="sm:col-span-2">
      <label className="flex gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Include
        nutrition per serving for diary logging
      </label>
      {enabled && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3">
          {['calories', 'protein', 'carbs', 'fat', 'fiber'].map((k) => (
            <label key={k} className="label">
              {k}
              {k === 'calories' ? '' : ' (g)'}
              <input className="input" type="number" required min="0" step="any" name={k} />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

function Kitchen({ owner }: { owner: number }) {
  const [items, setItems] = useState<{
    stock: Pantry['stock'][]
    recipes: Pantry['recipe'][]
    history: Pantry['cooking'][]
  }>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([api.list(owner, 'stock'), api.list(owner, 'recipe'), api.list(owner, 'cooking')])
      .then(([stock, recipes, history]) => {
        if (active) setItems({ stock, recipes, history })
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [owner])
  if (!items) return <p>{failed ? 'Could not load kitchen records. Reload the plan.' : 'Loading kitchen…'}</p>
  return (
    <>
      <section className="card p-4 space-y-2">
        <h2 className="font-bold">Inventory</h2>
        {items.stock.length === 0 && <p>No balances reported yet.</p>}
        {items.stock.map((s, i) => (
          <p key={i}>
            {s.name} · {s.quantity} {s.unit}
            <span className="text-sm text-tx-secondary block">
              {s.location} · {s.as_of} {s.notes}
            </span>
          </p>
        ))}
      </section>
      <section className="card p-4 space-y-2">
        <h2 className="font-bold">Recipes</h2>
        {!items.recipes.length && <p>No recipes saved yet.</p>}
        {items.recipes.map((r, i) => (
          <details key={i}>
            <summary className="cursor-pointer">
              {r.name} · {r.servings} servings
            </summary>
            <p className="my-2">{r.ingredients.map((x) => `${x.quantity} ${x.unit} ${x.name}`).join(', ')}</p>
            <p className="whitespace-pre-line">{r.instructions}</p>
          </details>
        ))}
      </section>
      <section className="card p-4 space-y-2">
        <h2 className="font-bold">Cooking history</h2>
        {!items.history.length && <p>No batches logged yet.</p>}
        {items.history.map((h, i) => (
          <p key={i}>
            {h.day} · {h.dish} · {h.servings} servings · {h.cook} {h.notes}
          </p>
        ))}
      </section>
    </>
  )
}

function Sharing({ state }: { state: PlannerState }) {
  const { home, run, reload, busy } = state
  const [secret, setSecret] = useState('')
  const [code, setCode] = useState('')
  if (!home) return null
  const issue = (kind: Credential) => {
    if (
      kind !== 'invite' &&
      !window.confirm(`Replace the ${kind} key? Existing plugins using it will need the new key.`)
    )
      return
    void run(async () => {
      setSecret(await api.issue(kind))
    })
  }
  return (
    <section className="card p-4 space-y-4">
      <h2 className="flex items-center gap-2 font-bold">
        <Users size={18} />
        {home.is_owner ? `Your household · ${home.guests} guests` : 'Shared with you'}
      </h2>
      <p className="text-sm text-tx-secondary">
        Members can edit meals, recipes, shopping and inventory. Each person’s diary stays private.
      </p>
      {home.is_owner && (
        <>
          <button className="btn-secondary btn-md" disabled={busy} onClick={() => issue('invite')}>
            Create one-use invite · 15 min
          </button>
          {home.guests === 0 && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (
                  window.confirm(
                    'Switch to this household? Your own plan is kept separately. This revokes your current keys and invitations.',
                  )
                )
                  void run(async () => {
                    await api.join(code)
                    await reload()
                  })
              }}
            >
              <label className="label">
                Invitation code
                <input className="input" value={code} onChange={(e) => setCode(e.target.value)} />
              </label>
              <button disabled={busy || !code.trim()} className="btn-secondary btn-md">
                Join household
              </button>
            </form>
          )}
          <h3 className="font-semibold">Plugin access</h3>
          {(['reader', 'writer'] as const).map((role) => (
            <div className="flex gap-2" key={role}>
              <button className="btn-secondary btn-sm" disabled={busy} onClick={() => issue(role)}>
                New {role} key
              </button>
              <button
                className="btn-ghost btn-sm"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Revoke the ${role} key?`))
                    void run(async () => {
                      await api.revoke(role)
                      setSecret('')
                    })
                }}
              >
                Revoke
              </button>
            </div>
          ))}
          {secret && (
            <label className="label">
              Copy now · shown once
              <input className="input" readOnly value={secret} onFocus={(e) => e.target.select()} />
            </label>
          )}
        </>
      )}
      {(!home.is_owner || home.guests > 0) && (
        <button
          className="btn-danger btn-md"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                home.is_owner
                  ? 'Remove all guests and revoke all plugin keys and invites?'
                  : 'Leave this household and switch back to your personal plan?',
              )
            )
              void run(async () => {
                await api.disconnect()
                await reload()
              })
          }}
        >
          {home.is_owner ? 'Disconnect household' : 'Leave household'}
        </button>
      )}
    </section>
  )
}
