// One judgement about the security of an account, by fixed rules. The first rule that holds is the one said.

export interface Facts {
  passkeys: number;
  password: boolean;
  totp: boolean;
  /** Linked outside providers. */
  providers: number;
  devices: { current: boolean; lastSeen: string }[];
}

export type Judgement =
  | { kind: 'oneWay' }
  | { kind: 'noSecond' }
  | { kind: 'oldDevice'; days: number }
  | { kind: 'good' };

/** After how many days without use a signed-in device is worth a look. */
const OLD = 7;

export function judge(facts: Facts, now: number): Judgement {
  if (facts.passkeys + facts.providers + (facts.password ? 1 : 0) <= 1) return { kind: 'oneWay' };
  if (facts.password && !facts.totp) return { kind: 'noSecond' };
  const unused = facts.devices
    .filter((device) => !device.current)
    .map((device) => Math.floor((now - Date.parse(device.lastSeen)) / 86_400_000))
    .filter((days) => days >= OLD);
  return unused.length ? { kind: 'oldDevice', days: Math.max(...unused) } : { kind: 'good' };
}
