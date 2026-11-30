'use server'

import { CARD_TYPES, type CardType } from '@planer/core'
import type { ReminderDefaults } from '@planer/core/reminders'
import {
  setAiPushEnabled,
  setBriefingSettings,
  setPackingDays,
  setReminderDefaults,
} from '@planer/core/settings'
import { revalidatePath } from 'next/cache'
import { getCurrentUser } from '@/lib/auth/user'
import { recomputeAllReminders, revokeFamilyLinkByToken } from '@/lib/settings-data'

/** Najdłuższe wyprzedzenie: tydzień. */
const MAX_MIN = 7 * 24 * 60

export async function saveReminderDefaults(form: FormData) {
  await getCurrentUser()
  const value: ReminderDefaults = {}
  for (const type of CARD_TYPES as readonly CardType[]) {
    const min = Number(form.get(type))
    if (Number.isInteger(min) && min > 0 && min <= MAX_MIN) value[type] = min
  }
  await setReminderDefaults(value)
  await recomputeAllReminders(value)
  revalidatePath('/settings', 'layout')
}

/** Wieczorne podsumowanie na jutro: włączone i godzina (w strefie wyjazdu). */
export async function saveBriefing(form: FormData) {
  await getCurrentUser()
  await setBriefingSettings({
    enabled: form.get('enabled') === 'on',
    time: String(form.get('time') ?? ''),
  })
  revalidatePath('/settings', 'layout')
}

export async function saveAiPush(form: FormData) {
  await getCurrentUser()
  await setAiPushEnabled(form.get('enabled') === 'on')
  revalidatePath('/settings', 'layout')
}

export async function savePackingDays(form: FormData) {
  await getCurrentUser()
  await setPackingDays(Number(form.get('days') ?? 0))
  revalidatePath('/settings', 'layout')
  revalidatePath('/trips', 'layout')
}

export async function revokeLink(token: string) {
  await getCurrentUser()
  await revokeFamilyLinkByToken(token)
  revalidatePath('/settings', 'layout')
}
