import {
  SETTINGS,
  type SettingKey,
  type Settings,
  type SettingView,
  type TruckRuleInput,
  type TruckRuleView,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { escapeRegex } from '../../platform/paging';
import { writeAudit } from '../audit/audit.model';
import { Setting, TruckRule, truckRuleView } from './settings.models';

const isKey = (key: string): key is SettingKey => Object.hasOwn(SETTINGS, key);

/** Current business settings. Those nobody changed have their default. */
export async function getSettings(session: ClientSession | null = null): Promise<Settings> {
  const result: Settings = { ...SETTINGS };
  for (const { key, value } of await Setting.find().session(session)) {
    if (isKey(key)) result[key] = value;
  }
  return result;
}

export async function listSettings(): Promise<SettingView[]> {
  const changed = new Map((await Setting.find()).map((setting) => [setting.key as string, setting]));
  return Object.entries(SETTINGS).map(([key, defaultValue]) => {
    const setting = changed.get(key);
    return {
      key,
      value: setting?.value ?? defaultValue,
      defaultValue,
      ...(setting ? { updatedAt: setting.updatedAt.toISOString() } : {}),
    };
  });
}

export async function updateSetting(
  deps: Deps,
  actor: Actor,
  key: string,
  { value, reason }: { value: number; reason: string },
): Promise<SettingView> {
  if (!isKey(key)) throw new AppError('NOT_FOUND');
  await inTransaction(async (session) => {
    const before = (await getSettings(session))[key];
    await Setting.updateOne({ key }, { $set: { value, updatedBy: actor.userId } }, { session, upsert: true });
    const change = { before: { value: before }, after: { value, reason } };
    await writeAudit(deps, actor, 'SETTING_CHANGED', { type: 'setting', id: key }, change, session);
  });
  const view = (await listSettings()).find((setting) => setting.key === key);
  if (!view) throw new Error('Setting was not found');
  return view;
}

/** City names are typed by people, so the spelling of capitals does not matter. */
export const truckRulesFor = (city: string, session: ClientSession | null = null) =>
  TruckRule.find({ city: { $regex: `^${escapeRegex(city.trim())}$`, $options: 'i' } }).session(session);

export const listTruckRules = async (): Promise<TruckRuleView[]> =>
  (await TruckRule.find().sort({ city: 1, _id: 1 })).map(truckRuleView);

export async function createTruckRule(
  deps: Deps,
  actor: Actor,
  rule: TruckRuleInput,
): Promise<TruckRuleView> {
  return inTransaction(async (session) => {
    const [created] = await TruckRule.create([rule], { session });
    if (!created) throw new Error('Rule was not created');
    const target = { type: 'truckRule', id: created.id };
    await writeAudit(deps, actor, 'TRUCK_RULE_ADDED', target, { after: rule }, session);
    return truckRuleView(created);
  });
}

export async function deleteTruckRule(deps: Deps, actor: Actor, id: string): Promise<void> {
  await inTransaction(async (session) => {
    const rule = await TruckRule.findOneAndDelete({ _id: id }, { session });
    if (!rule) throw new AppError('NOT_FOUND');
    const before = truckRuleView(rule).rule;
    await writeAudit(deps, actor, 'TRUCK_RULE_REMOVED', { type: 'truckRule', id }, { before }, session);
  });
}
