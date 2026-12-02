// A session PR can ask to open another chat; the shared navigation owner consumes this request.
import { store } from "../../../app/shared/store";
export const prChat = store<{ id: string; title: string } | null>(null);
export const prPage = store(false);
export const goPrChat = (id: string, title: string) => prChat.set({ id, title });
