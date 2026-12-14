import { useEffect, useState } from 'react'
import { AppState, View } from 'react-native'
import type { Credential, useMealPlan } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { AppText, Button, Card, ConfirmSheet, Field } from '../ui'

interface Confirmation {
  title: string
  message: string
  label: string
  perform: () => Promise<void>
}

export function PlannerHousehold({ state }: { state: ReturnType<typeof useMealPlan> }) {
  const { home, run, reload, busy, error } = state
  const [pending, setPending] = useState<Confirmation>()
  const [code, setCode] = useState('')
  const [secret, setSecret] = useState('')
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') setSecret('')
    })
    return () => subscription.remove()
  }, [])
  if (!home) return null

  const api = client.planningAPI
  const issue = async (kind: Credential) => {
    setSecret('')
    setSecret(await api.issue(kind))
  }
  async function confirm() {
    if (pending && await run(pending.perform)) setPending(undefined)
  }
  return (
    <Card className="gap-3">
      <AppText variant="heading">
        {home.is_owner ? `Your household · ${home.guests} guests` : 'Shared with you'}
      </AppText>
      <AppText color="secondary">Members share meals, recipes, shopping and inventory. Diaries stay private.</AppText>
      {home.is_owner && (
        <>
          <Button title="Create one-use invite · 15 min" variant="secondary" disabled={busy}
            onPress={() => run(() => issue('invite'))} />
          {home.guests === 0 && (
            <>
              <Field label="Invitation code" accessibilityLabel="Invitation code" value={code}
                editable={!busy} autoCapitalize="none" autoCorrect={false} onChangeText={setCode} secureTextEntry />
              <Button title="Join household" variant="secondary" disabled={busy || !code.trim()}
                onPress={() => setPending({
                  title: 'Join household?',
                  message: 'Your personal plan will be kept separately. Your current keys and invitations will stop working.',
                  label: 'Join',
                  perform: async () => { await api.join(code); await reload() },
                })} />
            </>
          )}
          <AppText variant="subheading">Plugin access</AppText>
          {(['reader', 'writer'] as const).map((role) => (
            <View className="flex-row flex-wrap gap-2" key={role}>
              <Button title={`New ${role} key`} variant="secondary" className="grow" disabled={busy}
                onPress={() => setPending({
                  title: `Replace the ${role} key?`,
                  message: 'Plugins using the current key will stop working until you give them the new key.',
                  label: 'Replace',
                  perform: () => issue(role),
                })} />
              <Button title="Revoke" variant="ghost" disabled={busy}
                onPress={() => setPending({
                  title: `Revoke the ${role} key?`,
                  message: 'Plugins using this key will lose access immediately.',
                  label: 'Revoke',
                  perform: async () => { await api.revoke(role); setSecret('') },
                })} />
            </View>
          ))}
          {secret ? (
            <View className="gap-2 rounded-xl bg-surface-muted p-3">
              <AppText variant="subheading">Long press to copy before leaving this screen</AppText>
              <AppText selectable>{secret}</AppText>
              <Button title="Hide" variant="ghost" onPress={() => setSecret('')} />
            </View>
          ) : null}
        </>
      )}
      {(!home.is_owner || home.guests > 0) && (
        <Button title={home.is_owner ? 'Disconnect guests' : 'Leave household'} variant="danger" disabled={busy}
          onPress={() => setPending({
            title: home.is_owner ? 'Disconnect guests?' : 'Leave household?',
            message: home.is_owner
              ? 'All guests will be removed and all plugin keys and invitations revoked.'
              : 'You will switch back to your own plan.',
            label: home.is_owner ? 'Disconnect' : 'Leave',
            perform: async () => { await api.disconnect(); await reload() },
          })} />
      )}
      {pending && (
        <ConfirmSheet open destructive title={pending.title} message={pending.message} confirmLabel={pending.label}
          busy={busy} error={error} onCancel={() => setPending(undefined)} onConfirm={confirm} />
      )}
    </Card>
  )
}
