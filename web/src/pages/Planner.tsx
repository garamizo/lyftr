import { useState } from 'react'
import { Link } from 'react-router-dom'
import { addDays, format } from 'date-fns'
import { ChevronLeft, ChevronRight, Users, RefreshCw } from 'lucide-react'
import {
  PLANNER_TABS,
  dayToLocalDate,
  groupShoppingList,
  todayStr, weekOf,
  useMealPlan,
  type Credential,
  type Pantry,
  usePlannerKitchen,
  nutritionSummary,
  quantityText,
  recipeYield,
  unitSizeText,
  type PlannedMeal,
  type PlannerTab,
} from '@lyftr/shared'
import { planningAPI as api, foodAPI } from '../services/api'
import {WeekGrid, KitchenLedger,Suggestions} from './PlannerFeatures'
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
      {monday!==weekOf(todayStr())&&<button className="btn-secondary btn-sm" disabled={busy} onClick={state.today}>Today</button>}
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
          {plan&&<WeekGrid key={"grid-"+monday+record.revision} state={state} days={days}/>}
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
                {state.menu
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
                          {m.nutrition && <p>Per serving · {nutritionSummary(m.nutrition)}</p>}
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
      {state.home && plan && plan.meals.length>0 && (tab==='Shopping'||tab==='Prep')&&<Suggestions owner={state.home.owner_id} plan={plan} prep={tab==='Prep'}/>}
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
                      <span className="ml-auto text-right text-tx-secondary">{quantityText(item)}</span>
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
      {state.home && (tab === 'Kitchen'||tab==='Recipes') && <Kitchen key={state.home.owner_id} owner={state.home.owner_id} recipesOnly={tab==='Recipes'} />}
      {state.home && tab === 'Household' && <Sharing state={state} />}
    </div>
  )
}

function MealForm({ state, days }: { state: PlannerState; days: string[] }) {
  const { plan, monday, busy, recipes } = state
  const [recipeKey, setRecipeKey] = useState('')
  const [dish, setDish] = useState('')
  const recipe = recipes?.find((r) => r.key === recipeKey)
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
          if (recipe&&m.source!=="skip") m.recipe_key = recipe.key
          if (value('calories')&&m.source!=='skip')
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
        {!recipes ? (
          <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={state.loadRecipes}>
            Choose a saved recipe
          </button>
        ) : !recipes.length ? <p className="text-tx-secondary text-sm">No saved recipes yet.</p> : (
          <label className="label">
            Recipe
            <select className="input" value={recipeKey} onChange={(e) => {
              setRecipeKey(e.target.value)
              const selected = recipes.find((r) => r.key === e.target.value)
              if (selected) setDish(selected.name)
            }}>
              <option value="">No recipe</option>
              {recipes.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
            </select>
          </label>
        )}
        <label className="label">
          Dish
          <input className="input" required name="dish" maxLength={160} value={dish} onChange={(e) => setDish(e.target.value)} />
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
            {['cook', 'leftovers', 'freezer', 'assembly', 'out', 'provided', 'skip'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <PortionFields recipe={recipe} />
        <button disabled={busy} className="btn-primary btn-md sm:col-span-2">
          Save meal
        </button>
      </form>
    </details>
  )
}

function PortionFields({ recipe }: { recipe?: Pantry['recipe'] }) {
  const [enabled, setEnabled] = useState(false)
  return (
    <div className="sm:col-span-2">
      {recipe && !enabled && (
        <p className="text-sm text-tx-secondary mb-2">{recipe.nutrition_per_serving
          ? 'Per serving · ' + nutritionSummary(recipe.nutrition_per_serving)
          : 'Recipe nutrition unavailable.'}</p>
      )}
      <label className="flex gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        {recipe ? 'Override recipe nutrition' : 'Include nutrition per serving for diary logging'}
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

function Kitchen({ owner,recipesOnly }: { owner: number;recipesOnly:boolean }) {
  const { items, failed, catalogFailed, refresh } = usePlannerKitchen(api, owner)
  if (!items) return <p>{failed ? 'Could not load kitchen records. Reload the plan.' : 'Loading kitchen…'}</p>
  if(recipesOnly)return (
      <section className="card p-4 space-y-2">
        <h2 className="font-bold">Recipes</h2>
        {!items.recipe.length && <p>No recipes saved yet.</p>}
        {items.recipe.map((recipe) => <KitchenRecipe key={recipe.key} recipe={recipe} />)}
      </section>
  )
  return (
    <>
      <KitchenLedger owner={owner} items={items} refresh={refresh}/>
      <section className="card p-4 space-y-2">
        <h2 className="font-bold">Grocery products</h2>
        {catalogFailed ? <p>Product catalog unavailable.</p> :
          !items.product.length && <p>No product labels saved yet.</p>}
        {items.product.map((p) => (
          <div key={p.key}>
            <p className="font-semibold">{p.name} · {p.quantity} {p.unit}</p>
            <p className="text-sm text-tx-secondary">{nutritionSummary(p.nutrition)}</p>
            {p.unit_sizes?.map((size) => (
              <p key={size.name} className="text-sm font-semibold">{unitSizeText(size)}</p>
            ))}
          </div>
        ))}
      </section>
      {items.cooking.length>0&&<section className="card p-4 space-y-2">
        <h2 className="font-bold">Earlier cooking logs</h2>
        {items.cooking.map((h, i) => (
          <p key={i}>
            {h.day} · {h.dish} · {h.servings} servings · {h.cook} {h.notes}
          </p>
        ))}
      </section>}
    </>
  )
}

function KitchenRecipe({ recipe }: { recipe: Pantry['recipe'] }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <details className="border-t border-surface-border pt-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer break-words">
        <span className="font-semibold">{recipe.name}</span>
        <span className="block mt-1 text-sm text-tx-secondary sm:inline sm:ml-2">{recipeYield(recipe)}</span>
      </summary>
      {open && (
        <div className="space-y-3 py-3 break-words">
          {recipe.image_url && !failed && (
            <img src={recipe.image_url} alt={recipe.name} referrerPolicy="no-referrer"
              className="w-full max-h-72 object-cover rounded-xl" onError={() => setFailed(true)} />
          )}
          <p className="text-sm text-tx-secondary">{recipe.nutrition_per_serving
            ? 'Per serving · ' + nutritionSummary(recipe.nutrition_per_serving)
            : 'Nutrition unavailable · Link every ingredient to a product.'}</p>
          <h3 className="font-semibold">Ingredients</h3>
          <ul className="space-y-2">
            {recipe.ingredients.map((item, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="min-w-0">{item.name}</span>
                <span className="max-w-[45%] text-right text-tx-secondary">{quantityText(item)}</span>
              </li>
            ))}
          </ul>
          {recipe.instructions && (
            <>
              <h3 className="font-semibold">Directions</h3>
              <p className="whitespace-pre-wrap leading-relaxed">{recipe.instructions}</p>
            </>
          )}
        </div>
      )}
    </details>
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
