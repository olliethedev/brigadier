// Browser routing is installed by the shared screen owner, after the current sheet dismisses.
import { store } from "../../../app/shared/store";
export const prLink = store<{ id: string; url: string } | null>(null);
export const openPrLink = (id: string, url: string) => prLink.set({ id, url });
export const prChat = store<{ id: string; title: string } | null>(null);
