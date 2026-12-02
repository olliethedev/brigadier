// The composer rail's items in the desktop's order (session/composer.tsx): Live work, the night, Before you go, the
// notices, the queue, then the questions waiting with Start night under them; and the approval waiting, which takes
// the composer card's place [D104].
import type { ReactNode } from "react";
import { NIGHT_WORDS } from "../../../app/shared/session/composer";
import type { PendingApproval, PendingQuestion } from "../../../app/shared/cards";
import { type Night, NightReady, OvernightStrip, StartNight } from "../powers/Overnight";
import { useWaiting } from "../thread/Cards";
import { LiveWork, NoticeRow, useLiveWork, useNotices } from "./Live";

type Waits = { approvals?: PendingApproval[]; questions?: PendingQuestion[] } | null | undefined;

/** `queue`: the queue card, when it has anything; `asked`, whether the turn's last questions were asked. */
export function useRail({ id, session, night, connected, asked, queue }: { id: string; session: Waits; night: Night; connected: boolean; asked: boolean; queue: ReactNode }) {
  const { question, approval } = useWaiting(id, session?.approvals, session?.questions);
  const workers = useLiveWork(id);
  const notices = useNotices(id, connected);
  const rail = [
    workers.length > 0 ? <LiveWork key="workers" id={id} workers={workers} /> : null,
    night.now?.state === "night" ? <OvernightStrip key="night" night={night} connected={connected} /> : null,
    night.now?.state === "ready" ? <NightReady key="ready" night={night} connected={connected} /> : null,
    ...notices.map((notice) => <NoticeRow key={notice.id} notice={notice} />),
    queue,
    question,
    night.now?.state === "asking" && asked && question ? <StartNight key="start" label={NIGHT_WORDS.startNow} night={night} connected={connected} /> : null,
  ].filter(Boolean);
  return { rail, approval };
}
