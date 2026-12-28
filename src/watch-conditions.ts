export interface WatchClock { now: number; timeZone: string }
export interface WatchCommand {
  id: string;
  action: "watch" | "stop";
  until?: number;
  timeZone?: string;
  completion?: true;
  objective?: string;
}

export interface WatchGoal {
  id: string;
  objective: string;
}
export interface WatchOutcome {kind: "write" | "command" | "audited"; value: string}

// A tool receipt can prove a single named deliverable or exact command.
// A broader objective with extra constraints needs the matching native audit.
export function metGoals(goals: readonly WatchGoal[], outcomes: readonly WatchOutcome[]) {
  return goals.filter(goal => {
    if (!goal.objective) return false;
    const file = goal.objective.match(/^(?:请)?(?:生成|写入|创建|保存)(?:文件)?\s*([^\s「」？?，,。！!]+\.[a-z0-9]{1,10})[。！!]?$/iu)?.[1];
    const command = goal.objective.match(/^(?:请)?(?:运行|执行)\s+(.+?)[。！!]?$/u)?.[1];
    return outcomes.some(item => item.kind === "write" ? item.value === file :
      item.kind === "command" ? item.value === command : item.kind === "audited" && item.value === goal.objective);
  });
}

// Add a calendar period in the user's zone. Clamp a missing day to the
// month's end. Keep the local wall time across daylight saving changes.
function calendarEnd(clock: WatchClock, months: number, days: number) {
  const format = new Intl.DateTimeFormat("en-US", { timeZone:clock.timeZone, hourCycle:"h23",
    year:"numeric", month:"numeric", day:"numeric", hour:"numeric", minute:"numeric", second:"numeric" });
  function local(at: number) {
    const p = Object.fromEntries(format.formatToParts(at).map(part => [part.type, Number(part.value)]));
    return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second,at % 1000);
  }
  const start = local(clock.now);
  const date = new Date(start);
  const month = date.getUTCMonth() + months;
  const last = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
  const end = date.setUTCMonth(month, Math.min(date.getUTCDate(), last) + days);
  const guess = clock.now + end - start;
  const corrected = guess + end - local(guess);
  // A skipped local time moves forward by the size of the DST gap.
  return local(corrected) === end ? corrected : Math.max(guess, corrected);
}

export function datedWatch(label: string, clock?: WatchClock) {
  const match = label.match(/^(.+?)[，,]?\s*(一|两|二|三|四|五|六|七|八|九|十|[1-9]\d{0,2})\s*(个月|月|周|天|小时|分钟|秒)$/u);
  if (!match || !clock || !Number.isSafeInteger(clock.now) || !clock.timeZone) return;
  const [, name, amount, unit] = match;
  const count = Number(amount) || "零一二三四五六七八九十".indexOf(amount.replace("两","二"));
  try {
    const until = unit === "月" || unit === "个月" ? calendarEnd(clock, count, 0)
      : unit === "天" || unit === "周" ? calendarEnd(clock, 0, count * (unit === "周" ? 7 : 1))
      : clock.now + count * (unit === "小时" ? 3600000 : unit === "分钟" ? 60000 : 1000);
    if (Number.isSafeInteger(until) && until > clock.now)
      return {name: name.trim(), until, timeZone:clock.timeZone};
  } catch { /* An unrecognized time zone cannot authorize a calendar watch. */ }
}
